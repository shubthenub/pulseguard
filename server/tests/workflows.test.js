import "dotenv/config";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, describe, it } from "node:test";

const TEST_PORT = 5055;
const BASE_URL = `http://localhost:${TEST_PORT}/api`;
let serverProcess = null;

/**
 * Polls GET /api/health until the test server is ready or throws after timeout.
 *
 * @returns {Promise<void>}
 */
async function waitForServer() {
  const maxAttempts = 25;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Server not listening yet; retry shortly.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Test server did not become ready in time");
}

/**
 * Logs in a demo user and returns the JWT and user profile.
 *
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ token: string, user: object }>}
 */
async function loginAs(email, password) {
  const response = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200);
  return response.json();
}

describe("PulseGuard Backend Workflows", () => {
  const runId = Date.now();
  let leadToken = "";
  let devToken = "";
  let devUserId = "";

  before(async () => {
    serverProcess = spawn("node", ["src/index.js"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(TEST_PORT),
        REDIS_KEY_PREFIX: "pulseguard_test",
      },
      stdio: "pipe",
    });

    await waitForServer();

    const leadAuth = await loginAs("lead@pulseguard.dev", "demo123");
    const devAuth = await loginAs("dev@pulseguard.dev", "demo123");
    leadToken = leadAuth.token;
    devToken = devAuth.token;
    devUserId = devAuth.user.id;
  });

  after(() => {
    if (serverProcess) {
      serverProcess.kill();
    }
  });

  it("Flow 1: Role-based triage and mandatory test proof (happy + failure guards)", async () => {
    const endpoint = `/api/test-triage-${runId}`;

    // 1. Ingest a new error.
    const ingestRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint,
        method: "POST",
        statusCode: 500,
        message: "TypeError: Payment amount missing",
      }),
    });
    assert.equal(ingestRes.status, 201);
    const { errorLog } = await ingestRes.json();
    assert.equal(errorLog.status, "open");

    // 2. Non-happy: Developer attempts to resolve an unassigned open incident (should fail with 400).
    const unassignedResolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({
        testCaseRef: "payment.test.js: rejects missing amount",
        resolutionNote: "Attempted resolve before assignment",
      }),
    });
    assert.equal(unassignedResolveRes.status, 400);

    // 3. Non-happy: Developer attempts to assign (should fail with 403).
    const devAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({ assignedTo: devUserId }),
    });
    assert.equal(devAssignRes.status, 403);

    // 3. Happy: Team Lead assigns to Developer.
    const leadAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${leadToken}`,
      },
      body: JSON.stringify({ assignedTo: devUserId }),
    });
    assert.equal(leadAssignRes.status, 200);
    const assignedBody = await leadAssignRes.json();
    assert.equal(assignedBody.errorLog.status, "investigating");

    // 4. Non-happy: Resolve without testCaseRef (should fail with 400).
    const badResolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({ resolutionNote: "Added null guard" }),
    });
    assert.equal(badResolveRes.status, 400);

    // 5. Happy: Resolve with both testCaseRef and resolutionNote.
    const resolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({
        testCaseRef: "payment.test.js: rejects missing amount",
        resolutionNote: "Added validation check before reading amount",
      }),
    });
    assert.equal(resolveRes.status, 200);
    const resolvedBody = await resolveRes.json();
    assert.equal(resolvedBody.errorLog.status, "resolved");
  });

  it("Flow 2: Concurrent burst deduplication, Redis cache-aside, and regression reopening", async () => {
    const endpoint = `/api/test-burst-${runId}`;
    const burstPayload = {
      endpoint,
      method: "POST",
      statusCode: 500,
      message: "Database timeout during checkout",
      stackTrace: "Error: Database timeout\n    at checkout (checkout.js:12:4)",
    };

    // 1. Non-happy / Concurrency guard: Fire 5 identical errors simultaneously.
    const burstResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${BASE_URL}/errors`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(burstPayload),
        })
      )
    );

    for (const res of burstResponses) {
      assert.ok(
        res.status === 200 || res.status === 201,
        `Expected 200 or 201 during burst, got ${res.status}`
      );
    }

    // Verify all 5 collapsed into 1 incident with occurrenceCount === 5.
    const listRes = await fetch(
      `${BASE_URL}/errors?search=${encodeURIComponent(endpoint)}`,
      { headers: { Authorization: `Bearer ${leadToken}` } }
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.items.length, 1);
    assert.equal(listBody.items[0].occurrenceCount, 5);
    const incidentId = listBody.items[0]._id;

    // 2. Redis cache-aside: first stats call hits DB, second hits Redis cache.
    const statsMissRes = await fetch(`${BASE_URL}/errors/stats`, {
      headers: { Authorization: `Bearer ${leadToken}` },
    });
    assert.equal(statsMissRes.status, 200);
    const statsMiss = await statsMissRes.json();
    assert.equal(statsMiss.source, "database");

    const statsHitRes = await fetch(`${BASE_URL}/errors/stats`, {
      headers: { Authorization: `Bearer ${leadToken}` },
    });
    assert.equal(statsHitRes.status, 200);
    const statsHit = await statsHitRes.json();
    assert.equal(statsHit.source, "cache");

    // 3. Assign then resolve the incident, then re-ingest to trigger regression reopening + cache invalidation.
    const assignBurstRes = await fetch(`${BASE_URL}/errors/${incidentId}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${leadToken}`,
      },
      body: JSON.stringify({ assignedTo: devUserId }),
    });
    assert.equal(assignBurstRes.status, 200);

    const resolveRes = await fetch(`${BASE_URL}/errors/${incidentId}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({
        testCaseRef: "checkout.test.js: handles DB timeout",
        resolutionNote: "Added retry backoff on transient DB timeout",
      }),
    });
    assert.equal(resolveRes.status, 200);

    const regressionRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(burstPayload),
    });
    assert.equal(regressionRes.status, 200);
    const regressionBody = await regressionRes.json();
    assert.equal(regressionBody.outcome, "reopened_regression");
    assert.equal(regressionBody.errorLog.status, "open");
    assert.equal(regressionBody.errorLog.isRegression, true);
    assert.equal(regressionBody.errorLog.occurrenceCount, 6);

    // Next stats call must be a fresh database read because regression invalidated cache.
    const statsAfterWriteRes = await fetch(`${BASE_URL}/errors/stats`, {
      headers: { Authorization: `Bearer ${leadToken}` },
    });
    const statsAfterWrite = await statsAfterWriteRes.json();
    assert.equal(statsAfterWrite.source, "database");
  });
});

