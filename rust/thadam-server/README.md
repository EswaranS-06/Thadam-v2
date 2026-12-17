# Thadam Self-Hosted Sync & MCP Server

Lean Rust/Axum server designed to run on a Raspberry Pi or home VPS to sync E2EE `SyncDeltaFrame` blobs and expose a local Model Context Protocol (`/mcp`) endpoint.

## Run Locally
```bash
THADAM_PORT=8787 THADAM_DB_URL=sqlite://thadam-sync.db cargo run --release
```

Supported `THADAM_DB_URL` prefixes: `sqlite://`, `postgres://`, `mysql://`.

## Endpoints
- `GET /api/v1/health`
- `POST /api/v1/sync/:profile_id/push`
- `GET /api/v1/sync/:profile_id/pull?since_seq=0`
- `POST /api/v1/auth/verify-totp`
- `POST /mcp` (`tools/list`, `tools/call`)
