# cuota-core

A runtime-neutral core for a shared-expense app built for two people.

Each shared expense is split in proportion to the two people's incomes as they
stood when the expense was recorded. A later raise or pay cut changes how the
next expense is split; it never re-splits history.

This package is the reusable half of a private deployment of the same app. The
host supplies a database driver, a config, and a static asset handler, so the
same build runs in a container against SQLite or PostgreSQL, or on a
serverless runtime, without forking it.

![The Cuota dashboard showing a running balance, the current income-proportional split, and recent expenses, on synthetic data](site/assets/images/dashboard.png)

See the project page at <https://acevedomiguel.github.io/cuota-core/> for
screenshots and an overview.

## Usage

```ts
import { createCuotaApp } from "cuota-core";

const app = createCuotaApp({
	database, // SqlDatabase: prepare/bind/first/all/run, exec, now
	config: {
		allowedEmails: ["one@example.com", "two@example.com"],
		passkeys: { rpId: "localhost", origin: "http://localhost", rpName: "Cuota" },
		version: "1.0.0",
	},
	assets, // AssetHandler: serves /static/*
	receipts, // ReceiptStore: optional, keeps receipt photos
});
```

The result is a Hono app: `app.request(request)` in a test, `app.fetch` on a
serverless runtime, or `serve(app.fetch)` behind a Node server.

## Quickstart

Run the app locally with SQLite — no database service needed. Node.js 24 or
newer (see `.nvmrc`).

```sh
npm ci
npm run build:server
DATABASE_URL=file:./data/cuota.db ALLOWED_EMAILS=you@example.com npm start
# http://localhost:3000, health at /healthz
```

Migrations are applied at startup, before the server listens, and rerunning is
a no-op. A fresh instance has no accounts, so the first page is `/setup` until
you create the first one — see [First run](#first-run). To run it in Docker or
on a host of your own, see [Deploy to a host](#deploy-to-a-host).

### Smoke test

`npm run smoke` drives a running instance over HTTP: signup, login, salary,
expense, dashboard, analytics, settings, logout.

```sh
BASE_URL=http://127.0.0.1:3000 SMOKE_EMAIL=you@example.com npm run smoke
```

### Password recovery

With no email sending, the owner resets a password from the host:

```sh
npm run reset-password -- you@example.com
```

It reads the password from stdin, never from an argument, so it cannot land in
shell history or a process list. Pipe it in non-interactively:

```sh
printf 'a-long-new-password' | npm run reset-password -- you@example.com
```

## Deploy to a host

The image runs as the unprivileged `node` user and defaults to SQLite at
`file:./data/cuota.db`, so it works with no database service at all. Every
variable is documented in `.env.example`. Set `SETUP_TOKEN` in `.env` before
exposing an instance to the internet.

Docker with its own PostgreSQL (the `bundled` profile):

```sh
cp .env.example .env         # set ALLOWED_EMAILS at minimum
docker compose --profile bundled up --build
```

Docker against a database you already run (the `external` profile): put
`postgres://…` in `DATABASE_URL` in `.env`, then

```sh
docker compose --profile external up --build
```

Without Compose:

```sh
docker build -t cuota-core .
docker run -d --name cuota-core -p 3000:3000 -v cuota-app-data:/app/data cuota-core
```

The Compose volume `cuota-app-data` is mounted at `/app/data` and holds the
database file and receipt photos; back it up by snapshotting the volume.
`GET /healthz` is the health endpoint, and it is what the image's `HEALTHCHECK`
polls. TLS and a reverse proxy are up to the operator: terminate HTTPS in front
of the container.

## First run

A fresh deployment has no accounts, so every page redirects to `/setup` until
the first one exists. Fill in a name, email, and a password of at least 12
characters. That account is created without an invitation and `/setup` then
closes for good; everyone after it signs up through the invitation flow
(`ALLOWED_EMAILS`).

Anyone who can reach an **empty** deployment can create the first account: that
is the feature, and it is also the risk. Set `SETUP_TOKEN` on anything that is
exposed to the internet, including any staging instance, so the page also
requires a token. Leave it unset only for a container on a private network.

## Status

The application is extracted behind ports, PostgreSQL persistence is in place,
the Node server and Docker image run both database modes, and a fresh instance
can be set up entirely in the browser. The adapters and server helpers are
exported, so a consumer can run the app without the repo.

## Requirements

Node.js 24 or newer (see `.nvmrc`).

## Development

```sh
npm ci
npm run ci      # typecheck, package build, server build, test
npm test
npm run build
```

`npm run build` compiles the EJS views to plain functions and then the
TypeScript package to `dist/`. The compiled views are committed because a
serverless runtime forbids `new Function`. `npm run build:server` compiles the
container entry and adapters to `build/`.

## Layout

```text
src/         runtime-neutral core: domain logic, routes, views, the factory
adapters/    host drivers: SQLite, PostgreSQL, static files, migrations
server/      container entry, environment loading, password recovery
migrations/  SQLite schema; migrations/postgres/ mirrors it
test/        unit and integration tests, plain Node, no network
```

## Releases

Tags are cut as `v1.2.0`, `v1.2.1`, and so on, so any state can be named.

## Databases

Two adapters ship here and are importable from the published package:

- `cuota-core/adapters/sqlite` — Node.s built-in `node:sqlite`, in memory or a file.
- `cuota-core/adapters/postgres` — `node-postgres`, pooled, with optional schema isolation.
- `cuota-core/adapters/assets` and `cuota-core/adapters/migration-files` — the
  static file handler and migration loader the server uses.
- `cuota-core/server/env` and `cuota-core/server/database` — the environment
  loader and `DATABASE_URL` switch, so a host can assemble its own entry.

Migrations are plain SQL: `migrations/` for SQLite, `migrations/postgres/` for
PostgreSQL. `applyMigrations(db, migrations)` from the package records each
version in `schema_migrations` and is safe to rerun; `adapters/migration-files.ts`
reads a directory into the list it expects.

The test suite runs against either database. PostgreSQL tests are skipped when
`TEST_DATABASE_URL` is unset, so the default run needs nothing installed:

```sh
docker run -d --name cuota-pg \
  -e POSTGRES_USER=cuota -e POSTGRES_PASSWORD=cuota -e POSTGRES_DB=cuota_test \
  -p 55432:5432 postgres:17-alpine

TEST_DATABASE_URL=postgres://cuota:cuota@localhost:55432/cuota_test npm test
```

## Ports

- `SqlDatabase` — `prepare()` with `bind/first/all/run`, `exec()` for
  migrations, `now()` for the database clock, and an optional
  `withTransaction()` that the migration runner uses when the engine supports
  it. Inserts that need the new id end in `RETURNING id`.
- `AssetHandler` — `fetch(request)` serving `/static/*`.
- `ReceiptStore` — `put`/`get`/`delete` by opaque key, for receipt photos. It is
  optional on `createCuotaApp`: a host with no bucket or directory can omit it.
  Nothing writes one any more — the add form takes no photo and scanning reads
  without storing — so this is only read for rows recorded before that changed.
  `receiptRetentionDays` on `createCuotaApp` sets how long a photo stays linked:
  past that window the home list stops offering it and the row is swept on the
  next view, while the store's own rule (a bucket lifecycle, say) expires the
  bytes.
- `AppConfig` — allowlist, passkey relying party, optional invoice reading,
  version, and the optional about-page contact block.

`createCuotaApp` also takes a `hostRoutes` hook, mounted **before** the auth gate
for host endpoints such as `/healthz` — everything mounted there is public by
design.

## Design rules

- `src/` imports no Node built-ins, no host-specific types, and no deployment
  tooling. Web Standards globals (`fetch`, `crypto`, `btoa`) are the only
  platform surface; the DOM lib is enabled for those globals only.
- Money is integer minor units. Timestamps are millisecond ISO text, ordered
  lexicographically, so string comparison is chronological comparison.
- A split is frozen when the expense is recorded. History is never recomputed
  from a later income change.
- Tests must not require the network or real personal data, and must pass on
  both database engines.

## License

MIT. See [LICENSE](LICENSE).