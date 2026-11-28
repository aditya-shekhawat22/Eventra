# Eventra

Exhibition intelligence workspace built with Next.js, FastAPI, PostgreSQL/PostGIS/pgvector, and S3-compatible storage.

The current milestone includes demo sign-in, workspace switching, a portfolio dashboard, searchable and paginated exhibition listings, event details with evidence, competitor portfolios, personal alerts, and account settings. Other modules are marked **Planned** in the navigation.

## Run locally

Requires Docker Compose and Node.js 22 or later. Copy `.env.example` to `.env` if a local environment file does not already exist. The supplied settings target the Compose services; use the existing local file when present.

```sh
docker compose up -d --build db objectstore api
docker compose exec api python -m app.seed
docker compose up -d --build web worker
```

Open http://localhost:3300. The API listens on http://localhost:8300, with API docs at http://localhost:8300/api/docs.

Demo account: `admin@northwind.demo` / `Demo!2026`. Analyst, manager, and viewer accounts use the same password with the corresponding role in the email address. Every demo event, organiser, and figure is fictional. Seeding is explicit, refuses production environments, and leaves an existing Northwind workspace unchanged.

The **Empty Sandbox** workspace demonstrates an empty portfolio and workspace separation. Use the workspace selector to switch back to **Northwind Exhibitions**. Demo dates are relative to the first seed date.

For frontend development with the API running:

```sh
cd apps/web
npm ci
npm run dev
```

## Checks

```sh
cd apps/web
npm run typecheck
npm run build
```

Run the database-independent API access tests in the shared Python image:

```sh
docker compose run --rm --no-deps api python -m pytest tests -q -p no:cacheprovider
```

The initial Alembic migration uses a frozen schema snapshot so later model changes cannot alter the first migration. Add subsequent revisions for schema changes. The worker currently handles only `recompute_conflicts`; other job types remain queued until their handlers are implemented.

## Next milestones

- Add ingestion, source configuration, and review workflows.
- Expose conflicts and opportunities in the UI.
- Implement document processing, research, forecasts, and reports.
- Add database integration and browser tests across these workflows.

Local access tests do not replace database integration checks. Live-provider and production deployment setup are outside this demo milestone.
