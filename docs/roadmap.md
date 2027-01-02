# Calora Roadmap & Design Decisions

Consolidated view of shipped milestones, queued next phases, and key technical decisions for Calora (`tweissin/weight`).

- **Related:** [README](../README.md) | [Architecture](architecture.md) | [Muse Weight API](muse-weight-api.md) | [Apple Health iOS Shortcut](apple-health-ios-shortcut.md)

---

## 1. Shipped (Live)

- **Calora Phase 1 — Core Daily Tracker & Hosting (PRs #1–#3, #6–#7):**
  - Daily Log (date switcher, horseshoe calorie budget ring, 2-page nutrient progress strip, Done Logging toggle & streak, Breakfast/Lunch/Dinner/Snacks cards, 65+ starter foods + Quick Add + Custom Foods, 20 MET exercise presets, water tracker)
  - Dashboard (weekly calorie bar chart, macro donut & stacked bars, streak dots, 10-day rolling weight average)
  - Goals & Plan (interactive SVG weight chart with goal & projection lines, Record Weight modal, Journey milestones, Mifflin-St Jeor Plan editor)
  - Automated AWS S3 + CloudFront deploy via GitHub Actions (`.github/workflows/deploy-aws.yml`) and CloudFormation template (`infra/weight-aws.yaml`); temporary Cloud Run preview service removed (PR #3)
  - Dedicated full-viewport `Sign in with Google` gate (`#auth-gate`) and `#account-menu-popover` account menu (PRs #6–#7)
- **Muse Weight & Food Tracker Write API — Phase A (PRs #4–#5):**
  - Design doc + review amendments + `gcloud` operator runbook ([`docs/muse-weight-api.md`](muse-weight-api.md))
  - Hardened `firestore.rules` (server-only internal collections denied; optional `version` & immutable `source` added; `shopping_*` preserved verbatim; audited `4/5` independently on `weight_*`)
  - Composite `(ownerId ASC, date ASC)` indexes on `weight_food_entries` and `weight_exercise_entries`; TTL policies on `weight_audit_log`, `weight_idempotency`, and `weight_rate_limits`
  - Live `museWeightApi` Cloud Function v2 (`GET /summary`, `GET/POST/PATCH /foods`, `GET/POST/PATCH /custom-foods`), end-to-end Muse voice/chat logging verified
- **Muse Weight & Food Tracker Write API — Phase B (PR #10, code/rules deployed; secret v2 scope flip pending):**
  - New endpoints: `GET /weight`, `PUT /weight/:date` (10-year backfill + latest-date profile & budget sync), `GET/POST/PATCH /exercise`, `PATCH /daily-status/:date` (water & Done Logging)
  - Optional `version` + immutable `source` parity on `weight_exercise_entries`, `weight_entries`, and `weight_daily_status` (rules re-audited `4/5` independently on `weight_*`, `shopping_*` preserved verbatim, `weight_entries` composite index created)
  - 23/23 tests passing including cross-runtime `GET /summary` and budget calculation parity
  - Reverse sync recipes added for Apple Health → Calora weight & Apple Watch workouts ([`docs/apple-health-ios-shortcut.md`](apple-health-ios-shortcut.md#7-reverse-sync-recipes-apple-health--calora))
- **Calora → Apple Health Sync (iOS Shortcuts):**
  - Automated daily 8:00 AM Personal Automation syncing yesterday's completed `budget.foodCalories` into Apple Health (`Dietary Energy`) with duplicate guard ([`docs/apple-health-ios-shortcut.md`](apple-health-ios-shortcut.md))
- **Calora Phase 2 — Richer Food Modeling (branch `feat/phase-2-food-modeling`; `firestore.rules` deployed, PR pending):**
  - Multi-unit serving engine (`g`, `oz`, `cup`, `ml`, `tbsp`, `fl oz`, `each`, native serving) + optional `gramsPerServing`/`mlPerServing` on custom foods
  - Multi-ingredient **Recipes** (`weight_recipes`) with automatic per-serving nutrition & optional cooked `totalGrams`
  - **Saved Meals** (`weight_saved_meals`) with one-tap "Save Meal" from logged meal cards, checklist subset logging, and multi-select quick logging in `AddFoodModal`
  - Hardened `firestore.rules` (audited `4/5` independently on `weight_*`, `shopping_*` preserved verbatim, deployed ruleset `edf6f2fc-4d64-4420-8df2-1106d090fb34`) and unit tests (`npm test`, 7/7 passing) wired into `deploy-aws.yml`

---

## 2. Upcoming / Queued Workstreams

- **Calora Phase 3 — LoseIt CSV Import / Export:**
  - Import historical weight entries and food logs from LoseIt CSV exports
  - Export Calora data to CSV for portability and backup
- **Calora Phase 4 — Barcode & Online Food Search:**
  - Barcode/UPC camera and manual scanner backed by Open Food Facts
  - Searchable online food database
- **Muse API Phase C — Additional Household Member Rollout:**
  - Onboard additional household users with their own Firebase Auth `uid`, `firestore.rules` allowlist entry, profile doc, and isolated `MUSE_WEIGHT_API_TOKENS` record (`ownerId === principal.uid`, zero API code changes)
- **Maintenance & Polish Backlog:**
  - Optional custom `/weight/` iOS Home Screen icon set (with cache-busting query strings in `index.html`) so `/weight/` stands out from `/shopping` and `/finance`
  - Tighten browser `version` update check in `firestore.rules` from `>=` to exact `+1` once all active clients run v4+
  - Restrict unused `allow delete` on `weight_daily_status` if browser deletion is not needed
  - Sync `firebase-blueprint.json` numeric types (`integer`) and `version` max (`1000000000`) with enforced `firestore.rules`
  - Upgrade GitHub Actions workflow actions (`actions/checkout`, `actions/setup-node`, `aws-actions/configure-aws-credentials`) off Node.js 20 when newer major versions are adopted

---

## 3. Key Design Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| **Firebase Project** | Reuse `shopping-list-c3ab2` (`weight_*` namespace) | Shares Google Sign-In across `/shopping`, `/finance`, and `/weight` with zero duplicate project overhead; isolated via `weight_*` collection prefix and `ownerId == request.auth.uid` rules. |
| **Frontend Hosting** | AWS S3 + CloudFront `/weight/` subpath | Matches the existing `www.tomweissinger.com` hosting setup (same pattern as `/finance`) with automated GitHub Actions deploys and zero always-on server cost. |
| **Signed-Out UX** | Full-viewport `Sign in with Google` gate (`#auth-gate`) | Avoids confusing empty/uneditable tracker screens (especially inside isolated iOS Home Screen PWA storage where Safari sign-in is not shared). |
| **Nutrition Storage** | Total nutrition on `weight_food_entries`; per-serving on `weight_custom_foods` | Matches Calora's UI calculations and keeps `GET /summary` aggregation simple and unambiguous; Muse handles portion multiplication before `POST /foods`. |
| **Concurrency Control** | Transactional `version` bump on web edits + optional `If-Match` in API | Prevents Muse `PATCH` updates from silently overwriting manual edits made in the PWA; `runTransaction` ensures unversioned legacy docs bump cleanly to `2`. |
| **API Safety Defaults** | No hard `DELETE` routes in Muse API Phase A; immutable `source` | Mistakes made via voice/chat are corrected via `PATCH` or deleted intentionally in the PWA; `source` (`'web'` vs `'muse'`) records provenance on every entry. |
| **Apple Health Bridge** | iOS Shortcuts calling `GET /summary` | PWAs cannot access Apple HealthKit directly; iOS Shortcuts avoids third-party paid sync apps and uses a local `calora-last-synced.txt` file to prevent duplicates. |
| **Summary Consistency** | Shared golden fixtures (`shared/summary-golden-fixtures.json`) | Keeps `src/utils/calculations.ts` and `functions/src/summary.js` in sync so the PWA and Muse never disagree on daily calories or remaining budget. |
