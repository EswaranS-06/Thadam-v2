# thadam-core (Rust Core + Tauri 2 Mobile & Desktop Build Guide)

`thadam-core` mirrors the exact integer-paise money arithmetic, UTC/timezone & moved-time lateness rules, month-end repeat engine, AES-256-GCM encrypted backup envelope, and `iroh` sync protocol types used in the Thadam web app.

> **Why this folder is uncompiled in the AI Studio preview**: The online preview container has Node.js/npm only (`rustc`, `cargo`, and `wasm-pack` are not installed there). Run the steps below on your own machine to compile and test the Rust crate and package native Android / Windows builds with Tauri 2.

## 1. Run the Rust unit tests locally

```bash
cd rust/thadam-core
cargo test
```

This executes tests covering:
- Exact integer paise parsing (`19.99` -> `1999` paise without float drift) and Indian rupee formatting (`₹1,25,400.50`)
- Exclusion of transfers and balance adjustments from income/expense summaries
- Moved-time lateness rules (`4:00 -> 4:15`, done at `4:15` => `On time` + `moved 15 min later`)
- Midnight timezone boundaries (`Asia/Kolkata`) and leap-year / month-end repeat clamping (`Jan 31 -> Feb 28/29`)
- AES-256-GCM + PBKDF2-SHA256 encrypted backup round-trip and wrong-passphrase rejection (byte-compatible with the browser Web Crypto `.thadam` backup format!)

## 2. Compile to WebAssembly for the web app

Install `wasm-pack` once:

```bash
cargo install wasm-pack
cd rust/thadam-core
wasm-pack build --target web --features wasm --out-dir ../../src/wasm-pkg
```

## 3. Package for Windows & Android with Tauri 2

1. Install Rust targets for Android:
   ```bash
   rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
   ```
2. Initialize Tauri 2 in the project root (pointing `frontendDist` to `../dist`):
   ```bash
   npm install -D @tauri-apps/cli@^2
   npx tauri init
   npx tauri android init
   ```
3. Add `thadam-core = { path = "../rust/thadam-core", features = ["sqlite"] }` to `src-tauri/Cargo.toml` and expose Tauri commands backed by `thadam_core::money`, `thadam_core::time`, `thadam_core::crypto`, and `iroh` P2P QUIC sync.
4. Build native apps:
   ```bash
   npx tauri build          # Windows .exe / .msi
   npx tauri android build  # Android .apk / .aab
   ```
