# PulseGuard

API Fault Triage, Assignment & Regression Monitor.

> Note: This README is an initial skeleton and will be expanded commit by commit as each phase is completed.

## Overview

PulseGuard is a minimal MERN application for capturing API faults, deduplicating recurring errors, assigning incidents to developers, enforcing test proof on resolution, and detecting regressions when resolved faults reappear.

## Problem & Workflow

1. **Authentication (`/api/auth/login`):** Three demo accounts are seeded automatically on server startup:
   - Team Lead: `lead@pulseguard.dev` / `demo123` (`role: "lead"`)
   - Developer 1: `dev@pulseguard.dev` / `demo123` (`role: "dev"`, `name: "Shashank"`)
   - Developer 2: `dev2@pulseguard.dev` / `demo123` (`role: "dev"`, `name: "Aarav"`)
2. **Error Ingestion & Deduplication (`POST /api/errors`):** Incoming faults are matched by `endpoint + statusCode + errorSignature` (first line of `stackTrace` or `message`).
   - New errors are created as `open` with `occurrenceCount: 1`.
   - Matching `open` or `investigating` errors increment `occurrenceCount` and update `lastSeenAt`.
   - Matching `resolved` errors reopen as `open` with `isRegression: true`.
3. **Role-Based Triage (`PATCH /api/errors/:id/assign`):** Only a Team Lead can assign an `open` incident to a developer, transitioning it to `investigating`.
4. **Mandatory Assignment & Test Proof (`PATCH /api/errors/:id/resolve`):** An incident must be assigned (`status: "investigating"`) before it can be resolved, and only the assigned developer or a Team Lead can resolve it. Resolving requires both `testCaseRef` and `resolutionNote` (returns HTTP `400` otherwise).
5. **Redis KPI Caching & Pub/Sub Real-Time Stream:** Caches `openCount`, `investigatingCount`, `critical5xxCount`, and `regressionCount` under `pulseguard:stats` (10s TTL) and publishes incident events on `pulseguard:events` to push live updates to the UI via Server-Sent Events (`GET /api/errors/stream`) without polling. Falls back to MongoDB and an in-process `EventEmitter` if Redis is unavailable.

## Tech Stack

- **Database:** MongoDB 7 (via Docker)
- **Cache:** Redis 7 Alpine (via Docker)
- **Backend:** Node.js, Express, Mongoose, JWT, bcryptjs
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

### Frontend (`client/`)

```bash
cd client
cp .env.example .env
npm install
npm run dev
```

The frontend runs on `http://localhost:5173`.

### Frontend Architecture Notes

- **Client-Side Caching (TanStack React Query):** Configured in `client/src/main.jsx` with `staleTime: 15_000` and `refetchOnWindowFocus: false` to prevent unwanted refetching across tab switches and filter toggles, while invalidating `["stats"]` and `["errors"]` automatically after simulate, assign, or resolve mutations.
- **Vercel-Inspired Minimal UI:** Uses a clean `#FAFAFA` / `#FFFFFF` / `1px solid #EAEAEA` layout with monospace endpoint/stack formatting, skeleton KPI cards, and skeleton table rows for simplicity and clarity without custom design-system overhead.

## API Reference

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/login` | Public | Sign in and receive JWT (`{ email, password }`) |
| `GET` | `/api/auth/developers` | JWT | List developer accounts for assignment |
| `POST` | `/api/errors` | Public | Ingest error (`endpoint`, `statusCode`, `message`, optional `method`, `stackTrace`) |
| `POST` | `/api/errors/probe` | JWT | Probe an external backend URL and ingest `4xx`/`5xx` or offline (`503`) faults |
| `GET` | `/api/errors/stream` | JWT (query `token`) | Real-time Server-Sent Events stream backed by Redis Pub/Sub |
| `ALL` | `/api/demo/fault` | Public | Intentional faulty endpoint (`?code=500\|404\|429`) for Postman testing |
| `GET` | `/api/errors` | JWT | Paginated list (`status`, `category`, `search`, `page`, `limit`) |
| `GET` | `/api/errors/stats` | JWT | KPI counts (Redis-cached 10s TTL) |
| `PATCH` | `/api/errors/:id/assign` | JWT (`lead`) | Assign open incident (`assignedTo`) |
| `PATCH` | `/api/errors/:id/resolve` | JWT | Resolve incident (`testCaseRef`, `resolutionNote`) |

### Monitoring a Real External Backend

- **Postman Faulty API (`ALL /api/demo/fault`):** Hit `http://localhost:5000/api/demo/fault?code=500` (or `404`, `429`, `503`) from Postman to trigger a real HTTP error response that automatically publishes to PulseGuard and appears on the dashboard in real time via Redis Pub/Sub + SSE.
- **Target Backend Probe (UI):** Enter any target backend URL (e.g. `http://localhost:4000/api/missing`) in the **Target Backend Probe** bar and click **Probe Now** to capture `4xx`/`5xx` or offline (`503`) faults on demand.
- **Direct Error Forwarding:** Any external Express app can forward unhandled errors by calling `POST http://localhost:5000/api/errors` with `{ endpoint, method, statusCode, message, stackTrace }`.

## Known Limitations

- **Lightweight Request Validation vs. DTOs:** Request bodies are validated with a minimal `requireBodyFields` middleware and Mongoose schema constraints rather than formal DTO classes or Zod/Joi schemas to keep the codebase flat and dependency-light.
- **Public Ingestion Endpoint:** `POST /api/errors` and `POST /api/errors/simulate` are intentionally unauthenticated for local demo/testing; production deployments should require an API key or service token.
- **In-Memory Demo Credentials:** The two demo accounts (`lead@pulseguard.dev` and `dev@pulseguard.dev`) use a fixed demo password (`demo123`) and have no self-service signup flow.

## Bugs Found & Fixed During Testing

- **Concurrent Burst Race (`E11000` & Lost Increments):** Firing 5 simultaneous `POST /api/errors` requests for a new `(endpoint, statusCode, errorSignature)` caused 4 requests to fail with HTTP `500` (`E11000` duplicate key on the unique compound index) and risked lost `occurrenceCount` updates. Fixed in `server/src/controllers/errorController.js` (`upsertErrorIncident`) by catching `E11000` and performing an atomic `findByIdAndUpdate` with `$inc: { occurrenceCount: 1 }`.
- **Resolve Modal State Leakage & First-Click Failure:** `ResolveModal` stayed mounted in `client/src/App.jsx` with `useState("")`, so typing `testCaseRef` / `resolutionNote` on one incident persisted across other incidents and `mutateAsync` threw unhandled rejections on failed submits. Fixed by conditionally mounting `<ResolveModal key={resolveTarget._id} ... />` per incident and switching to `resolveMutation.mutate(payload)`.
- **Unassigned Incident Resolution:** Developers could previously resolve an `open` unassigned incident. Fixed in `server/src/controllers/errorController.js` (`resolveError`) and `client/src/components/IncidentTable.jsx` by requiring `status === "investigating"` and matching `assignedTo` (or `lead` role).

## Code0 VS Code Extension Tasks

Structured log for 5 Code0 VS Code Extension tasks:

### Task 1: [Title]
- **Goal:**
- **Prompt / Action:**
- **Files Touched:**
- **Outcome / Verification:**

### Task 2: [Title]
- **Goal:**
- **Prompt / Action:**
- **Files Touched:**
- **Outcome / Verification:**

### Task 3: [Title]
- **Goal:**
- **Prompt / Action:**
- **Files Touched:**
- **Outcome / Verification:**

### Task 4: [Title]
- **Goal:**
- **Prompt / Action:**
- **Files Touched:**
- **Outcome / Verification:**

### Task 5: [Title]
- **Goal:**
- **Prompt / Action:**
- **Files Touched:**
- **Outcome / Verification:**

