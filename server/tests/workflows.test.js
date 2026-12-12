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
 * Logs in a seeded user and returns the JWT and user profile.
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

describe("PulseGuard Multi-Tenant Backend Workflows", () => {
  const runId = Date.now();
  let lead1Token = "";
  let lead2Token = "";
  let dev1Token = "";
  let dev1Id = "";
  let dev2Token = "";
  let dev2Id = "";
  let projectId = "";
  let projectKey = "";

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

    const [lead1, lead2, dev1, dev2] = await Promise.all([
      loginAs("lead1@pulseguard.dev", "demo123"),
      loginAs("lead2@pulseguard.dev", "demo123"),
      loginAs("dev1@pulseguard.dev", "demo123"),
      loginAs("dev2@pulseguard.dev", "demo123"),
    ]);

    lead1Token = lead1.token;
    lead2Token = lead2.token;
    dev1Token = dev1.token;
    dev1Id = dev1.user.id;
    dev2Token = dev2.token;
    dev2Id = dev2.user.id;

    // Lead 1 creates a project and adds dev1 by email.
    const createRes = await fetch(`${BASE_URL}/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({
        name: `Orders API ${runId}`,
        serviceUrl: `http://localhost:${TEST_PORT}/api/health`,
      }),
    });
    assert.equal(createRes.status, 201);
    const { project } = await createRes.json();
    projectId = project._id;
    projectKey = project.projectKey;
    assert.equal(project.isMonitoring, false);

    const addMemberRes = await fetch(`${BASE_URL}/projects/${projectId}/members`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ email: "dev1@pulseguard.dev" }),
    });
    assert.equal(addMemberRes.status, 200);

    // Non-happy: Errors posted while isMonitoring is false are ignored (202).
    const ignoredRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
      body: JSON.stringify({
        endpoint: "/api/ignored",
        method: "GET",
        statusCode: 500,
        message: "Should be ignored while paused",
      }),
    });
    assert.equal(ignoredRes.status, 202);

    // Lead 1 enables Live Monitor.
    const toggleRes = await fetch(`${BASE_URL}/projects/${projectId}/toggle`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${lead1Token}` },
    });
    assert.equal(toggleRes.status, 200);
    const toggled = await toggleRes.json();
    assert.equal(toggled.project.isMonitoring, true);
  });

  after(() => {
    if (serverProcess) {
      serverProcess.kill();
    }
  });

  it("Flow 1: Multi-tenant isolation, project-member assignment, and mandatory test proof", async () => {
    const endpoint = `/api/test-triage-${runId}`;

    // Multi-tenant isolation: lead2 and dev2 cannot access lead1's project.
    const [lead2Access, dev2Access] = await Promise.all([
      fetch(`${BASE_URL}/errors?projectId=${projectId}`, {
        headers: { Authorization: `Bearer ${lead2Token}` },
      }),
      fetch(`${BASE_URL}/errors?projectId=${projectId}`, {
        headers: { Authorization: `Bearer ${dev2Token}` },
      }),
    ]);
    assert.equal(lead2Access.status, 404);
    assert.equal(dev2Access.status, 404);

    // 1. Ingest a new error while Live Monitor is active.
    const ingestRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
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

    // 2. Non-happy: Cannot resolve unassigned open incident (400).
    const unassignedResolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({
        testCaseRef: "payment.test.js: rejects missing amount",
        resolutionNote: "Attempted resolve before assignment",
      }),
    });
    assert.equal(unassignedResolveRes.status, 400);

    // 3. Non-happy: Lead cannot assign to dev2 who is NOT a member of this project (400).
    const nonMemberAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev2Id }),
    });
    assert.equal(nonMemberAssignRes.status, 400);

    // 4. Non-happy: Developer cannot assign (403).
    const devAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    assert.equal(devAssignRes.status, 403);

    // 5. Happy: Lead 1 assigns to dev1 (project member).
    const leadAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    assert.equal(leadAssignRes.status, 200);
    const assignedBody = await leadAssignRes.json();
    assert.equal(assignedBody.errorLog.status, "investigating");

    // 6. Non-happy: Resolve without testCaseRef (400).
    const badResolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({ resolutionNote: "Added null guard" }),
    });
    assert.equal(badResolveRes.status, 400);

    // 7. Happy: dev1 resolves with both testCaseRef and resolutionNote.
    const resolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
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

  it("Flow 2: Concurrent burst deduplication, project KPI stats, and regression reopening", async () => {
    const endpoint = `/api/test-burst-${runId}`;
    const burstPayload = {
      endpoint,
      method: "POST",
      statusCode: 500,
      message: "Database timeout during checkout",
      stackTrace: "Error: Database timeout\n    at checkout (checkout.js:12:4)",
    };

    // 1. Fire 5 identical errors simultaneously.
    const burstResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${BASE_URL}/errors`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-pulseguard-key": projectKey,
          },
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
      `${BASE_URL}/errors?projectId=${projectId}&search=${encodeURIComponent(endpoint)}`,
      { headers: { Authorization: `Bearer ${lead1Token}` } }
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.items.length, 1);
    assert.equal(listBody.items[0].occurrenceCount, 5);
    const incidentId = listBody.items[0]._id;

    // 2. Verify project KPI stats reflect the open 5xx incident.
    const statsRes = await fetch(`${BASE_URL}/errors/stats?projectId=${projectId}`, {
      headers: { Authorization: `Bearer ${lead1Token}` },
    });
    assert.equal(statsRes.status, 200);
    const stats = await statsRes.json();
    assert.equal(stats.openCount, 1);
    assert.equal(stats.critical5xxCount, 1);

    // 3. Assign, resolve, and re-ingest to trigger regression reopening.
    const assignRes = await fetch(`${BASE_URL}/errors/${incidentId}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    assert.equal(assignRes.status, 200);

    const resolveRes = await fetch(`${BASE_URL}/errors/${incidentId}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({
        testCaseRef: "checkout.test.js: handles DB timeout",
        resolutionNote: "Added retry backoff on transient DB timeout",
      }),
    });
    assert.equal(resolveRes.status, 200);

    const regressionRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
      body: JSON.stringify(burstPayload),
    });
    assert.equal(regressionRes.status, 200);
    const regressionBody = await regressionRes.json();
    assert.equal(regressionBody.outcome, "reopened_regression");
    assert.equal(regressionBody.errorLog.status, "open");
    assert.equal(regressionBody.errorLog.isRegression, true);
    assert.equal(regressionBody.errorLog.occurrenceCount, 6);
  });
});
