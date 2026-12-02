# Site asset sources

Source files for the project site imagery. Nothing here is served directly.

- `social-preview.html` — the 1200x630 social preview card, rendered by
  `scripts/capture-social-preview.mjs` to
  `site/assets/images/social-preview.png`.

The app screenshots (`site/assets/images/dashboard.png`, `analytics.png`,
`mobile.png`) are captured from a throwaway instance by
`scripts/capture-app-screenshots.mjs`; see `site/README.md`.

All imagery must use synthetic data only. Never capture or commit real
accounts, receipts, tokens, or identifiers.
