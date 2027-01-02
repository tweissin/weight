# Calora — Weight & Calorie Tracker PWA

A clean, ad-free, LoseIt-inspired personal weight and calorie control Progressive Web App designed to live at `https://www.tomweissinger.com/weight/` alongside `/shopping` and `/finance`.

## Phase 1 Features

- **Daily Log**
  - Date switcher (`<`, calendar picker, `>`, `Today`)
  - Horseshoe calorie budget summary (**Budget / Food / Under-Over / Exercise**)
  - 2-page nutrient progress strip (**Protein, Sat Fat, Sodium** and **Fiber, Carbs, Total Fat**)
  - **Done Logging** toggle & streak tracker
  - **Breakfast, Lunch, Dinner, Snacks** meal cards with per-meal suggested calorie & nutrient targets, serving adjuster, `Copy Yesterday`, and 65+ starter foods + Quick Add + Create Custom Food
  - **Exercise** logging with 20 MET-based presets + manual override
  - **Water** intake tracker (`-8 / +8 / +16 oz`)
- **Dashboard**
  - Weekly M–Su calorie bar chart vs. dashed daily budget line + weekly net balance prior to today
  - Macronutrient donut + M–Su stacked bars + weekly average % pills
  - Weekly streak dot strip & **10-day rolling weight average**
- **Goals & Plan**
  - Interactive SVG weight chart with start/current callout badges, dashed goal line, dashed projection line, and `1W / 1M / 3M / 6M / 1Y / All` timeframes
  - **Record Weight** modal (also accessible from the top-left scale icon)
  - **Journey** milestone progress bar & expandable milestone timeline
  - **Plan** editor (Imperial/Metric units, Mifflin-St Jeor BMR/TDEE/BMI/Budget, weekly pace, custom budget override, exercise bonus toggle, daily nutrient limits/goals, macro presets, water goal)
- **Shared Google Sign-In**: Uses the existing `shopping-list-c3ab2` Firebase Web App config so switching between `/finance`, `/shopping`, and `/weight` in the same browser shares your authenticated session. Renders a dedicated `Sign in with Google` gate when signed out and an account popover menu when signed in.

## Phase 2 Features (Richer Food Modeling)

- **Multi-unit servings:** Log foods in `g`, `oz`, `cup`, `ml`, `tbsp`, `fl oz`, `each`, or native serving labels with automatic unit extraction/conversion and optional `gramsPerServing`/`mlPerServing` on custom foods.
- **Recipes:** Build reusable multi-ingredient recipes (`weight_recipes`) with automatic per-serving nutrition calculation, optional cooked `totalGrams` for weight logging, favorites, editing, and deletion.
- **Saved Meals:** Save reusable meal combos (`weight_saved_meals`) via the builder or one-tap **Save Meal** on logged meal cards, with checklist subset logging.
- **Multi-select quick logging:** Select multiple items in `AddFoodModal` and log them together in a single Firestore batch.

## Planned Next Phases

- **Phase 3:** LoseIt CSV import/export
- **Phase 4:** Barcode/UPC scanner (Open Food Facts) & searchable online food database

## Local Development (on your laptop)

```bash
npm install
npm run dev
```

Open `http://localhost:5173/weight/`. (`localhost` is already authorized for Google Sign-In on `shopping-list-c3ab2`.)

## Production Static Build (AWS S3 / CloudFront `/weight/`)

```bash
npm ci
npm run typecheck
npm run build
```

Vite is configured with `base: '/weight/'`, and `public/manifest.json` + `public/sw.js` are scoped to `/weight/`.

## Automated AWS S3 + CloudFront Deployment (GitHub Actions)

[`.github/workflows/deploy-aws.yml`](.github/workflows/deploy-aws.yml) automatically builds and syncs `dist/` to `s3://<bucket>/<prefix>/` and invalidates CloudFront whenever changes land on `main` (or when triggered manually via **Actions → Deploy Weight PWA to AWS → Run workflow**).

### 1. Configure GitHub Secrets / Variables

In `tweissin/weight` → **Settings → Secrets and variables → Actions**, add:

| Name | Where | Required | Description |
| --- | --- | --- | --- |
| `AWS_ROLE_ARN` | Secret | Choose OIDC *or* Keys | IAM role ARN trusted for GitHub OIDC (`repo:tweissin/weight:ref:refs/heads/main`) — recommended |
| `AWS_ACCESS_KEY_ID` | Secret | If not using `AWS_ROLE_ARN` | IAM access key ID |
| `AWS_SECRET_ACCESS_KEY` | Secret | If not using `AWS_ROLE_ARN` | IAM secret access key |
| `AWS_S3_BUCKET` | Variable or Secret | Yes | S3 bucket backing `www.tomweissinger.com` (e.g. `my-site-bucket`) |
| `AWS_CLOUDFRONT_DISTRIBUTION_ID` | Variable or Secret | Recommended | CloudFront distribution ID to invalidate `/weight` and `/weight/*` |
| `AWS_REGION` | Variable or Secret | Optional | Defaults to `us-east-1` |
| `AWS_S3_PREFIX` | Variable or Secret | Optional | Defaults to `weight` (never deletes outside this prefix) |

### 2. Minimal IAM Policy (scoped only to `/weight/*`)

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::YOUR_BUCKET",
      "Condition": {
        "StringLike": { "s3:prefix": ["weight", "weight/*"] }
      }
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:DeleteObject", "s3:GetObject"],
      "Resource": "arn:aws:s3:::YOUR_BUCKET/weight/*"
    },
    {
      "Effect": "Allow",
      "Action": ["cloudfront:CreateInvalidation"],
      "Resource": "arn:aws:cloudfront::YOUR_ACCOUNT_ID:distribution/YOUR_DISTRIBUTION_ID"
    }
  ]
}
```

### 2b. Provision S3 Bucket, OAC, SPA Rewrite & IAM via CloudFormation (local AWS CLI)

[`infra/weight-aws.yaml`](infra/weight-aws.yaml) **auto-creates a private encrypted S3 bucket** (plus CloudFront OAC, bucket policy, `/weight` SPA rewrite CloudFront Function, and the least-privilege IAM deployer) by default — you only need your existing `CloudFrontDistributionId`:

**Option A — Auto-create bucket + IAM User + Access Key (default):**

```bash
aws cloudformation deploy \
  --stack-name weight-pwa-aws \
  --template-file infra/weight-aws.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    CloudFrontDistributionId=YOUR_DISTRIBUTION_ID

# View outputs (including auto-generated BucketName, OAC ID, and CloudFront Function name):
aws cloudformation describe-stacks \
  --stack-name weight-pwa-aws \
  --query "Stacks[0].Outputs" \
  --output table

# Generate the access key and secret (not stored in CloudFormation state):
aws iam create-access-key --user-name github-weight-deploy
```

*(Pass `BucketName=your-custom-name` to choose a specific bucket name, or `CreateBucket=false BucketName=YOUR_EXISTING_BUCKET` to reuse an existing bucket and only create the IAM deployer.)*

**Option B — Auto-create bucket + Keyless GitHub OIDC Role (`GitHubOIDC`, recommended):**

```bash
# Set CreateGitHubOidcProvider=true only if token.actions.githubusercontent.com
# does not already exist in your AWS account.
aws cloudformation deploy \
  --stack-name weight-pwa-aws \
  --template-file infra/weight-aws.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    CloudFrontDistributionId=YOUR_DISTRIBUTION_ID \
    AuthMode=GitHubOIDC \
    CreateGitHubOidcProvider=false

aws cloudformation describe-stacks \
  --stack-name weight-pwa-aws \
  --query "Stacks[0].Outputs" \
  --output table
```

After running the stack (when `CreateBucket=true`), attach the new resources to your existing CloudFront distribution in two quick clicks:
1. **Origins → Create origin:** Pick the new `BucketRegionalDomainName` bucket, choose **Origin access control settings**, and select the `weight-pwa-aws-s3-oac` OAC.
2. **Behaviors → Create behavior:** Path pattern `/weight*` → select the new S3 origin → under **Function associations → Viewer request**, choose **CloudFront Functions** and select `weight-pwa-aws-spa-rewrite`.

### 3. CloudFront Routing & Auth

- Route `/weight` and `/weight/*` to the S3 origin (same pattern as `/finance/*`), rewriting `/weight` or `/weight/` (and unknown SPA subpaths under `/weight/`) to `/weight/index.html`.
- `tomweissinger.com` and `www.tomweissinger.com` are already authorized for Google Sign-In on `shopping-list-c3ab2`.

## Shared Firestore Rules Warning

> **Important:** This app shares the `(default)` Firestore database on `shopping-list-c3ab2` with the Shopping List PWA.
> All Calora collections are namespaced `weight_*` (`weight_profiles`, `weight_food_entries`, `weight_exercise_entries`, `weight_entries`, `weight_daily_status`, `weight_custom_foods`, `weight_recipes`, `weight_saved_meals`) and restricted strictly to `ownerId == request.auth.uid` within the verified household email allowlist.
> `firestore.rules` in this repo preserves all existing `shopping_*` rules verbatim. **Always review changes carefully before releasing `firestore.rules` so Shopping List is never affected.**

## Context & Design Docs

- [Calora System Architecture & Operations](docs/architecture.md) — End-to-end diagram, AWS S3/CloudFront CI/CD, auth gate, shared Firestore isolation, and deployment/ops matrix
- [Muse Weight & Food Tracker Write API & Scoped Tokens](docs/muse-weight-api.md) — Deployed & live `museWeightApi` Cloud Function v2 design, contract, security specs, and `gcloud` runbook
- [Calora → Apple Health Sync (iOS Shortcuts)](docs/apple-health-ios-shortcut.md) — Step-by-step recipe for the daily 8:00 AM Personal Automation syncing yesterday's calories to Apple Health
- [Calora Roadmap & Design Decisions](docs/roadmap.md) — Shipped milestones, queued next phases, and architectural decisions

## Scripts

- `npm run dev` — Start Vite dev server at `/weight/`
- `npm run build` — Build production static PWA bundle into `dist/`
- `npm run typecheck` — Run `tsc --noEmit`
- `npm test` — Run Phase 2 serving/recipe/saved-meal unit tests via Node native test runner (`7 tests`)
- `npm run preview` — Preview the production `dist/` build locally with Vite
- `npm run lint:rules` — Lint `firestore.rules` with `@firebase/eslint-plugin-security-rules`
- `npm --prefix functions test` — Run the `museWeightApi` unit, contract, and summary-parity test suite (`23 tests`)