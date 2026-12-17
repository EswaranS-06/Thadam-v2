# PRODUCT.md — Thadam

## Mission
Thadam is a private, local-first daily operating system uniting personal and family **money**, **tasks**, **time tracking**, and **day/week planning** in a single cohesive product. Built India-first (INR `₹`, lakhs/crores grouping, April–March fiscal year, UPI/Indian bank statement imports, multi-language UI) with full multi-currency and international support.

## Core Invariants
1. **Zero Cloud Lock-In**: All records live in local SQLite (`sql.js` WASM + IndexedDB/OPFS in browser; `rusqlite` in Tauri 2 native builds). Zero ads, zero tracking, zero required login.
2. **Exact Integer Money**: Every monetary amount is stored in integer minor units (paise/cents). Never uses floating-point arithmetic. Transfers and balance adjustments never inflate income or expenses.
3. **Safe Math Evaluation**: Amount inputs accept arithmetic (`120+35*2`) evaluated via a recursive-descent parser—never `eval()` or `Function()`.
4. **Honest Time & Lateness**: All timestamps store UTC epoch milliseconds paired with device/transaction timezones. Lateness compares actual start against the **moved** start (`plannedStartUtc`) and preserves the move delta (`moved 15 min later`).
5. **Single Active Timer**: Only one timer runs across the workspace at any time, persisting across reloads; switching tasks automatically stops and logs the prior task.
6. **Optional BYOK AI**: AI features are strictly off by default with zero outbound requests unless explicitly enabled with a user-supplied key stored locally.
7. **Privacy-Respecting Accounting**: Never requests bank account numbers, card numbers, CVVs, or banking credentials.
