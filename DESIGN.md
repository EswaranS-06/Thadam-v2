# DESIGN.md — Thadam UI/UX Constitution (Impeccable + Unslop)

## 1. Aesthetic Direction: Quiet Daylight Ledger Studio
Thadam feels like a calm, high-precision paper ledger paired with a mechanical studio chronometer—never a generic SaaS template or neon crypto dashboard.

### Themes & Surface Tokens
- **Daylight Studio (Default Light)**:
  - Canvas (`60%`): Warm neutral paper-slate (`#F6F6F3`)
  - Structural Surface (`30%`): Crisp white paper (`#FFFFFF`) with `1px` hairline borders (`#E5E5E0`)
  - Ink: Deep warm-slate (`#14181F` primary, `#525B66` secondary)
  - Accent (`10%`): Forest Green (`#15803D`) reserved strictly for primary CTAs, active tabs, and focus rings
- **Evening Slate (Dark)**:
  - Canvas: `#0B0F14`
  - Surface: `#121821` with `1px` border `#1F2937`
  - Ink: `#F1F5F9` (with optical dark-mode weight compensation)
  - Accent: `#22C55E`
- **Zen Mode**: Suppresses secondary dashboard chrome, non-essential metric kickers, and ambient badges so only today's active work and cashflow remain visible.

## 2. Typography & Tabular Precision
- **Display**: `Plus Jakarta Sans` (SemiBold 600 / Bold 700), `text-wrap: balance`, zero orphan headline words.
- **Prose / Controls**: `DM Sans` (Regular 400 / Medium 500), 14–15px base, clean scannability.
- **Data & Currency**: `JetBrains Mono` with strict `font-variant-numeric: tabular-nums` on every rupee/FX figure, timer, duration, percentage, date stamp, and SHA-256 checksum.
- **India-First Localization**: Default `en-IN` lakhs/crores digit grouping (`₹1,25,400.50`), April–March fiscal year option, and built-in translations for English, Hindi (`हिन्दी`), Tamil (`தமிழ்`), and Kannada (`ಕನ್ನಡ`).

## 3. Unslop & Anti-Pattern Bans
1. **Zero Pill Badge Clutter**: Categories, tags, dates, priorities, and statuses render as quiet unboxed text separated by `·` or `/`. Interactive segmented tabs remain clean rectangular `<button>` groups.
2. **Zero Card-Within-Card Nesting**: Separate sub-lists and summaries inside containers using `divide-y` hairline borders or subtle background contrast—never bordered cards wrapped inside outer bordered cards.
3. **Zero Mechanical / Botsplaining Copy**: No `Local SQLite` telemetry tags in headers, no code-comment headers (`// 01`), no repetitive explanatory subtitles under obvious headings. Keep helper copy terse; preserve brief 1-line tips only on empty states.
4. **Zero Left-Border Stripes or Decorative Dots**: No `border-l-4` callouts and no static pulsing status dots next to titles.
5. **Single-Line Controls & Touch Ergonomics**: Every nav link, tab, and button keeps `whitespace-nowrap shrink-0`. Primary mobile touch targets `>= 44px–48px`; aggregate mobile sticky chrome `<= 15%` of viewport height.
6. **Accessible State Signaling**: Never signal success/warning/error by color alone; pair semantic tints with explicit labels or icons and visible `focus-visible` outlines.

## 4. Pre-Feature Audit Summary (Existing Views Fixed)
- Removed pseudo-technical `Local SQLite` header telemetry from `ShellLayout`.
- Standardized light/dark semantic CSS variables in `src/index.css` (`--bg-canvas`, `--bg-surface`, `--border-hairline`) plus Zen mode support.
- Enlarged undersized `28px–32px` controls in `PlannerView`, `TasksView`, `MoneyView`, and `SettingsView` to `>= 36px` desktop / `44px` mobile hit targets.
- Eliminated nested double-bordered cards in `SettingsView`, `PlannerView`, and `EndOfDayModal` in favor of clean hairline dividers and elevated single surfaces.
- Unified desktop navigation (`Today`, `Planner`, `Tasks`, `Money`, `Insights`, `Settings`) and mobile thumb navigation (`Today`, `Plan`, `Tasks`, `Money`, `More` sheet with Insights/Reports/Settings).
