use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use thadam_core::sync::SyncDeltaFrame;
use tokio::sync::RwLock;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageBackend {
    Sqlite,
    Postgres,
    Mysql,
}

impl StorageBackend {
    pub fn from_env() -> Self {
        let url = std::env::var("THADAM_DB_URL").unwrap_or_else(|_| "sqlite://thadam-sync.db".into());
        if url.starts_with("postgres://") || url.starts_with("postgresql://") {
            Self::Postgres
        } else if url.starts_with("mysql://") {
            Self::Mysql
        } else {
            Self::Sqlite
        }
    }
}

#[derive(Clone)]
struct AppState {
    backend: StorageBackend,
    frames: Arc<RwLock<HashMap<String, Vec<SyncDeltaFrame>>>>,
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    version: &'static str,
    backend: StorageBackend,
}

#[derive(Deserialize)]
struct PullQuery {
    since_seq: Option<u64>,
}

#[derive(Serialize)]
struct PushAck {
    accepted: usize,
    latest_seq: u64,
    digest_hex: String,
}

#[derive(Deserialize)]
struct TotpVerifyRequest {
    secret_bytes_hex: String,
    code: String,
    window_steps: Option<u64>,
}

#[derive(Serialize)]
struct TotpVerifyResponse {
    valid: bool,
    step: u64,
}

#[derive(Deserialize)]
struct McpRequest {
    jsonrpc: String,
    id: serde_json::Value,
    method: String,
    params: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct McpResponse {
    jsonrpc: &'static str,
    id: serde_json::Value,
    result: serde_json::Value,
}

async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
        backend: state.backend,
    })
}

async fn push_deltas(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Json(incoming): Json<Vec<SyncDeltaFrame>>,
) -> (StatusCode, Json<PushAck>) {
    let mut store = state.frames.write().await;
    let bucket = store.entry(profile_id).or_default();
    let mut hasher = Sha256::new();
    for frame in &incoming {
        hasher.update(frame.encrypted_ops_b64.as_bytes());
        bucket.push(frame.clone());
    }
    let latest_seq = bucket.iter().map(|f| f.seq).max().unwrap_or(0);
    let digest_hex = format!("{:x}", hasher.finalize());
    (
        StatusCode::OK,
        Json(PushAck {
            accepted: incoming.len(),
            latest_seq,
            digest_hex,
        }),
    )
}

async fn pull_deltas(
    State(state): State<AppState>,
    Path(profile_id): Path<String>,
    Query(q): Query<PullQuery>,
) -> Json<Vec<SyncDeltaFrame>> {
    let since = q.since_seq.unwrap_or(0);
    let store = state.frames.read().await;
    let list = store
        .get(&profile_id)
        .map(|frames| {
            frames
                .iter()
                .filter(|f| f.seq > since)
                .cloned()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Json(list)
}

fn compute_totp(secret: &[u8], counter: u64) -> Option<u32> {
    let mut mac = Hmac::<Sha1>::new_from_slice(secret).ok()?;
    mac.update(&counter.to_be_bytes());
    let result = mac.finalize().into_bytes();
    let offset = (result[19] & 0x0f) as usize;
    let code = ((u32::from(result[offset]) & 0x7f) << 24)
        | (u32::from(result[offset + 1]) << 16)
        | (u32::from(result[offset + 2]) << 8)
        | u32::from(result[offset + 3]);
    Some(code % 1_000_000)
}

async fn verify_totp(Json(req): Json<TotpVerifyRequest>) -> Json<TotpVerifyResponse> {
    let secret: Vec<u8> = (0..req.secret_bytes_hex.len())
        .step_by(2)
        .filter_map(|i| req.secret_bytes_hex.get(i..i + 2).and_then(|b| u8::from_str_radix(b, 16).ok()))
        .collect();
    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let current_step = now_secs / 30;
    let window = req.window_steps.unwrap_or(1);
    let parsed_code = req.code.trim().parse::<u32>().ok();

    let mut valid = false;
    if let Some(target) = parsed_code {
        for offset in 0..=window {
            if compute_totp(&secret, current_step.saturating_sub(offset)) == Some(target)
                || compute_totp(&secret, current_step + offset) == Some(target)
            {
                valid = true;
                break;
            }
        }
    }

    Json(TotpVerifyResponse {
        valid,
        step: current_step,
    })
}

async fn mcp_handler(State(state): State<AppState>, Json(req): Json<McpRequest>) -> Json<McpResponse> {
    let _ = req.jsonrpc;
    let result = match req.method.as_str() {
        "tools/list" => serde_json::json!({
            "tools": [
                {
                    "name": "thadam_parse_inr",
                    "description": "Parse INR currency string into exact integer paise",
                    "inputSchema": {
                        "type": "object",
                        "properties": { "amount": { "type": "string" } },
                        "required": ["amount"]
                    }
                },
                {
                    "name": "thadam_sync_status",
                    "description": "Report profile frame counts stored on this self-hosted sync server",
                    "inputSchema": { "type": "object", "properties": {} }
                }
            ]
        }),
        "tools/call" => {
            let name = req
                .params
                .as_ref()
                .and_then(|p| p.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if name == "thadam_parse_inr" {
                let raw = req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("arguments"))
                    .and_then(|a| a.get("amount"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("0");
                let paise = thadam_core::money::parse_inr_to_paise(raw).unwrap_or(0);
                serde_json::json!({
                    "content": [{ "type": "text", "text": format!("{paise} paise ({})", thadam_core::money::format_paise_inr(paise, false)) }]
                })
            } else {
                let store = state.frames.read().await;
                let counts: HashMap<&String, usize> = store.iter().map(|(k, v)| (k, v.len())).collect();
                serde_json::json!({
                    "content": [{ "type": "text", "text": serde_json::to_string(&counts).unwrap_or_default() }]
                })
            }
        }
        _ => serde_json::json!({ "ok": true }),
    };

    Json(McpResponse {
        jsonrpc: "2.0",
        id: req.id,
        result,
    })
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("THADAM_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8787);

    let state = AppState {
        backend: StorageBackend::from_env(),
        frames: Arc::new(RwLock::new(HashMap::new())),
    };

    let app = Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/sync/:profile_id/push", post(push_deltas))
        .route("/api/v1/sync/:profile_id/pull", get(pull_deltas))
        .route("/api/v1/auth/verify-totp", post(verify_totp))
        .route("/mcp", post(mcp_handler))
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("Thadam Sync & MCP Server listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind port");
    axum::serve(listener, app).await.expect("serve");
}
