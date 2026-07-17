# Slasher Pro Pricing Lab

An interactive, dependency-light marketplace simulator built from the implementation brief in this repository. It implements the conservative category-level pricing model, parent fallback, confidence caps, smoothing, urgency, synthetic scenario playback, and static-versus-dynamic experiments.

## Run

```bash
npm start
```

Open `http://localhost:4173`.

## Test

```bash
npm test
```

The tests cover threshold behavior, sparse categories, confidence and total caps, smoothing, input validation, demand/supply filtering, and deterministic simulation seeds.

## Publish free with GitHub Pages

This repository includes a GitHub Actions workflow that publishes the static site whenever the `main` branch is updated.

1. Create a new empty repository on [GitHub](https://github.com/new). Do not add a README, license, or `.gitignore` there.
2. From this project folder, run:

   ```bash
   git init
   git add .
   git commit -m "Initial website"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
   git push -u origin main
   ```

3. In the GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
4. Open the **Actions** tab and wait for “Deploy website to GitHub Pages” to finish.

The site URL will be `https://YOUR_USERNAME.github.io/YOUR_REPOSITORY/`. Later changes are deployed automatically after `git push`.

## Model

The pure pricing engine is in `src/pricing.js`. The dashboard and simulator both call the same `recommend()` interface:

1. `demand_supply_ratio = active_jobs / max(available_freelancers, 1)`
2. `application_factor = clamp(target_apps / max(actual_apps, 1), 0.75, 1.50)`
3. `raw_pressure = demand_supply_ratio × application_factor`
4. Local pressure is blended with parent pressure according to count-based confidence.
5. Pressure maps to a 1.00–1.10 market multiplier, then confidence caps and smoothing apply.
6. Urgency applies separately and the full recommendation is capped at 1.15× base rate.

All performance outcomes in the experiment view are synthetic sensitivity-test results, not business forecasts.

## Pages

- Marketplace Dashboard — live market controls, scenario presets, playback, charts, and reason codes
- Post a Test Job — optional client-facing rate recommendation and explanation
- Market Explorer — category hierarchy, parent fallback, and confidence math
- Experiment Comparison — reproducible static-vs-dynamic runs with CSV/JSON export
- Configuration — editable targets, smoothing, guardrails, and audit log

No payments, chat, authentication, or individual willingness-to-pay signals are included.
