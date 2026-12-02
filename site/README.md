# Cuota project website

Static site published to GitHub Pages at
<https://acevedomiguel.github.io/cuota-core/> by
`.github/workflows/pages.yml`. Plain HTML/CSS with optional vanilla
JavaScript — no build step, framework, or third-party resources. It shares its
structure and tooling with the sibling project sites.

## Local preview

```sh
node tests/site/serve.mjs 8321
```

Open <http://localhost:8321/cuota-core/>. The helper server mounts the site at
the production base path `/cuota-core/` and serves `404.html` for missing
paths, like GitHub Pages. Run `node tests/site/check-links.mjs` to validate
links before merging, and `npm run test:site` for the browser checks.

## Screenshots

The images under `site/assets/images/` are captured from the app running on
synthetic data — never real accounts.

```sh
npm run build:server
node scripts/capture-app-screenshots.mjs   # writes the PNGs
node scripts/build-site-images.mjs         # writes the AVIF/WebP pair
node scripts/capture-social-preview.mjs    # writes social-preview.png
```

`capture-app-screenshots.mjs` starts a throwaway instance with a temporary
SQLite file, seeds two synthetic people, and captures the dashboard, analytics
and mobile views with Playwright.

## Conventions

- Keep everything self-hosted: no external fonts, scripts, images, or embeds.
- Keep scripts and styles in external files so the Content Security Policy in
  each page's `<head>` needs no `'unsafe-inline'`.
- All imagery must use synthetic data. Never commit real account responses,
  tokens, or identifiers.
- `404.html` uses absolute `/cuota-core/`-prefixed asset links because GitHub
  Pages serves it for missing paths at any depth; the homepage uses relative
  links.
