# FSAssist — System & Product Design Specification

**Date:** 2026-11-25  
**Project:** FSAssist (BFP Local Fire Station Inspection, Renewal & Auto-Texting Desktop Utility)  
**Architecture Reference:** Co-Teach Desktop Architecture (Tauri v2 + Rust + SQLite + React 18 + Tailwind CSS v3)

---

## 1. Intent and the Why

Local Bureau of Fire Protection (BFP) fire stations currently manage business Fire Safety Inspection Certificates (FSIC) manually:
1. A business owner/representative applies at the station with requirements.
2. Staff record the entry in an Excel spreadsheet.
3. Inspectors visit the premises, issue an Inspection Order (IO) date and Notice of FSI, and subsequently issue the FSIC Number and FSIC Date Issued.
4. Because stations are required to notify business owners when they have **1 month (30 days) left** before their FSIC expires, staff manually scan the spreadsheet for upcoming expirations and manually text each client from a station phone.

**FSAssist** replaces this manual spreadsheet-and-phone grind with a calm, desktop-native utility modeled after Co-Teach, re-themed in Fire Station Crimson & Ember tones. All client data remains **100% local** in an on-device SQLite database (no cloud database or server storage).

To sustain the software as a commercial product sold to local fire stations on a **monthly subscription**, FSAssist gates its high-value automation—specifically the **1-Month Auto-Texting Engine** (using the station's existing unli-text SIM via a connected Android phone or USB GSM modem) and **bulk automated reminder workflows**—behind an offline-verifiable monthly license key.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Frictionless Excel Transition:** Import existing station `.xlsx` and `.csv` spreadsheets into SQLite with tolerant header mapping, and export current records back to `.xlsx` or `.csv` at any time.
- **Complete Client & Inspection CRUD:** Track all core BFP fields (`Number`, `ID Number`, `IO Date Issued`, `Notice of FSI`, `Inspection Team`, `FSIC Number`, `FSIC Date Issued`, `Owner/Representative`, `Business Name`) plus `Mobile Number`, `Expiration Date` (defaulting to `FSIC Date Issued + 1 year`, overridable), `Reminder Status`, and past-year renewal history.
- **1-Month Renewal Countdown Radar:** Automatically surface any record whose expiration date is **30 days or less away** (and highlight overdue records), displaying a live human-readable countdown in months, weeks, and days (e.g., `29 days left (1 mo)`, `2 weeks, 3 days left`, `5 days left`).
- **Local Unli-Text Auto-Texting Engine:** Automatically (or via one-click batch send) dispatch customizable SMS renewal reminders when clients enter the 30-day renewal window using the station's own unli-text SIM (via an Android phone local bridge/ADB or a USB GSM serial modem, plus a built-in Simulator mode for testing without hardware).
- **Offline Monthly Subscription Paywall:** Enforce a monthly subscription locally in compiled Rust using Ed25519 cryptographically signed license tokens (`FSA-PRO-...`) and monotonic clock rollback protection, accompanied by a vendor CLI tool to generate monthly keys now (and wire into payment webhooks later).
- **Co-Teach Desktop UX & Visual Fidelity:** Replicate Co-Teach's 3-tier frameless shell (`TitleBar` + `Header` with slide-out `Drawer` + `Main Canvas`), typography (`Cal Sans`, `Plus Jakarta Sans`, `Inter`), accessibility discipline, dirty-modal protection, and light/dark theme persistence (`fsa-theme`) in a Fire Station Crimson & Ember palette.

### Non-Goals (v1)
- Cloud database synchronization or multi-station central cloud dashboards.
- Online payment checkout or live webhook server hosting inside v1 (v1 uses signed monthly license keys that the vendor issues manually or via a standalone script; payment webhooks will call this key generator in a future phase).
- Paid third-party cloud SMS gateways (e.g., Twilio/Semaphore) as the primary transport, since stations already have unli-text SIM plans.

### Anti-Goals (What Would Make This a Failure)
- **Silent Data Loss or Destructive Overwrites:** Re-importing an Excel sheet or renewing a client for a new year must never silently destroy existing records or wipe out prior inspection history.
- **Accidental SMS Spam Loops:** The auto-texter must never repeatedly text the same client every time the app opens or every hour once their 1-month reminder has already been sent for the current renewal cycle.
- **Trivially Bypassed or Hostile Paywall:** A paywall that can be defeated simply by setting the Windows clock back a month, or conversely, a paywall that locks the fire station out of viewing or exporting their own existing client data when a subscription lapses.

---

## 3. Constraints

- **Strictly Local Data Storage:** All client records, renewal histories, SMS logs, and settings must live on the local machine (`SQLite` in the OS app-data directory via Tauri). No client PII leaves the machine over the internet.
- **Tech Stack Parity with Co-Teach:**
  - **Backend:** Tauri v2 (`decorations: false`), Rust (Edition 2021), Tokio, SQLite via `sqlx` (0.8) with embedded migrations, `chrono`, `serde`/`serde_json`, `csv`, plus `calamine` & `rust_xlsxwriter` for native `.xlsx` read/write, `ed25519-dalek` for offline license verification, and `serialport` / local HTTP / ADB process bridge for local SMS hardware.
  - **Frontend:** React 18 + TypeScript + Vite 5 + React Router DOM v6 (`HashRouter`), Tailwind CSS v3 + `clsx` + `tailwind-merge`, `@radix-ui/react-dialog`, `motion` (`motion/react`), `lucide-react`, `react-hook-form` + `zod`, `recharts`.
  - **Quality & Testing:** Vitest + React Testing Library + `cargo test` for Rust business logic (countdown calculations, Excel parser, SMS deduplication, Ed25519 license verification).

---

## 4. Approaches Considered

### Approach 1: Pluggable Local SMS Engine (Android Bridge + USB GSM Modem + Simulator) & Rust-Enforced Ed25519 Paywall *(Selected)*
- **Summary:** Native Rust handles SQLite (`sqlx`), `.xlsx`/`.csv` import/export (`calamine` + `rust_xlsxwriter` + `csv`), the 30-day renewal scheduler, an Ed25519 offline license verifier with monotonic timestamp tracking, and a pluggable `SmsTransport` trait supporting:
  1. **Android Phone Local Bridge / ADB** (sends via the station's Android phone over local Wi-Fi/USB tethering HTTP relay or USB ADB).
  2. **USB GSM Serial Modem** (sends via `AT+CMGS` commands over COM/tty ports).
  3. **Simulator / Dry-Run Mode** (logs and simulates SMS dispatch locally for testing and demos).
- **Trade-offs:** Slightly more Rust backend structure upfront, but supports both hardware setups stations actually use, handles `.xlsx` natively, and keeps license verification tamper-resistant in compiled Rust.
- **Why chosen:** Gives stations hardware flexibility with their existing unli-text SIM, ships with an immediately testable Simulator, and enforces the monthly paywall cleanly offline.

### Approach 2: USB GSM Modem Dongle Only (`AT+CMGS`) + Frontend SheetJS Excel
- **Summary:** Supports only serial `AT+CMGS` USB SIM dongles in Rust and parses Excel files in the React frontend.
- **Trade-offs:** Less Rust SMS code, but modern Android phones do not expose `AT+CMGS` serial ports over USB, forcing every station to buy a dedicated USB GSM modem stick. Rejected.

### Approach 3: Android ADB-Over-USB Only + Rust Backend
- **Summary:** Sends SMS strictly by shelling out to `adb` over a USB cable to an Android phone in Developer Mode.
- **Trade-offs:** Requires no phone companion app, but Windows OEM ADB driver issues and recurring Android *"Allow USB Debugging?"* prompts are brittle for non-technical station personnel, and it excludes USB GSM modems. Rejected.

---

## 5. Detailed Design (What Was Decided)

### 5.1 UI Architecture, Navigation & Visual System

FSAssist uses Co-Teach's **3-Tier Vertical Shell** (`Layout.tsx` & `TitleBar.tsx`) with the **Unified Command Workspace + Focused Drawer Pages** layout selected during visual review:

1. **Tier 1 — Custom Title Bar (`56px`, `bg-surface border-b border-border print:hidden`):**
   - **Left:** Clickable app identity button (`24px` left padding, `20x20px` flame/shield app icon, `8px` gap, `15px font-brand` **"FSAssist"** wordmark) navigating to `/`, followed by compact status pills for **Subscription Tier** (`PRO ACTIVE • 18d left` or `FREE / EXPIRED`) and **SMS Hardware Status** (`GSM Ready`, `Android Connected`, or `Simulator`).
   - **Center:** Draggable region (`data-tauri-drag-region`).
   - **Right:** Native-style window controls (`46x56px` hitboxes) for Minimize, Maximize/Restore, and Close (`#e81123` hover, `#c4101e` active).

2. **Tier 2 — Application Header (`48px` / `h-12`, `bg-surface border-b border-border px-4 print:hidden`):**
   - **Left:** Hamburger button opening a `w-72 (max-w-[85vw])` slide-out drawer animated with `motion/react` (`x: -300 -> 0`, `0.18s easeOut`), plus breadcrumb `FSAssist / <Current Page Title>`.
   - **Drawer Sections:**
     - **OPERATIONS:**
       - `Command Workspace` (`/`) — Unified 1-Month Renewal Countdown Radar + Searchable Client Registry Table.
       - `Auto-Texting & SMS Logs` (`/sms`) — Automated queue, message template editor, hardware connection setup (Android Phone Bridge / USB GSM Modem / Simulator), and SMS dispatch audit history.
     - **TOOLS & DATA:**
       - `Excel Import & Export` (`/excel`) — Guided `.xlsx`/`.csv` import with column preview/mapping and duplicate resolution, plus one-click `.xlsx`/`.csv` export.
       - `Print Notices & Reports` (`/reports`) — Printable 1-Month Renewal Reminder List and Inspection Summary (uses `print:hidden` chrome).
     - **GENERAL:**
       - `Subscription & License` (`/subscription`) — Current plan status, days remaining, feature matrix, and offline license key activation (`FSA-PRO-...`).
       - `Station Settings` (`/settings`) — Station name, default reminder thresholds, and database backup/restore.
     - **Drawer Footer:** Appearance block with 3-way `Light / Dark / System` segmented toggle persisted to `localStorage` (`fsa-theme`) with an inline `<script>` in `index.html` to prevent flash on startup.
   - **Right (`ml-auto`):** Contextual action buttons (on `/`: `Import / Export Excel`, `Auto-Text Due (N)`, `+ New Client Record`).

3. **Tier 3 — Main Canvas (`<main className="flex-1 overflow-y-auto p-5">` -> `<div className="mx-auto max-w-6xl space-y-5">`):**
   - **On `/` (Unified Command Workspace):**
     - **Top Strip — Mandatory 1-Month Renewal Countdown Radar:** Collapsible high-visibility card highlighting all clients whose FSIC expires within **30 days or less** (plus an overdue toggle). Each card/row shows the exact countdown formatted in months/weeks/days (`29 days left (1 mo)`, `2 weeks, 3 days left`, `5 days left`, or `Overdue by 4 days`), owner/mobile number, reminder status badge (`Pending 1-Month SMS`, `SMS Sent <date>`), and quick actions (`Send SMS`, `Renew`).
     - **Bottom Section — Client Registry Table:** Search bar (instant filter across `Business Name`, `Owner/Representative`, `FSIC Number`, `ID Number`, `Number`, `Inspection Team`, `Notice of FSI`), status filter pills (`All`, `Nearing Expiry ≤1 Mo`, `Overdue`, `Valid >1 Mo`, `Pending FSIC`), and paginated/virtualized data table with row actions (`Text`, `Edit`, `Renew`, `History`, `Delete`).

### 5.2 Typography & Fire Station Color System

- **Typography (matching Co-Teach):**
  - `font-brand`: `"Cal Sans", "Plus Jakarta Sans", "Inter", "Arial", sans-serif` (`font-weight: 400`, `letter-spacing: 0.01em`)
  - `font-display`: `"Plus Jakarta Sans", "Inter", "Aptos Display", "Aptos", "Helvetica Neue", "Arial", sans-serif` (weights 500–800, `letter-spacing: -0.015em`)
  - `font-sans`: `"Inter", "Plus Jakarta Sans", "Aptos", "Helvetica Neue", "Arial", sans-serif` (base `14px`, `antialiased`)

- **Color Tokens (`index.css` HSL variables):**
  - **Light Mode (`:root`) — Crisp Warm Ash & BFP Crimson:**
    - `--bg`: `10 33% 97%` (`#FAF6F5`)
    - `--surface`: `0 0% 100%` (`#FFFFFF`)
    - `--surface-2`: `12 29% 94%` (`#F4ECEA`)
    - `--border`: `8 24% 86%` (`#E5D6D4`)
    - `--fg`: `3 33% 13%` (`#2B1615`)
    - `--muted`: `5 12% 40%` (`#735C5A`)
    - `--accent`: `0 66% 48%` (`#C92A2A` — BFP Crimson)
    - `--accent-fg`: `0 0% 100%` (`#FFFFFF`)
    - `--danger`: `0 78% 42%` (`#BF1717` — Overdue / Destructive)
    - `--success`: `152 60% 32%` (`#218356` — Active / Renewed / SMS Sent)
    - `--warn`: `17 88% 45%` (`#D9480F` — Fire Ember Orange for ≤1-Month Countdown)
  - **Dark Mode (`.dark`) — Ember Charcoal & Flame Red:**
    - `--bg`: `0 6% 10%` (`#1A1717`)
    - `--surface`: `0 7% 14%` (`#262121`)
    - `--surface-2`: `0 7% 22%` (`#3B3333`)
    - `--border`: `5 8% 26%` (`#473D3C`)
    - `--fg`: `4 20% 91%` (`#EDE5E4`)
    - `--muted`: `7 10% 68%` (`#B5A6A4`)
    - `--accent`: `7 86% 62%` (`#F25F4C` — Flame Accent)
    - `--accent-fg`: `0 6% 10%` (`#1A1717`)
    - `--danger`: `0 84% 68%` (`#F26969`)
    - `--success`: `152 55% 52%` (`#41C789`)
    - `--warn`: `27 96% 61%` (`#FB923C` — Bright Ember Orange)

### 5.3 Data Model (SQLite Schema)

1. **`clients` table:**
   - `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`)
   - `record_number` (`TEXT NOT NULL` — user's `number`, e.g., `#041` or `41`)
   - `id_number` (`TEXT NOT NULL` — `ID number`, indexed)
   - `business_name` (`TEXT NOT NULL`, indexed)
   - `owner_name` (`TEXT NOT NULL` — `name of owner/representative`, indexed)
   - `mobile_number` (`TEXT NOT NULL DEFAULT ''` — normalized PH mobile format `09XXXXXXXXX` or `+639XXXXXXXXX`)
   - `io_date_issued` (`TEXT` — ISO date `YYYY-MM-DD`, nullable if pending inspection)
   - `notice_of_fsi` (`TEXT NOT NULL DEFAULT ''` — e.g., `Passed`, `Comply-FSI`, `Notice to Comply`, etc.)
   - `inspection_team` (`TEXT NOT NULL DEFAULT ''` — inspector names)
   - `fsic_number` (`TEXT NOT NULL DEFAULT ''`, indexed)
   - `fsic_date_issued` (`TEXT` — ISO date `YYYY-MM-DD`, nullable if FSIC not yet issued)
   - `expiration_date` (`TEXT` — ISO date `YYYY-MM-DD`; auto-computed as `fsic_date_issued + 1 year` when `fsic_date_issued` is set, but manually editable)
   - `reminder_status` (`TEXT NOT NULL DEFAULT 'PENDING'` — `PENDING`, `SENT_30D`, `MANUAL_SENT`, `RENEWED`)
   - `last_reminded_at` (`TEXT` — ISO timestamp of last SMS sent)
   - `notes` (`TEXT NOT NULL DEFAULT ''`)
   - `created_at`, `updated_at` (`TEXT NOT NULL`)

2. **`renewal_history` table:**
   - Stores archived snapshots whenever a client record is renewed for a new cycle (`client_id`, `io_date_issued`, `notice_of_fsi`, `inspection_team`, `fsic_number`, `fsic_date_issued`, `expiration_date`, `archived_at`).

3. **`sms_logs` table:**
   - Tracks every SMS attempt (`id`, `client_id`, `recipient_number`, `message_body`, `trigger_type` [`AUTO_30D`, `MANUAL`, `BATCH`], `transport_used` [`ANDROID_BRIDGE`, `GSM_SERIAL`, `SIMULATOR`], `status` [`SENT`, `FAILED`], `error_message`, `sent_at`, `cycle_expiration_date`).
   - Prevents duplicate auto-texts by checking `(client_id, cycle_expiration_date, trigger_type)` where `status = 'SENT'`.

4. **`app_state` / `subscription_state` table:**
   - Stores `license_key`, `station_name`, `plan_tier`, `activated_at`, `expires_at`, `max_seen_utc` (updated monotonically on every app tick to detect system clock rollback), SMS template configuration, and hardware transport settings.

### 5.4 1-Month Countdown Calculation

- Countdown begins surfacing in the **1-Month Renewal Countdown Radar** when `0 <= (expiration_date - today_local) <= 30 days` (with a separate tab/filter for `Overdue` where `days_left < 0`).
- **Human-readable badge formatter:**
  - `30 days` -> `1 month left (30d)`
  - `14..29 days` -> `X weeks, Y days left` (e.g., `2 weeks, 3 days left`)
  - `7..13 days` -> `1 week, Y days left`
  - `1..6 days` -> `X days left`
  - `0 days` -> `Expires today`
  - `< 0 days` -> `Overdue by X days`

### 5.5 Excel (`.xlsx` & `.csv`) Import & Export

- **Import Flow:**
  1. User picks an `.xlsx` or `.csv` file via Tauri native file dialog.
  2. Rust parses the sheet headers and auto-matches columns to the 9 BFP fields + optional `Mobile Number` and `Expiration Date` (case-insensitive fuzzy matching, e.g., `"Name of Owner/Representative"`, `"IO Date"`, `"FSIC No."`).
  3. UI shows a preview modal where staff can adjust any column mapping and choose how to handle rows with matching `ID Number` or `FSIC Number` (**Update existing** vs. **Skip duplicates** vs. **Import as new**).
  4. Missing `Expiration Date` values in the Excel file are automatically derived as `FSIC Date Issued + 1 year`.
- **Export Flow:**
  - One-click export of either **All Records** or **Current Filtered View (e.g., Nearing Expiry ≤1 Month)** to formatted `.xlsx` (with column widths and header styling via `rust_xlsxwriter`) or `.csv`.

### 5.6 Auto-Texting Engine (Option A: Station Unli-Text SIM)

- **Customizable Template with Placeholders:**
  - Default template:
    `"BFP REMINDER: Good day {owner_name}, your Fire Safety Inspection Certificate ({fsic_number}) for {business_name} will expire on {expiration_date} ({countdown}). Please visit the Fire Station to process your renewal. Thank you."`
- **Dispatch Modes:**
  1. **Automatic Background Dispatch (toggleable when Pro subscription is active):** When the app is open and hardware is connected, automatically queues and sends reminders to clients entering the `<= 30 days` window who haven't received their 1-month reminder for the current `expiration_date` cycle, throttled with a 5-second delay between texts so the carrier's unli-text fair-use filter doesn't flag the SIM.
  2. **Supervised One-Click Batch Dispatch ("Auto-Text Due (N)"):** Opens a confirmation modal listing the `N` clients currently due for their 1-month reminder, allowing staff to uncheck anyone before clicking **Send All Texts**.
- **Hardware Transports (`SmsTransport` in Rust):**
  - **Mode 1 — Android Phone Bridge (Local HTTP Gateway App or USB ADB):**
    - *Builder Call:* Rather than maintaining a custom Android APK, Mode 1 supports two built-in sub-modes selectable in `/sms`:
      1. **Local HTTP SMS Gateway App (Wi-Fi / USB Tethering):** Connects to a free off-the-shelf Android gateway app running on the station phone (presets for *Traccar SMS Gateway* and *Android SMS Gateway* local server, plus a custom `URL + Auth Token + JSON body` option).
      2. **ADB over USB Cable:** Runs `adb` commands to dispatch SMS directly through a USB-connected Android phone.
  - **Mode 2 — USB GSM Serial Modem:** Connects to selected COM / `/dev/ttyUSB*` port at configurable baud rate (`9600` / `115200`) and executes `AT+CMGF=1` (text mode) and `AT+CMGS="<number>"`.
  - **Mode 3 — Simulator Mode:** Simulates a 600ms network delay and records the message in `sms_logs` so staff and developers can test and preview everything offline without hardware plugged in.

### 5.7 Monthly Subscription Paywall & Offline License Architecture

- **What is Always Available (Free / Expired State):**
  - Viewing and searching all client records.
  - Creating/editing client records manually and viewing the 1-Month Countdown list on screen.
  - **Importing existing `.xlsx` / `.csv` sheets and exporting raw `.csv` backups** (*Builder Call:* Keeping Excel import open even before activation lets a new or expired station load their spreadsheet and immediately see how many businesses are expiring in ≤30 days, creating the "aha!" prompt to subscribe to Pro to auto-text them—while raw `.csv` export guarantees they are never locked out of their data).
- **What is Gated Behind the Monthly Pro Paywall (`🔒 PRO`):**
  1. **Auto-Texting Engine** (Automatic background 1-month SMS reminders, one-click Batch SMS dispatch, and single-click SMS reminders).
  2. **Formatted `.xlsx` Management Report Exports** (styled multi-column BFP summary workbooks).
  3. **One-Click Printable Renewal Notice / FSI Summary Sheet Generation.**
- **How Offline License Keys Work (Ready Now, Webhook-Ready Later):**
  - The app embeds an **Ed25519 Public Key** inside the compiled Rust binary.
  - You (the vendor) hold the **Ed25519 Private Key** via a companion CLI utility included in the repository (`tools/license-gen`).
  - **Anti-Sharing Station Binding (*Builder Call*):** On first launch, FSAssist generates a short deterministic **Station Installation ID** (e.g., `STN-8F3A-91C2`, stored in SQLite/app-data) and displays it on the Subscription page. When a fire station pays their monthly subscription, `license-gen` produces a compact license code:
    `FSA-PRO-<base64url(payload)>.<base64url(ed25519_signature)>`
    where `payload` contains `{"station":"BFP Central","install_id":"STN-8F3A-91C2","tier":"PRO","issued_at":"2026-11-25","expires_at":"2026-12-25"}`.
    - If `install_id` is set to a station's ID, that key only activates on that station's installation (preventing one station from sharing their monthly key with neighboring stations).
    - `license-gen` also supports `install_id: "*"` so you can issue a universal trial/demo key whenever you want.
  - **Anti-Clock-Rollback Protection:** Every time FSAssist runs, Rust compares `Utc::now()` against `max_seen_utc` stored in SQLite. If the system clock is rolled backward by more than 24 hours to cheat expiration, the app flags a clock-tamper warning and pauses Pro features until the clock is restored or a fresh license key is entered.
  - **Future Webhook Integration:** When you choose your payment provider later (PayMongo, Maya, Stripe, Lemonsqueezy), your serverless webhook simply runs the exact same `ed25519` signing function and emails/texts the new `FSA-PRO-...` monthly key to the station.

---

## 6. Builder Calls & What's Left to the Builder

- **Builder Calls (Sensible Defaults Made):**
  - **Single Mandatory 30-Day Reminder Window:** Matching BFP's 1-month requirement, the automatic countdown radar and auto-texter trigger strictly at `<= 30 days` remaining (`SENT_30D`), with one-click manual re-send available anytime.
  - **Off-the-Shelf Android Gateway Presets + ADB:** For Android Phone Bridge mode, support standard free local Android SMS gateway apps (e.g., *Traccar SMS Gateway* / *Local SMS Gateway* HTTP API over local Wi-Fi or USB tethering) plus USB ADB, avoiding the need to build and maintain a separate custom Android APK.
  - **Station Installation ID Binding (`STN-XXXX-XXXX`):** Bind monthly license keys to a station's generated Installation ID (with wildcard `*` support for demo keys) so one station cannot share its monthly key with other stations.
  - **Open Excel Import, Pro-Gated Automation & Formatted Outputs:** Allow `.xlsx`/`.csv` import on the base tier so stations can import their data and see the 1-Month Countdown Radar immediately, while gating **Auto-Texting**, **Formatted `.xlsx` Reports**, and **Printable Official Notices** behind Pro.
  - **Date parsing tolerance on Excel import:** Accept `YYYY-MM-DD`, `MM/DD/YYYY`, `DD/MM/YYYY`, and Excel serial date numbers automatically so messy station spreadsheets import cleanly without manual reformatting.
  - **SIM Fair-Use Throttling:** Space batch/auto SMS dispatches by 5 seconds per message with a live progress bar and cancellation button.
  - **Sample Seed Data & Demo License Generator:** Include a "Load Demo Station Data" button in Settings (or EmptyState) and a pre-generated 30-day Pro trial license key in the documentation/CLI so the app can be tested end-to-end immediately after build.
- **Left to the Builder during Implementation:**
  - Exact SQLite migration filenames and internal Rust module organization (`src-tauri/src/{db,sms,excel,license,commands}.rs`).
  - Specific component decomposition inside `src/components/` and `src/pages/` following Co-Teach's `ui.tsx`, `Layout.tsx`, `TitleBar.tsx`, and `theme.tsx` conventions.
