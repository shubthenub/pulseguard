import ErrorLog from "../models/ErrorLog.js";
import User from "../models/User.js";
import {
  getCachedStats,
  invalidateStatsCache,
  setCachedStats,
} from "../config/redis.js";

const PRESET_FAULTS = {
  "500": {
    endpoint: "/api/payments/checkout",
    method: "POST",
    statusCode: 500,
    message: "TypeError: Cannot read properties of undefined (reading 'amount')",
    stackTrace:
      "TypeError: Cannot read properties of undefined (reading 'amount')\n" +
      "    at processCheckout (src/services/paymentService.js:42:18)\n" +
      "    at async handleCheckout (src/controllers/paymentController.js:19:5)",
  },
  "429": {
    endpoint: "/api/webhooks/stripe",
    method: "POST",
    statusCode: 429,
    message: "RateLimitError: Upstream gateway quota exceeded (429 Too Many Requests)",
    stackTrace:
      "RateLimitError: Upstream gateway quota exceeded (429 Too Many Requests)\n" +
      "    at dispatchWebhook (src/services/webhookClient.js:88:11)\n" +
      "    at async retryQueueWorker (src/workers/webhookWorker.js:31:7)",
  },
  "401": {
    endpoint: "/api/auth/refresh",
    method: "POST",
    statusCode: 401,
    message: "JsonWebTokenError: jwt expired",
    stackTrace:
      "JsonWebTokenError: jwt expired\n" +
      "    at verifyRefreshToken (src/middleware/auth.js:27:19)\n" +
      "    at async refreshSession (src/controllers/authController.js:64:14)",
  },
};

/**
 * Extracts a deterministic error signature from the first non-empty line of stackTrace or message.
 *
 * @param {string} message
 * @param {string} stackTrace
 * @returns {string}
 */
function buildErrorSignature(message, stackTrace) {
  const source = stackTrace && stackTrace.trim() ? stackTrace : message;
  const firstLine = source.split(/\r?\n/)[0] || message;
  return firstLine.trim().slice(0, 200);
}

/**
 * Upserts an incoming error log by (endpoint, statusCode, errorSignature).
 * Uses atomic $inc updates and handles E11000 races during concurrent bursts.
 *
 * @param {object} input
 * @returns {Promise<{ errorLog: object, outcome: string }>}
 */
async function upsertErrorIncident(input) {
  const endpoint = String(input.endpoint).trim();
  const method = input.method ? String(input.method).toUpperCase().trim() : "GET";
  const statusCode = Number(input.statusCode);
  const message = String(input.message).trim();
  const stackTrace = input.stackTrace ? String(input.stackTrace) : "";
  const errorSignature = buildErrorSignature(message, stackTrace);
  const now = new Date();
  const filter = { endpoint, statusCode, errorSignature };

  let existing = await ErrorLog.findOne(filter).select("_id status");

  if (!existing) {
    try {
      const created = await ErrorLog.create({
        endpoint,
        method,
        statusCode,
        message,
        stackTrace,
        errorSignature,
        status: "open",
        occurrenceCount: 1,
        isRegression: false,
        lastSeenAt: now,
      });
      await invalidateStatsCache();
      return { errorLog: created, outcome: "created" };
    } catch (error) {
      // Another concurrent request created this signature first; fall through to atomic increment.
      if (error.code !== 11000) {
        throw error;
      }
      existing = await ErrorLog.findOne(filter).select("_id status");
    }
  }

  const updateFields = {
    lastSeenAt: now,
    message,
  };
  if (stackTrace) {
    updateFields.stackTrace = stackTrace;
  }

  let outcome = "incremented";
  if (existing.status === "resolved") {
    updateFields.status = "open";
    updateFields.isRegression = true;
    updateFields.resolvedAt = null;
    outcome = "reopened_regression";
  }

  const updated = await ErrorLog.findByIdAndUpdate(
    existing._id,
    {
      $set: updateFields,
      $inc: { occurrenceCount: 1 },
    },
    { new: true }
  );

  await invalidateStatsCache();
  return { errorLog: updated, outcome };
}

/**
 * Ingests an API error, deduplicating by endpoint + statusCode + errorSignature.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function ingestError(req, res, next) {
  try {
    const statusCode = Number(req.body.statusCode);
    if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
      res.status(400).json({ error: "statusCode must be an integer between 400 and 599" });
      return;
    }

    const { errorLog, outcome } = await upsertErrorIncident(req.body);

    console.info("Error ingested", {
      resourceId: errorLog._id.toString(),
      action: outcome,
    });

    const httpStatus = outcome === "created" ? 201 : 200;
    res.status(httpStatus).json({ errorLog, outcome });
  } catch (error) {
    next(error);
  }
}

/**
 * Lists grouped error incidents with optional status, category (4xx/5xx), and search filters.
 * Results are paginated and sorted by lastSeenAt descending.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function listErrors(req, res, next) {
  try {
    const query = {};

    if (req.query.status && ["open", "investigating", "resolved"].includes(req.query.status)) {
      query.status = req.query.status;
    }

    if (req.query.category === "4xx") {
      query.statusCode = { $gte: 400, $lt: 500 };
    } else if (req.query.category === "5xx") {
      query.statusCode = { $gte: 500, $lt: 600 };
    }

    if (req.query.search && String(req.query.search).trim() !== "") {
      const escapedSearch = String(req.query.search)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(escapedSearch, "i");
      query.$or = [
        { endpoint: pattern },
        { message: pattern },
        { errorSignature: pattern },
      ];
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      ErrorLog.find(query)
        .select(
          "endpoint method statusCode message stackTrace errorSignature status occurrenceCount isRegression assignedTo assignedBy testCaseRef resolutionNote lastSeenAt resolvedAt createdAt"
        )
        .populate("assignedTo", "name email role")
        .populate("assignedBy", "name email role")
        .sort({ lastSeenAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ErrorLog.countDocuments(query),
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.json({
      items,
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Returns dashboard KPI counts, serving from Redis cache (10s TTL) when available.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function getErrorStats(req, res, next) {
  try {
    const cached = await getCachedStats();
    if (cached) {
      res.json({ ...cached, source: "cache" });
      return;
    }

    const [openCount, investigatingCount, critical5xxCount, regressionCount] =
      await Promise.all([
        ErrorLog.countDocuments({ status: "open" }),
        ErrorLog.countDocuments({ status: "investigating" }),
        ErrorLog.countDocuments({
          status: { $ne: "resolved" },
          statusCode: { $gte: 500, $lt: 600 },
        }),
        ErrorLog.countDocuments({ isRegression: true, status: { $ne: "resolved" } }),
      ]);

    const stats = {
      openCount,
      investigatingCount,
      critical5xxCount,
      regressionCount,
    };

    await setCachedStats(stats);
    res.json({ ...stats, source: "database" });
  } catch (error) {
    next(error);
  }
}

/**
 * Assigns an open error incident to a developer and transitions it to investigating.
 * Restricted to users with the "lead" role.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function assignError(req, res, next) {
  try {
    const { id } = req.params;
    const { assignedTo } = req.body;

    const developer = await User.findById(assignedTo).select("_id role");
    if (!developer) {
      res.status(404).json({ error: "Assignee user not found" });
      return;
    }

    const errorLog = await ErrorLog.findById(id);
    if (!errorLog) {
      res.status(404).json({ error: "Error incident not found" });
      return;
    }

    if (errorLog.status !== "open") {
      res.status(400).json({ error: "Only open incidents can be assigned" });
      return;
    }

    errorLog.assignedTo = developer._id;
    errorLog.assignedBy = req.user.id;
    errorLog.status = "investigating";

    await errorLog.save();
    await invalidateStatsCache();

    const populated = await ErrorLog.findById(errorLog._id)
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    console.info("Error assigned", {
      userId: req.user.id,
      resourceId: errorLog._id.toString(),
      action: "assign",
    });

    res.json({ errorLog: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * Resolves an error incident after verifying mandatory testCaseRef and resolutionNote proof.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function resolveError(req, res, next) {
  try {
    const { id } = req.params;
    const testCaseRef = String(req.body.testCaseRef || "").trim();
    const resolutionNote = String(req.body.resolutionNote || "").trim();

    if (!testCaseRef || !resolutionNote) {
      res.status(400).json({
        error: "Both testCaseRef and resolutionNote are required to resolve an incident",
      });
      return;
    }

    const errorLog = await ErrorLog.findById(id);
    if (!errorLog) {
      res.status(404).json({ error: "Error incident not found" });
      return;
    }

    if (errorLog.status === "resolved") {
      res.status(400).json({ error: "Incident is already resolved" });
      return;
    }

    errorLog.status = "resolved";
    errorLog.testCaseRef = testCaseRef;
    errorLog.resolutionNote = resolutionNote;
    errorLog.resolvedAt = new Date();

    await errorLog.save();
    await invalidateStatsCache();

    const populated = await ErrorLog.findById(errorLog._id)
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    console.info("Error resolved", {
      userId: req.user.id,
      resourceId: errorLog._id.toString(),
      action: "resolve",
    });

    res.json({ errorLog: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * Triggers realistic preset faults (500, 429, 401) for testing grouping, triage, and regression.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function simulateErrors(req, res, next) {
  try {
    const requestedPreset = req.body?.preset ? String(req.body.preset) : "all";

    let presetsToRun = [];
    if (requestedPreset === "all") {
      presetsToRun = Object.values(PRESET_FAULTS);
    } else if (PRESET_FAULTS[requestedPreset]) {
      presetsToRun = [PRESET_FAULTS[requestedPreset]];
    } else {
      res.status(400).json({ error: "Invalid preset. Use '500', '429', '401', or 'all'" });
      return;
    }

    const results = [];
    for (const preset of presetsToRun) {
      const result = await upsertErrorIncident(preset);
      results.push(result);
    }

    res.status(201).json({ simulated: results });
  } catch (error) {
    next(error);
  }
}

/**
 * Probes an external backend URL in real time and automatically ingests any
 * 4xx/5xx HTTP response or connection failure (e.g. offline service -> 503).
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function probeTarget(req, res, next) {
  try {
    const rawUrl = String(req.body.url || "").trim();
    const method = req.body.method ? String(req.body.method).toUpperCase().trim() : "GET";

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: "Provide a valid http:// or https:// target URL" });
      return;
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      res.status(400).json({ error: "Target URL must use http or https" });
      return;
    }

    const endpointPath = `${parsedUrl.origin}${parsedUrl.pathname}`;

    try {
      const targetRes = await fetch(parsedUrl.toString(), {
        method,
        signal: AbortSignal.timeout(3000),
      });

      if (targetRes.status < 400) {
        res.json({ reachable: true, statusCode: targetRes.status, errorLog: null });
        return;
      }

      const result = await upsertErrorIncident({
        endpoint: endpointPath,
        method,
        statusCode: targetRes.status,
        message: `HTTP ${targetRes.status} ${targetRes.statusText || "Error"} from ${endpointPath}`,
        stackTrace: `ProbeError: Target responded with HTTP ${targetRes.status}\n    at probeTarget (${parsedUrl.toString()})`,
      });

      res.status(201).json({
        reachable: true,
        statusCode: targetRes.status,
        ...result,
      });
    } catch (networkError) {
      const reason = networkError.cause?.code || networkError.message || "Target unreachable";
      const result = await upsertErrorIncident({
        endpoint: endpointPath,
        method,
        statusCode: 503,
        message: `Service unreachable (${reason}) at ${endpointPath}`,
        stackTrace: `ConnectionError: ${reason}\n    at probeTarget (${parsedUrl.toString()})`,
      });

      res.status(201).json({
        reachable: false,
        statusCode: 503,
        ...result,
      });
    }
  } catch (error) {
    next(error);
  }
}

