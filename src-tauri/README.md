# Thadam Tauri 2 Boilerplate (Desktop & Android / iOS)

This folder wraps the React + SQLite WASM web bundle (`../dist`) inside a native **Tauri 2** container sharing `../rust/thadam-core` for native integer money math and schedule rules.

## Prerequisites
- Rust stable toolchain (`rustup`)
- Tauri CLI: `cargo install tauri-cli --version "^2.0"`
- Node.js 20+ (`npm install && npm run build`)

## Desktop (Windows, macOS, Linux)
```bash
# Development (connects to Vite on http://localhost:3000)
cargo tauri dev

# Production installer (.msi/.exe, .dmg/.app, .deb/.AppImage)
cargo tauri build
```

## Android
Install Android Studio SDK (API 34+), NDK, and Rust targets:
```bash
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cargo tauri android init
cargo tauri android dev
cargo tauri android build --apk
```

## iOS (macOS + Xcode required)
```bash
rustup target add aarch64-apple-ios x86_64-apple-ios aarch64-apple-ios-sim
cargo tauri ios init
cargo tauri ios build
```
