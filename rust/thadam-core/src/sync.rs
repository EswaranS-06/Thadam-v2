use serde::{Deserialize, Serialize};

/// Pairing ticket encoded into QR code or short pairing code for direct E2EE sync via `iroh`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairingTicket {
    pub version: u8,
    pub device_name: String,
    pub node_id_hex: String,
    pub room_secret_b64: String,
    pub created_utc: i64,
}

/// Signed/encrypted delta envelope exchanged directly over an `iroh` QUIC stream.
/// All record conflicts resolve deterministically by `(updated_at_utc, device_id)`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncDeltaFrame {
    pub profile_id: String,
    pub seq: u64,
    pub sender_node_id: String,
    pub sent_utc: i64,
    pub encrypted_ops_b64: String,
}
