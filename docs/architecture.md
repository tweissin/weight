# Calora System Architecture & Operations

High-level architecture, hosting topology, shared-database isolation boundaries, data invariants, and deployment matrix for Calora (`https://www.tomweissinger.com/weight/`).

- **Related:** [README](../README.md) | [Muse Weight API](muse-weight-api.md) | [Apple Health iOS Shortcut](apple-health-ios-shortcut.md) | [Roadmap](roadmap.md) | [Firestore Data Blueprint](../firebase-blueprint.json) | [Firestore Security Rules](../firestore.rules)

---

## 1. System Overview

Calora is a static React/Vite Progressive Web App (PWA) served under the `/weight/` subpath of `www.tomweissinger.com` via AWS S3 + CloudFront, backed by the shared `shopping-list-c3ab2` Firebase/GCP project (Auth, Firestore, and a dedicated Cloud Functions v2 API for Muse and iOS Shortcuts).

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    PWA["Browser / iOS Home Screen PWA (www.tomweissinger.com/weight/)"]
    Muse["Muse Assistant (voice/chat)"]
    Shortcut["iOS Shortcuts (daily Apple Health sync)"]
  end

  subgraph AWS["AWS Frontend Delivery"]
    GHA["GitHub Actions (deploy-aws.yml)"]
    S3["Private Encrypted S3 Bucket (weight/ prefix)"]
    CF["CloudFront + OAC (weight-pwa-aws-s3-oac) + SPA Rewrite (weight-pwa-aws-spa-rewrite)"]
  end

  subgraph GCP["GCP / Firebase (shopping-list-c3ab2)"]
    Auth["Firebase Auth (Google Sign-In shared across /shopping, /finance, /weight)"]
    Fn["Cloud Function v2: museWeightApi (us-central1, Node.js 22)"]
    SA["Keyless SA: muse-weight-writer"]
    Secret["Secret Manager: MUSE_WEIGHT_API_TOKENS"]
    FS["Shared (default) Firestore (weight_* collections)"]
    Shopping["Sibling Shopping List (shopping_* untouched)"]
  end

  GHA -->|"s3 sync + invalidation"| S3
  S3 --> CF
  CF -->|"HTTPS /weight/*"| PWA

  PWA -->|"Google Sign-In"| Auth
  PWA <-->|"Real-time onSnapshot & writes"| FS

  Muse -->|"Bearer token (read/write)"| Fn
  Shortcut -->|"Bearer token (GET /summary, PUT /weight, POST /exercise)"| Fn
  Fn --> SA
  SA --> Secret
  SA <-->|"Admin SDK (weight_* only)"| FS
  FS -.->|"Same DB, separate collections"| Shopping
```

---

## 2. AWS Hosting & CI/CD

- **Subpath scoping:** [`vite.config.ts`](../vite.config.ts) sets `base: '/weight/'`, and [`public/manifest.json`](../public/manifest.json) + [`public/sw.js`](../public/sw.js) scope icons, `start_url`, and cache handling strictly to `/weight/`.
- **Infrastructure as Code:** [`infra/weight-aws.yaml`](../infra/weight-aws.yaml) defines the `weight-pwa-aws` CloudFormation stack:
  - Private, SSE-AES256 encrypted S3 bucket (`BucketOwnerEnforced`, all public access blocked)
  - CloudFront Origin Access Control (`weight-pwa-aws-s3-oac`) + bucket policy restricted to CloudFront
  - Viewer-request CloudFront Function (`weight-pwa-aws-spa-rewrite`) rewriting `/weight`, `/weight/`, and unknown SPA subpaths under `/weight/` to `/weight/index.html`
  - Least-privilege GitHub Actions deployer identity (IAM user or keyless GitHub OIDC role) scoped strictly to the `weight/` prefix and CloudFront invalidation
- **Automated Deployment ([`.github/workflows/deploy-aws.yml`](../.github/workflows/deploy-aws.yml)):**
  - Triggers on pushes to `main` touching frontend/build/test files (`src/**`, `public/**`, `tests/**`, `index.html`, `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `firebase-applet-config.json`, or the workflow file itself), plus manual `workflow_dispatch`.
  - **Does *not* trigger** on docs-only (`docs/**`, `README.md`) or backend-only (`functions/**`, `firestore.rules`) merges.
  - Runs `npm ci` → `npm run typecheck` → `npm test` → `npm run build` on Node.js 22.
  - Syncs `dist/` to `s3://<YOUR_BUCKET>/<prefix>/` with tiered `Cache-Control` headers:
    - `assets/*` (content-hashed JS/CSS): `public, max-age=31536000, immutable`
    - Static icons & non-shell files: `public, max-age=86400`
    - `index.html`, `sw.js`, `manifest.json`: `no-cache, no-store, must-revalidate` (so updates roll out immediately)
  - Creates a CloudFront invalidation for `/weight` and `/weight/*` when `AWS_CLOUDFRONT_DISTRIBUTION_ID` is configured.
- **Service Worker:** [`public/sw.js`](../public/sw.js) uses network-first caching under `/weight/` (never caching auth or API hosts). Bump `CACHE_NAME` (currently `calora-weight-v5` on `feat/phase-2-food-modeling`) when changing app-shell assets or major auth/UI flows.

---

## 3. Authentication & iOS Home Screen PWA Behavior

- **Shared Firebase Web App:** [`firebase-applet-config.json`](../firebase-applet-config.json) points to the same Firebase Web App used by the Shopping List and Finance PWAs on `shopping-list-c3ab2`. In a regular browser, switching between `/shopping`, `/finance`, and `/weight` on `www.tomweissinger.com` shares the Google Sign-In session.
- **Dedicated Sign-In Gate ([`src/App.tsx`](../src/App.tsx)):**
  - While Firebase initializes, Calora renders `#auth-loading`.
  - When signed out, Calora renders the full-viewport `#auth-gate` (`Sign in with Google`) rather than an empty tracker screen, surfacing any sign-in/popup notices inside the gate via `<AuthBanner />`.
  - When signed in, the header avatar shows a green status dot and opens `#account-menu-popover` (instead of signing out immediately on a single accidental tap).
- **iOS Home Screen Standalone Storage Quirk:** Each iOS Home Screen shortcut added via *Add to Home Screen* runs in its own isolated storage container separate from Safari. Expect to sign in once inside the `/weight/` Home Screen icon even if you are already signed in inside Safari.

---

## 4. Shared Firestore Isolation & Data Invariants

Calora shares the `(default)` Cloud Firestore database in `shopping-list-c3ab2` with the Shopping List PWA.

### Collection Inventory

| Collection | Access | Purpose / Notes |
| --- | --- | --- |
| `weight_profiles/{userId}` | Web client (`ownerId == uid`) + API read/sync | Calorie budget, body stats, pace, and nutrient targets (`currentWeightLbs` + recalculated budget synced on latest-date `PUT /weight/:date`) |
| `weight_food_entries/{entryId}` | Web client (`ownerId == uid`) + API read/write | Daily food logs; composite index `(ownerId ASC, date ASC)` |
| `weight_exercise_entries/{entryId}` | Web client (`ownerId == uid`) + API read/write | Exercise logs; composite index `(ownerId ASC, date ASC)` |
| `weight_entries/{uid}_{YYYY-MM-DD}` | Web client (`ownerId == uid`) + API read/write | Daily body weigh-ins; composite index `(ownerId ASC, date ASC)` |
| `weight_daily_status/{uid}_{YYYY-MM-DD}` | Web client (`ownerId == uid`) + API read/write | Done Logging flag & water intake |
| `weight_custom_foods/{foodId}` | Web client (`ownerId == uid`) + API read/write | Reusable foods & favorites (optional `gramsPerServing`/`mlPerServing` conversion hints) |
| `weight_recipes/{recipeId}` | Web client (`ownerId == uid`) | Multi-ingredient recipes with per-serving nutrition & optional cooked `totalGrams` (single-field `ownerId` query + client-side sort; no composite index needed) |
| `weight_saved_meals/{mealId}` | Web client (`ownerId == uid`) | Reusable meal combos for one-tap logging (single-field `ownerId` query + client-side sort; no composite index needed) |
| `weight_audit_log` | **Server only** (denied in rules) | Atomic diff-only audit trail (`expiresAt` TTL: 365 days) |
| `weight_idempotency` | **Server only** (denied in rules) | `POST` replay protection (`expiresAt` TTL: 24 hours) |
| `weight_rate_limits` | **Server only** (denied in rules) | Per-principal write buckets (`expiresAt` TTL enabled) |
| `shopping_*` | Sibling Shopping List PWA | **Never modified by Calora or `museWeightApi`**; rules preserved verbatim |

Full field definitions live in [`firebase-blueprint.json`](../firebase-blueprint.json), and browser access rules live in [`firestore.rules`](../firestore.rules).

### Core Data Invariants

1. **Nutrition totals vs. per-serving semantics:**
   - `weight_food_entries` stores **total** nutrition for the logged `servingAmount` (e.g., 2 eggs stores `144` kcal, not `72`).
   - `weight_custom_foods` stores nutrition **per `servingSize` of `servingUnit`**.
   - `weight_recipes` stores **per-serving** nutrition computed from `ingredients` divided by `servings` (with optional `totalGrams` for weight-based logging).
   - `weight_saved_meals` stores `total*` sums over `items`, intentionally clamped client-side by `computeSavedMealTotals` to the collection's Firestore rule ceilings (`20000` kcal, `2000` g macros, `1000` g sat fat/fiber, `100000` mg sodium).
2. **Native Firestore `Timestamp`s:** `createdAt` and `updatedAt` (and `weight_audit_log.timestamp`) are stored as native Firestore `Timestamp` objects and serialized to ISO 8601 strings in `museWeightApi` JSON responses.
3. **Strict numeric types:** `calories`, `sodiumMg`, `durationMin`, `caloriesBurned`, `waterOz`, and `waterGoalOz` are integers (`isIntInRange` in `firestore.rules`). Macro/serving/weight fields use deterministic decimal rounding (`0.1` g macros / `0.1` lb weights, `0.01` serving amounts).
4. **Optimistic concurrency (`version`) & provenance (`source`):**
   - Applies to all 7 mutable collections: `weight_food_entries`, `weight_custom_foods`, `weight_exercise_entries`, `weight_entries`, `weight_daily_status`, `weight_recipes`, and `weight_saved_meals`.
   - New web creates stamp `version: 1, source: 'web'`; API creates stamp `version: 1, source: 'muse'`.
   - `source` is immutable after creation.
   - Web edits (`updateFoodEntry`, `updateCustomFood`, `logWeight`, `toggleDoneLogging`, `adjustWater`, `updateRecipe`, `updateSavedMeal` in [`src/context/AppContext.tsx`](../src/context/AppContext.tsx)) run inside `runTransaction` to atomically increment `version` by `1` (setting unversioned legacy docs to `2`, matching the `1` backfilled on read) so Muse `If-Match` updates cannot silently overwrite manual edits. The two Phase 2 collections (`weight_recipes` and `weight_saved_meals`) enforce required `source == 'web'` and `version == 1` on browser create and strict `version == resource.data.get('version', 1) + 1` on update.
5. **Cross-runtime parity:** [`src/utils/calculations.ts`](../src/utils/calculations.ts) (`computeDailySummary`, `calculateRecommendedBudget`) and [`functions/src/summary.js`](../functions/src/summary.js) are tested against shared golden fixtures in [`shared/summary-golden-fixtures.json`](../shared/summary-golden-fixtures.json) and parity tests so the PWA and API always agree.

---

## 5. Deployment & Operations Matrix

| Component | Source Files | Deploy Trigger | Verification / Ops Command |
| --- | --- | --- | --- |
| **Calora PWA (Frontend)** | `src/`, `public/`, `tests/`, `index.html`, `vite.config.ts` | **Automatic** on merge to `main` via `.github/workflows/deploy-aws.yml` | `npm run typecheck && npm test && npm run build` |
| **Muse Weight API** | `functions/` | **Manual** `gcloud functions deploy museWeightApi` (see [runbook](muse-weight-api.md#11-operator-runbook-gcloud-openssl--verification-commands)) | `npm --prefix functions test` |
| **Firestore Security Rules** | `firestore.rules` | **Manual** after independent `firebase-rules-auditor` score `>= 4/5` on `weight_*` (`shopping_*` verbatim) | `npm run lint:rules` |
| **Firestore Indexes & TTLs** | Documented in [muse-weight-api.md](muse-weight-api.md#11-operator-runbook-gcloud-openssl--verification-commands) | **Manual** via `gcloud firestore` | `gcloud firestore indexes composite list` |
| **API Bearer Tokens** | Secret Manager `MUSE_WEIGHT_API_TOKENS` | **Manual** (`secrets versions add` + redeploy pinned version) | Confirm revoked token returns `401` |
| **AWS Stack** | `infra/weight-aws.yaml` | **Manual** local `aws cloudformation deploy` | `aws cloudformation describe-stacks --stack-name weight-pwa-aws` |

### Checking `museWeightApi` Logs

```bash
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="museweightapi"' \
  --project="shopping-list-c3ab2" \
  --billing-project="shopping-list-c3ab2" \
  --limit=20 \
  --format="table(timestamp,severity,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl)" \
  --quiet
```

*(Omit `--billing-project` if running outside injected token auth.)*
