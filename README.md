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
- **Shared Google Sign-In**: Uses the existing `shopping-list-c3ab2` Firebase Web App config so switching between `/finance`, `/shopping`, and `/weight` in the same browser shares your authenticated session.

## Planned Next Phases

- **Phase 2:** Multi-unit servings (weight/volume/count), Recipes, and Saved Meals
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
npm run typecheck
npm run build
```

Upload the contents of `dist/` to your `/weight/` S3/CloudFront path. Vite is configured with `base: '/weight/'`, and `public/manifest.json` + `public/sw.js` are scoped to `/weight/`.

## Shared Firestore Rules Warning

> **Important:** This app shares the `(default)` Firestore database on `shopping-list-c3ab2` with the Shopping List PWA.
> All Calora collections are namespaced `weight_*` (`weight_profiles`, `weight_food_entries`, `weight_exercise_entries`, `weight_entries`, `weight_daily_status`, `weight_custom_foods`) and restricted strictly to `ownerId == request.auth.uid` within the verified household email allowlist.
> `firestore.rules` in this repo preserves all existing `shopping_*` rules verbatim. **Always review changes carefully before releasing `firestore.rules` so Shopping List is never affected.**

## Scripts

- `npm run dev` — Start Vite dev server at `/weight/`
- `npm run build` — Build production static PWA bundle into `dist/`
- `npm run typecheck` — Run `tsc --noEmit`
- `npm run start` — Serve `dist/` at `/weight/` using Express (`server.js`, used for Cloud Run preview)
- `npm run lint:rules` — Lint `firestore.rules` with `@firebase/eslint-plugin-security-rules`