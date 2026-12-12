# PulseGuard

Multi-tenant API Fault Triage, Assignment & Regression Monitor.

## Overview

PulseGuard is a MERN application for capturing API faults per project, deduplicating recurring errors by signature, managing project-scoped developer teams, enforcing mandatory test proof on resolution, and detecting regressions when resolved faults reappear—with real-time updates powered by Redis Pub/Sub and Server-Sent Events (SSE).

## Problem & Workflow

1. **Manual Authentication (`/api/auth/login`):** Six accounts are seeded automatically on server startup (password `demo123` for all):
   - Team Leads: `lead1@pulseguard.dev` (`Lead One`), `lead2@pulseguard.dev` (`Lead Two`)
   - Developers: `dev1@pulseguard.dev` (`Shashank`), `dev2@pulseguard.dev` (`Aarav`), `dev3@pulseguard.dev` (`Priya`), `dev4@pulseguard.dev` (`Rohan`)
2. **Multi-Tenant Projects & Team Membership (`/api/projects`):**
   - A **Team Lead** creates one or more Projects (`name`, `serviceUrl`), generating a unique `projectKey` (`pg_...`).
   - The Lead adds Developers to a project by **email** (`POST /api/projects/:id/members`). Developers can only view projects they have been added to.
   - The Lead toggles **Live Monitor** (`isMonitoring: true/false`). While active, PulseGuard durably ingests and deduplicates incoming faults in MongoDB even if the Lead closes the browser.
3. **Error Ingestion & Deduplication (`POST /api/errors`):** Incoming faults authenticated by `x-pulseguard-key` are matched by `projectId + endpoint + statusCode + errorSignature` (first line of `stackTrace` or `message`).
   - New errors are created as `open` with `occurrenceCount: 1`.
   - Matching `open` or `investigating` errors increment `occurrenceCount` atomically and update `lastSeenAt`.
   - Matching `resolved` errors reopen as `open` with `isRegression: true`.
4. **Role-Based Triage & Mandatory Test Proof:**
   - Only the project-owner Lead can assign an `open` incident to a developer who belongs to that project (`PATCH /api/errors/:id/assign`), showing each developer's active (`investigating`) count.
   - Only an assigned (`investigating`) incident can be resolved (`PATCH /api/errors/:id/resolve`), and only by the assigned developer or project Lead, requiring both `testCaseRef` and `resolutionNote` (HTTP `400` otherwise).
5. **Real-Time Redis Pub/Sub + SSE (`GET /api/errors/stream`):** Every incident mutation publishes to a per-project Redis Pub/Sub channel (`pulseguard:events:<projectId>`), pushing updates to connected browsers over SSE without polling (with an in-process `EventEmitter` fallback if Redis is unavailable).

## Tech Stack

- **Database:** MongoDB 7 (via Docker)
- **Pub/Sub:** Redis 7 Alpine (via Docker)
- **Backend:** Node.js, Express, Mongoose, JWT, bcryptjs, `redis`
- **Frontend:** React, Vite, Tailwind CSS, Lucide Icons, Axios, TanStack React Query (`@tanstack/react-query`)

## Prerequisites & Docker Setup

- Node.js 18+ and npm
- Docker Desktop (or Docker Engine + Compose)

Start MongoDB and Redis:

```bash
docker compose up -d
```

## Running Backend & Frontend

### Backend (`server/`)

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Run backend workflow tests (requires MongoDB and Redis running via Docker):

```bash
cd server
npm test
```

The backend listens on `http://localhost:5000` by default.

### Seeded Demo Accounts

All seeded accounts share the password `demo123`:

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| Team Lead | Lead One | `lead1@pulseguard.dev` | `demo123` |
| Team Lead | Lead Two | `lead2@pulseguard.dev` | `demo123` |
| Developer | Shashank | `dev1@pulseguard.dev` | `demo123` |
| Developer | Aarav | `dev2@pulseguard.dev` | `demo123` |
| Developer | Priya | `dev3@pulseguard.dev` | `demo123` |
| Developer | Rohan | `dev4@pulseguard.dev` | `demo123` |

### Frontend (`client/`)

```bash
cd client
cp .env.example .env
npm install
npm run dev
```

The frontend runs on `http://localhost:5173`.

### Frontend Architecture Notes

- **Client-Side Caching (TanStack React Query):** Configured in `client/src/main.jsx` with `staleTime: 15_000` and `refetchOnWindowFocus: false` to prevent unwanted refetching across tab switches and filter toggles, while invalidating `["stats", projectId]`, `["errors", projectId]`, and `["developers", projectId]` automatically on mutations and incoming Redis Pub/Sub SSE events.
- **Vercel-Inspired Minimal UI:** Uses a clean `#FAFAFA` / `#FFFFFF` / `1px solid #EAEAEA` layout with monospace endpoint/stack formatting, skeleton KPI cards, and skeleton table rows.

## API Reference

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/login` | Public | Sign in and receive JWT (`{ email, password }`) |
| `GET` | `/api/auth/developers` | JWT | List developers added to `projectId` with `investigating` `activeCount` |
| `GET` | `/api/projects` | JWT | List projects owned by Lead or joined by Developer |
| `POST` | `/api/projects` | JWT (`lead`) | Create project (`name`, `serviceUrl`) and generate `projectKey` |
| `POST` | `/api/projects/:id/members` | JWT (`lead`) | Add developer to project by `email` |
| `DELETE` | `/api/projects/:id/members/:userId` | JWT (`lead`) | Remove a developer from a project |
| `PATCH` | `/api/projects/:id/toggle` | JWT (`lead`) | Toggle `isMonitoring` (`Live Monitor` / `Pause Monitor`) |
| `POST` | `/api/errors` | `x-pulseguard-key` | Ingest error when `isMonitoring` is `true` (`202` ignored when paused) |
| `GET` | `/api/errors` | JWT | Paginated list for `projectId` (`status`, `category`, `search`, `page`, `limit`) |
| `GET` | `/api/errors/stats` | JWT | Project KPI counts queried from MongoDB (`projectId`) |
| `GET` | `/api/errors/stream` | JWT (query `token`) | Real-time SSE stream for `projectId` backed by Redis Pub/Sub |
| `PATCH` | `/api/errors/:id/assign` | JWT (`lead`) | Assign open incident to a project member (`assignedTo`) |
| `PATCH` | `/api/errors/:id/unassign` | JWT (`lead`) | Unassign investigating incident and return it to `open` |
| `PATCH` | `/api/errors/:id/resolve` | JWT | Resolve assigned incident (`testCaseRef`, `resolutionNote`) |
| `DELETE` | `/api/errors/:id` | JWT (`lead`) | Delete a resolved incident and publish a `deleted` event |

### Connecting Your Customer API (Drop-in Express Middleware)

Add this middleware to your separate customer backend (e.g. `http://localhost:4000`) using the `projectKey` copied from your PulseGuard project bar:

```js
// Add to your customer Express app (e.g. localhost:4000)
app.use((req, res, next) => {
  res.on("finish", () => {
    if (res.statusCode >= 400) {
      fetch("http://localhost:5000/api/errors", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-pulseguard-key": "YOUR_PROJECT_KEY",
        },
        body: JSON.stringify({
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: res.statusCode,
          message: `HTTP ${res.statusCode} on ${req.method} ${req.originalUrl}`,
        }),
      }).catch(() => {});
    }
  });
  next();
});
```

Now call `http://localhost:4000/any-route` directly in Postman: while **Live Monitor** is enabled on your project, any `4xx`/`5xx` appears in the PulseGuard dashboard in real time via Redis Pub/Sub + SSE.

## Known Limitations

- **Errors Ignored When Monitoring Is Paused:** Faults arriving at `POST /api/errors` while a project's `isMonitoring` flag is `false` are intentionally ignored (`202 Accepted`) rather than buffered.
- **Lightweight Request Validation vs. DTOs:** Request bodies are validated with a minimal `requireBodyFields` middleware and Mongoose schema constraints rather than formal DTO classes or Zod/Joi schemas to keep the codebase flat and dependency-light.
- **Fixed Demo Credentials:** Seeded accounts (`lead1`, `lead2`, `dev1`–`dev4`) share a fixed demo password (`demo123`) with no self-service signup flow.

## Test Coverage

The backend workflow suite in `server/tests/workflows.test.js` uses the running Express/MongoDB/Redis stack and covers:

- **Happy workflow:** Lead onboarding, project creation, member addition, Live Monitor activation, incident ingestion, assignment, and developer resolution.
- **Non-happy workflow:** Other tenants cannot access the project, unassigned incidents cannot be resolved, members outside the project cannot receive assignments, and Developers cannot perform Lead assignment actions.
- **Task 1:** Open incidents cannot be deleted, cross-owner and Developer deletion are denied, the owner can delete a resolved incident, and repeated deletion returns `404`.
- **Task 2:** The pure CSV builder emits the exact requested columns and escapes quotes and text.
- **Task 3:** Developers and other project owners cannot remove a member; the owning Lead can remove a Developer and the returned project excludes that member.

The suite is integration-oriented. It does not replace browser/E2E tests for the CSV download UI or React component interactions.

## Bugs Found & Fixed During Testing

- **Concurrent Burst Race (`E11000` & Lost Increments):** Firing 5 simultaneous `POST /api/errors` requests for a new signature caused 4 requests to fail with HTTP `500` (`E11000` duplicate key on the unique compound index). Fixed in `server/src/controllers/errorController.js` (`upsertErrorIncident`) by catching `E11000` and performing an atomic `findByIdAndUpdate` with `$inc: { occurrenceCount: 1 }`.
- **Resolve Modal State Leakage & First-Click Failure:** `ResolveModal` stayed mounted in `client/src/App.jsx` with `useState("")`, leaking inputs across incidents and throwing unhandled rejections via `mutateAsync`. Fixed by conditionally mounting `<ResolveModal key={resolveTarget._id} ... />` and switching to `resolveMutation.mutate`.
- **Unassigned Incident Resolution:** Developers could previously resolve an `open` unassigned incident. Fixed in `server/src/controllers/errorController.js` (`resolveError`) and `client/src/components/IncidentTable.jsx` by requiring `status === "investigating"` and matching `assignedTo` (or project `lead` role).
- **Offline Target (`ECONNREFUSED`) Not Logged:** When a monitored `serviceUrl` (e.g. `http://localhost:4000`) is offline, its Express webhook middleware cannot execute to `POST /api/errors`. Fixed by adding `checkProjectHealth` and `startProjectMonitor` in `server/src/controllers/projectController.js` (started in `server/src/index.js`), which probes active `isMonitoring: true` projects immediately on toggle and every 10s, publishing `503 ECONNREFUSED` / `4xx` / `5xx` faults via Redis Pub/Sub + SSE.

## Screenshots

### 1. Code0 Repository Graph Visualization
![Code0 Repository Graph](docs/screenshots/01-code0-graph.jpg)

### 2. Login (Team Lead / Developer)
![Login Page](docs/screenshots/02-login.png)

### 3. Team Lead Dashboard
![Lead Dashboard](docs/screenshots/03-lead-dashboard.jpg)

### 4. Lead Assigning Incident to Project Developer
![Lead Assigning Issue](docs/screenshots/04-lead-assign.jpg)

### 5. Developer Dashboard (Assigned Incident)
![Developer Dashboard](docs/screenshots/05-dev-dashboard.jpg)

### 6. Developer Resolving Incident with Test Proof
![Developer Resolving Issue](docs/screenshots/06-dev-resolve.jpg)

## Code0 VS Code Extension Tasks


### Task 1: Delete Resolved Incidents
- **Goal:** Allow a Team Lead to delete resolved incidents from a project (`DELETE /api/errors/:id`) and add a Trash button on resolved rows in `IncidentTable.jsx`.
- **Prompt / Action:** *"Add a Lead-only `DELETE /api/errors/:id` endpoint in `errorController.js` and `errorRoutes.js` that verifies project ownership and deletes a resolved incident, and add a Delete button on resolved rows in `IncidentTable.jsx`."*
- **Files Touched:**
- **Files Touched:** `server/src/controllers/errorController.js`, `server/src/routes/errorRoutes.js`, `client/src/App.jsx`, `client/src/components/IncidentTable.jsx`, `README.md`
- **Outcome / Verification:** Added Lead ownership/status validation and deleted resolved incidents through the API; resolved rows now expose a Delete action that invalidates project stats and incident queries. Covered by the Task 1 workflow test in `server/tests/workflows.test.js`.

### Task 2: Export Project Incidents as CSV
- **Goal:** Add an **Export CSV** button in `IncidentTable.jsx` to download the currently filtered incidents (`endpoint`, `method`, `statusCode`, `occurrenceCount`, `status`, `assignee`, `testCaseRef`, `lastSeenAt`).
- **Prompt / Action:** *"Add an Export CSV button to the filter toolbar in `client/src/components/IncidentTable.jsx` that downloads the visible `items` as a `.csv` file."*
- **Files Touched:**
- **Files Touched:** `client/src/components/IncidentTable.jsx`, `README.md`
- **Outcome / Verification:** Added the filter-toolbar Export CSV action. It downloads the currently visible `items` with the requested incident fields as `pulseguard-incidents.csv`. The CSV builder is covered in `server/tests/workflows.test.js`.

### Task 3: Remove Developer from Project
- **Goal:** Allow a Team Lead to remove a developer from a project (`DELETE /api/projects/:id/members/:userId`) and display removable member chips in `ProjectBar.jsx`.
- **Prompt / Action:** *"Add `DELETE /api/projects/:id/members/:userId` in `projectController.js` and `projectRoutes.js`, and render member pills with a remove button in `ProjectBar.jsx` for the Lead."*
- **Files Touched:**
- **Files Touched:** `server/src/controllers/projectController.js`, `server/src/routes/projectRoutes.js`, `client/src/App.jsx`, `client/src/components/ProjectBar.jsx`, `README.md`
- **Outcome / Verification:** Added the Lead-only remove-member endpoint and compact removable developer pills; successful removal refreshes project and developer queries. Covered by the Task 3 workflow test in `server/tests/workflows.test.js`.
