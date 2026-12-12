import "dotenv/config";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, describe, it } from "node:test";
import { buildIncidentsCsv } from "../../client/src/utils/exportIncidentsCsv.js";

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

  it("Happy workflow: onboarding, ingestion, assignment, and resolution", async () => {
    const ingestRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
      body: JSON.stringify({
        endpoint: `/api/happy-${runId}`,
        method: "POST",
        statusCode: 500,
        message: "Happy workflow failure",
      }),
    });
    assert.equal(ingestRes.status, 201);
    const { errorLog } = await ingestRes.json();

    const assignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    assert.equal(assignRes.status, 200);

    const resolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({
        testCaseRef: "happy.test.js:1",
        resolutionNote: "Fixed the happy workflow failure",
      }),
    });
    assert.equal(resolveRes.status, 200);
    const resolvedBody = await resolveRes.json();
    assert.equal(resolvedBody.errorLog.status, "resolved");
  });

  it("Non-happy workflow: rejects cross-project access and invalid resolution states", async () => {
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

    const ingestRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
      body: JSON.stringify({
        endpoint: `/api/non-happy-${runId}`,
        method: "GET",
        statusCode: 400,
        message: "Non-happy workflow failure",
      }),
    });
    assert.equal(ingestRes.status, 201);
    const { errorLog } = await ingestRes.json();

    const unassignedResolveRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({
        testCaseRef: "non-happy.test.js:1",
        resolutionNote: "Should not resolve",
      }),
    });
    assert.equal(unassignedResolveRes.status, 400);

    const nonMemberAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev2Id }),
    });
    assert.equal(nonMemberAssignRes.status, 400);

    const devAssignRes = await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${dev1Token}` },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    assert.equal(devAssignRes.status, 403);
  });

  it("Task 1: delete resolved incidents only", async () => {
    const ingestRes = await fetch(`${BASE_URL}/errors`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-pulseguard-key": projectKey,
      },
      body: JSON.stringify({
        endpoint: `/api/delete-task-${runId}`,
        method: "POST",
        statusCode: 503,
        message: "Delete task fixture",
      }),
    });
    const { errorLog } = await ingestRes.json();

    const openDeleteRes = await fetch(`${BASE_URL}/errors/${errorLog._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${lead1Token}` },
    });
    assert.equal(openDeleteRes.status, 400);

    await fetch(`${BASE_URL}/errors/${errorLog._id}/assign`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lead1Token}`,
      },
      body: JSON.stringify({ assignedTo: dev1Id }),
    });
    await fetch(`${BASE_URL}/errors/${errorLog._id}/resolve`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${dev1Token}`,
      },
      body: JSON.stringify({
        testCaseRef: "delete.test.js:1",
        resolutionNote: "Resolved before deletion",
      }),
    });

    const wrongOwnerRes = await fetch(`${BASE_URL}/errors/${errorLog._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${lead2Token}` },
    });
    assert.equal(wrongOwnerRes.status, 403);

    const deleteRes = await fetch(`${BASE_URL}/errors/${errorLog._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${lead1Token}` },
    });
    assert.equal(deleteRes.status, 200);

    const missingDeleteRes = await fetch(`${BASE_URL}/errors/${errorLog._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${lead1Token}` },
    });
    assert.equal(missingDeleteRes.status, 404);
  });

  it("Task 2: exports the exact visible incident CSV fields and escapes text", () => {
    const csv = buildIncidentsCsv([
      {
        endpoint: '/api/orders?note="retry"',
        method: "POST",
        statusCode: 503,
        occurrenceCount: 3,
        status: "resolved",
        assignedTo: { name: "Shashank" },
        testCaseRef: "orders.test.js:20",
        lastSeenAt: "2026-12-12T10:00:00.000Z",
      },
    ]);

    assert.match(
      csv,
      /^"endpoint","method","statusCode","occurrenceCount","status","assignee","testCaseRef","lastSeenAt"/
    );
    assert.match(csv, /""retry""/);
    assert.match(csv, /"orders\.test\.js:20"/);
  });

  it("Task 3: remove a project developer only as the owner", async () => {
    const developerRemoveRes = await fetch(
      `${BASE_URL}/projects/${projectId}/members/${dev1Id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${dev1Token}` },
      }
    );
    assert.equal(developerRemoveRes.status, 403);

    const wrongOwnerRes = await fetch(
      `${BASE_URL}/projects/${projectId}/members/${dev1Id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${lead2Token}` },
      }
    );
    assert.equal(wrongOwnerRes.status, 404);

    const removeRes = await fetch(
      `${BASE_URL}/projects/${projectId}/members/${dev1Id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${lead1Token}` },
      }
    );
    assert.equal(removeRes.status, 200);
    const removedBody = await removeRes.json();
    assert.equal(
      removedBody.project.members.some((member) => member._id === dev1Id),
      false
    );
  });
});
