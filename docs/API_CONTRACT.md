# Eventra API contract (frontend → backend)

This is the API the Next.js frontend (`apps/web`) calls. Implement endpoints to these paths and shapes. The response types are written as TypeScript types at the top of each page file listed below; treat those as the source of truth for field names.

## Conventions

- **Base path:** `/api/v1`. Workspace data lives under `/api/v1/workspaces/{slug}/…` (written as `…` below).
- **Envelope:** `{ "data": … , "meta"?: { "next_cursor": string|null, "total"?: number } }`.
- **Errors:** `{ "error": { "code", "message", "request_id", "field_errors": { field: message } } }`.
  - Status codes: 401 unauthenticated, 403 role denied, 404 missing or inaccessible, 409 version conflict, 422 validation, 429 rate or budget limit.
- **Pagination:** cursor-based. Query params are `cursor` and `limit`, and lists return `meta.next_cursor`.
- **Mutations:** send the `X-CSRF-Token` header, which echoes the `er_csrf` cookie. Imports also send `Idempotency-Key`.
- **Optimistic locking:** edits to review items, opportunities, tasks and reports send `version`. A stale version returns 409.
- **Long jobs:** return `202 { data: { id?, job_id } }`. `GET …/jobs/{id}` returns `{ id, kind, status: queued|running|succeeded|failed|cancelled, progress 0..1, message, error, attempts, max_attempts, retryable, created_at, started_at, finished_at, result }`.
- **Unknown values stay `null`, never `0`.** Every record carries `synthetic: true` in demo mode.
- **Downloads** stream through the API with `Content-Disposition`. Object keys are never exposed.

## Feature flags: "Coming soon"

The frontend shows **Coming soon** for any feature that isn't live:

- **What decides "live":** `GET /api/v1/features` → `{ "data": { "live": ["dashboard", "events", ...] } }`.
- **Until that endpoint exists:** the frontend uses `DEFAULT_LIVE` in `apps/web/src/lib/features.ts`.
- **How to switch a feature on:** add its key to that list once its endpoints match this contract.

| Feature key | Turns on |
|---|---|
| `dashboard` / `dashboard.full` | basic KPIs / filters, sector, portfolio, recent changes and alerts |
| `events`, `events.full`, `events.detail` | list (q, country) / all filters / detail page |
| `events.compare`, `events.import`, `events.export`, `events.create` | the matching events tools |
| `competitors`, `competitors.full`, `competitors.detail`, `competitors.compare`, `competitors.create` | competitor list, filters, profiles, comparison, create |
| `alerts`, `alerts.full` | unread/all list and mark read / read-dismissed tabs, filters, bulk actions, watchlists, digest |
| `collab` | comments, bookmarks and tasks on detail pages |
| `conflicts`, `copilot`, `research`, `documents`, `ocr`, `map`, `forecasts`, `analytics`, `opportunities`, `reports`, `team`, `sources`, `review`, `jobs` | whole modules |
| `settings`, `settings.admin`, `auth.password` | account tab / admin tabs / change password |

The interim backend responses for `dashboard`, `events`, `organisers` and `alerts` are mapped to the contract shapes by `apps/web/src/lib/adapters.ts`. Those adapters pass contract-shaped responses through unchanged, so the frontend needs no changes once the backend moves to the shapes below.

## Endpoints by module

**Auth and shell:**
- `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`
- `GET /public/config` → `{ demo_mode }`
- `GET /features`
- `GET …/search?q&limit` → `[{ type, id, title, subtitle, href }]`
- `GET …/members`, `GET …/sectors`, `GET …/organisers?fields=lite&limit=500` (lookups)

**M01 Dashboard** (`app/(app)/dashboard/page.tsx`):
- `GET …/dashboard?from&to&sector&country&organiser` → `{ kpis, trend, by_sector, by_country, portfolio, upcoming, recent_changes, recent_alerts }`

**M09 Events** (`events/*.tsx`, `components/events.tsx`):
- `GET …/events?q&sector&country&organiser&status&verification&from&to&cursor&limit` → rows are `EventRow` (one per edition, `id` = event id).
- `POST …/events`
- `GET …/events/export.csv`
- `GET …/events/compare?ids`
- `GET …/events/{id}` (event with `editions[]`), `GET …/events/{id}/evidence`, `GET …/events/{id}/history`
- `POST …/events/{id}/proposals` → creates a review item.
- Imports: `POST …/imports/preview` (multipart `file`, `kind`), `POST …/imports/{id}/validate {mapping}`, `GET …/imports/{id}/errors.csv`, `POST …/imports/{id}/commit` → 202 job.

**M08 Competitors** (`competitors/*.tsx`):
- `GET/POST …/organisers`, `GET/PATCH …/organisers/{id}`
- `POST …/organisers/{id}/archive`
- `GET/POST …/organisers/{id}/claims`
- `POST …/organisers/{id}/announcements`
- `GET …/organisers/{id}/timeline`
- `GET/PUT …/organisers/{id}/swot`
- `GET …/organisers/compare?ids`

**M13 Conflicts:**
- `GET …/conflicts?event_id&sector&country&from&to&severity&status&audience`
- `GET …/conflicts/{id}` (with `evidence`, `alternatives`)
- `POST …/conflicts/{id}/dismiss {note}`, `POST …/conflicts/{id}/reopen`
- `GET/PATCH …/conflicts/settings`

**M14 Sources, review and jobs:**
- Sources:
  - `GET/POST …/sources`, `GET/PATCH …/sources/{id}`
  - `POST …/sources/{id}/run` → 202
  - `GET …/sources/{id}/runs`
  - `POST …/sources/validate-url {url}` → `{ ok, host, reason, robots_allowed }`
- Review:
  - `GET …/review?status&entity_type&source`, `GET …/review/{id}` (with `fields[]` diff, `duplicates`, `evidence`), `GET …/review/summary`
  - `POST …/review/{id}/decision {decision: approve|reject|merge, reason, merge_target_id?, version}`
- Jobs:
  - `GET …/jobs?status&kind`, `GET …/jobs/{id}`
  - `POST …/jobs/{id}/retry`, `POST …/jobs/{id}/cancel`

**M15 Alerts and watchlists:**
- Alerts:
  - `GET …/alerts?state=unread|read|dismissed&severity&type`, `GET …/alerts/summary`, `GET …/alerts/{id}`
  - `PATCH …/alerts/{id} {read?, dismissed?}`
  - `POST …/alerts/bulk {ids, action}`
- Watchlists:
  - `GET/POST …/watchlists`, `PATCH/DELETE …/watchlists/{id}`
  - `GET …/watchlists/preview?filters=<json>`
- Digest and preferences:
  - `GET …/alerts/digest-preview`
  - `GET/PATCH …/alerts/preferences`

**M06 and M07 Documents and OCR:**
- Folders: `GET/POST …/folders`
- Documents:
  - `GET …/documents?folder_id&tag&status&q&ids&cursor`
  - `GET …/documents/search?q`
  - `POST …/documents/upload` (multipart) → `{ id, duplicate_of }`
  - `GET/DELETE …/documents/{id}`, `GET …/documents/{id}/download`
  - `POST …/documents/{id}/versions` (multipart) → 202
  - `POST …/documents/{id}/reindex` → 202
  - `PUT …/documents/{id}/acl {shared, acl[]}`
- Pages:
  - `GET …/documents/{id}/pages/{n}?cite&sheet` → `PageData` (`components/doc-page.tsx`)
  - `GET …/documents/{id}/pages/{n}/image`
- OCR:
  - `GET …/ocr/queue?document_id&status&max_confidence`
  - `POST …/documents/{id}/ocr-corrections {page_number, corrections[], mark_reviewed}` → 202

**M02, M04 and M05 Copilot** (`copilot/page.tsx`):
- `GET …/copilot/status` → `{ available, provider, model, reason }`
- `GET/POST …/conversations`, `GET/DELETE …/conversations/{id}`
- `POST …/conversations/{id}/messages` returns an SSE stream. Its events are:
  - `token`, `citation`, `table`, `chart`
  - `plan` (data mode: the validated query plan)
  - `followups`
  - `preview` (no provider: retrieval results only)
  - `abstain`, `done {message_id, model}`, `error`
- `POST …/conversations/{id}/cancel`
- `GET …/conversations/{id}/export?format=md`

**M03 Research:**
- `GET/POST …/research`, `GET …/research/{id}`
- `PATCH …/research/{id}/plan {steps}`
- `POST …/research/{id}/start`, `POST …/research/{id}/cancel`
- `GET …/research/{id}/claims`
- `GET …/research/{id}/export?format=pdf|docx|md`

**M10 Map:**
- `GET …/map/features?year&sector&organiser&country&layers` → GeoJSON points (only verified coordinates).
- `GET …/map/aggregates` → `{ years, countries[{country, lat, lng, events, opportunity_score, forecast}], conflicts[], ungeocoded }`
- `GET …/map/countries/{cc}`

**M12 Forecasts:**
- `GET …/forecasts/series`, `GET …/forecasts/series/{id}/observations`
- `GET/POST …/forecasts`. The POST body is `{series_id, horizon, models, scenario}`; it returns 202, or 422 if history is insufficient.
- `GET …/forecasts/{id}`, `GET …/forecasts/{id}/points`

**M16 Analytics:**
- `GET …/analytics/metrics`
- `POST …/analytics/query {metric, dimensions, filters, date_range, limit≤500}` → `{ columns, rows, series_keys, warnings, truncated }`

**M11 Opportunities:**
- `GET …/opportunities/screen?sector&country`
- `GET/POST …/opportunities`, `GET/PATCH …/opportunities/{id}`
- `POST …/opportunities/{id}/submit`
- `POST …/opportunities/{id}/decision {decision, reason, version}` (manager or admin only)

**M17 Reports:**
- `GET/POST …/reports`, `GET/PATCH …/reports/{id}?version`
- `POST …/reports/{id}/generate`, `POST …/reports/{id}/publish`
- `GET/POST …/reports/{id}/exports {format: pdf|docx|xlsx|csv}`
- `GET …/reports/{id}/exports/{eid}/download`

**M18 Team and collaboration:**
- `GET …/activity`, `GET …/decisions`
- Tasks: `GET/POST …/tasks`, `PATCH …/tasks/{id} {status, version}`
- Bookmarks: `GET/POST …/bookmarks`, `DELETE …/bookmarks/{id}`
- Comments: `GET/POST …/comments`, `DELETE …/comments/{id}`
- Saved views: `GET/POST …/saved-views?module`, `DELETE …/saved-views/{id}`

**M19 Settings and administration:**
- Workspace: `GET/PATCH …/settings`
- Members: `GET/POST …/members`, `PATCH/DELETE …/members/{user_id}`
- Sectors: `POST …/sectors`, `PATCH/DELETE …/sectors/{id}`
- AI: `GET/PATCH …/settings/ai`, `POST …/settings/ai/test`
- Usage and audit: `GET …/usage?group&period`, `GET …/audit?action&actor&resource_type&cursor`
- Backups:
  - `GET/POST …/admin/backups`
  - `POST …/admin/backups/{id}/restore`
  - `POST …/admin/workspace/delete {confirm_slug}`
