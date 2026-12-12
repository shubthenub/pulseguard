import ErrorLog from "../models/ErrorLog.js";
import Project from "../models/Project.js";
import {
  publishErrorEvent,
  subscribeToProjectEvents,
} from "../config/redis.js";
import { findAccessibleProject } from "./projectController.js";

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
 * Upserts an incoming error log by (projectId, endpoint, statusCode, errorSignature).
 * Uses atomic $inc updates, handles E11000 races, and publishes a real-time event
 * to the project's Redis Pub/Sub channel.
 *
 * @param {object} input
 * @returns {Promise<{ errorLog: object, outcome: string }>}
 */
export async function upsertErrorIncident(input) {
  const projectId = input.projectId;
  const endpoint = String(input.endpoint).trim();
  const method = input.method ? String(input.method).toUpperCase().trim() : "GET";
  const statusCode = Number(input.statusCode);
  const message = String(input.message).trim();
  const stackTrace = input.stackTrace ? String(input.stackTrace) : "";
  const errorSignature = buildErrorSignature(message, stackTrace);
  const now = new Date();
  const filter = { projectId, endpoint, statusCode, errorSignature };

  let existing = await ErrorLog.findOne(filter).select("_id status");

  if (!existing) {
    try {
      const created = await ErrorLog.create({
        projectId,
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
      await publishErrorEvent(projectId.toString(), {
        type: "created",
        id: created._id.toString(),
      });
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

  await publishErrorEvent(projectId.toString(), {
    type: outcome,
    id: updated._id.toString(),
  });
  return { errorLog: updated, outcome };
}

/**
 * Ingests an API error for the project identified by x-pulseguard-key.
 * Ignores incoming faults if Live Monitor (isMonitoring) is paused for that project.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function ingestError(req, res, next) {
  try {
    const projectKey = String(
      req.headers["x-pulseguard-key"] || req.body.projectKey || ""
    ).trim();

    if (!projectKey) {
      res.status(400).json({
        error: "x-pulseguard-key header (or projectKey) is required",
      });
      return;
    }

    const project = await Project.findOne({ projectKey })
      .select("_id isMonitoring")
      .lean();
    if (!project) {
      res.status(404).json({ error: "Invalid projectKey" });
      return;
    }

    if (!project.isMonitoring) {
      res.status(202).json({
        ignored: true,
        message: "Live Monitor is paused for this project",
      });
      return;
    }

    const statusCode = Number(req.body.statusCode);
    if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
      res.status(400).json({ error: "statusCode must be an integer between 400 and 599" });
      return;
    }

    const { errorLog, outcome } = await upsertErrorIncident({
      ...req.body,
      projectId: project._id,
    });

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
 * Lists grouped error incidents for a specific projectId with optional status,
 * category (4xx/5xx), and search filters, paginated and sorted by lastSeenAt desc.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function listErrors(req, res, next) {
  try {
    const projectId = String(req.query.projectId || "").trim();
    if (!projectId) {
      res.status(400).json({ error: "projectId query parameter is required" });
      return;
    }

    const project = await findAccessibleProject(projectId, req.user.id);
    if (!project) {
      res.status(404).json({ error: "Project not found or access denied" });
      return;
    }

    const query = { projectId: project._id };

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
          "projectId endpoint method statusCode message stackTrace errorSignature status occurrenceCount isRegression assignedTo assignedBy testCaseRef resolutionNote lastSeenAt resolvedAt createdAt"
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
 * Returns dashboard KPI counts directly from MongoDB for the selected projectId.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function getErrorStats(req, res, next) {
  try {
    const projectId = String(req.query.projectId || "").trim();
    if (!projectId) {
      res.status(400).json({ error: "projectId query parameter is required" });
      return;
    }

    const project = await findAccessibleProject(projectId, req.user.id);
    if (!project) {
      res.status(404).json({ error: "Project not found or access denied" });
      return;
    }

    const [openCount, investigatingCount, critical5xxCount, regressionCount] =
      await Promise.all([
        ErrorLog.countDocuments({ projectId: project._id, status: "open" }),
        ErrorLog.countDocuments({ projectId: project._id, status: "investigating" }),
        ErrorLog.countDocuments({
          projectId: project._id,
          status: { $ne: "resolved" },
          statusCode: { $gte: 500, $lt: 600 },
        }),
        ErrorLog.countDocuments({
          projectId: project._id,
          isRegression: true,
          status: { $ne: "resolved" },
        }),
      ]);

    res.json({
      openCount,
      investigatingCount,
      critical5xxCount,
      regressionCount,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Streams real-time incident events for a specific projectId via Server-Sent Events (SSE),
 * backed by per-project Redis Pub/Sub channels.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function streamErrors(req, res, next) {
  try {
    const projectId = String(req.query.projectId || "").trim();
    if (!projectId) {
      res.status(400).json({ error: "projectId query parameter is required" });
      return;
    }

    const project = await findAccessibleProject(projectId, req.user.id);
    if (!project) {
      res.status(404).json({ error: "Project not found or access denied" });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

    const unsubscribe = subscribeToProjectEvents(project._id.toString(), (serializedPayload) => {
      res.write(`data: ${serializedPayload}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(": heartbeat\n\n");
    }, 25_000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Assigns an open error incident to a developer who belongs to that project.
 * Restricted to the Team Lead who owns the project.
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

    const errorLog = await ErrorLog.findById(id);
    if (!errorLog) {
      res.status(404).json({ error: "Error incident not found" });
      return;
    }

    const project = await Project.findOne({
      _id: errorLog.projectId,
      ownerId: req.user.id,
    }).select("members");
    if (!project) {
      res.status(403).json({ error: "Only the project owner Lead can assign this incident" });
      return;
    }

    const isMember = project.members.some(
      (memberId) => memberId.toString() === String(assignedTo)
    );
    if (!isMember) {
      res.status(400).json({
        error: "Developer must be added to this project before assignment",
      });
      return;
    }

    if (errorLog.status !== "open") {
      res.status(400).json({ error: "Only open incidents can be assigned" });
      return;
    }

    errorLog.assignedTo = assignedTo;
    errorLog.assignedBy = req.user.id;
    errorLog.status = "investigating";

    await errorLog.save();
    await publishErrorEvent(project._id.toString(), {
      type: "assigned",
      id: errorLog._id.toString(),
    });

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
 * Unassigns an investigating error incident, returning it to "open" status.
 * Restricted to the Team Lead who owns the project.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function unassignError(req, res, next) {
  try {
    const { id } = req.params;

    const errorLog = await ErrorLog.findById(id);
    if (!errorLog) {
      res.status(404).json({ error: "Error incident not found" });
      return;
    }

    const project = await Project.findOne({
      _id: errorLog.projectId,
      ownerId: req.user.id,
    }).select("_id");
    if (!project) {
      res.status(403).json({ error: "Only the project owner Lead can unassign this incident" });
      return;
    }

    if (errorLog.status !== "investigating") {
      res.status(400).json({ error: "Only investigating incidents can be unassigned" });
      return;
    }

    errorLog.assignedTo = null;
    errorLog.assignedBy = null;
    errorLog.status = "open";

    await errorLog.save();
    await publishErrorEvent(project._id.toString(), {
      type: "unassigned",
      id: errorLog._id.toString(),
    });

    const populated = await ErrorLog.findById(errorLog._id)
      .populate("assignedTo", "name email role")
      .populate("assignedBy", "name email role")
      .lean();

    console.info("Error unassigned", {
      userId: req.user.id,
      resourceId: errorLog._id.toString(),
      action: "unassign",
    });

    res.json({ errorLog: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * Resolves an assigned ("investigating") error incident after verifying mandatory
 * testCaseRef and resolutionNote proof and project access.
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

    const project = await findAccessibleProject(errorLog.projectId.toString(), req.user.id);
    if (!project) {
      res.status(403).json({ error: "Access denied for this project" });
      return;
    }

    if (errorLog.status === "resolved") {
      res.status(400).json({ error: "Incident is already resolved" });
      return;
    }

    if (errorLog.status !== "investigating" || !errorLog.assignedTo) {
      res.status(400).json({
        error: "Incident must be assigned to a developer before it can be resolved",
      });
      return;
    }

    if (req.user.role === "dev" && errorLog.assignedTo.toString() !== req.user.id) {
      res.status(403).json({
        error: "Only the assigned developer or project Lead can resolve this incident",
      });
      return;
    }

    errorLog.status = "resolved";
    errorLog.testCaseRef = testCaseRef;
    errorLog.resolutionNote = resolutionNote;
    errorLog.resolvedAt = new Date();

    await errorLog.save();
    await publishErrorEvent(project._id.toString(), {
      type: "resolved",
      id: errorLog._id.toString(),
    });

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
 * Deletes a resolved incident.
 * Restricted to the Team Lead who owns the incident's project.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function deleteResolvedError(req, res, next) {
  try {
    const { id } = req.params;

    const errorLog = await ErrorLog.findById(id);
    if (!errorLog) {
      res.status(404).json({ error: "Error incident not found" });
      return;
    }

    const project = await Project.findOne({
      _id: errorLog.projectId,
      ownerId: req.user.id,
    }).select("_id");
    if (!project) {
      res.status(403).json({ error: "Only the project owner Lead can delete this incident" });
      return;
    }

    if (errorLog.status !== "resolved") {
      res.status(400).json({ error: "Only resolved incidents can be deleted" });
      return;
    }

    await ErrorLog.findByIdAndDelete(errorLog._id);
    await publishErrorEvent(project._id.toString(), {
      type: "deleted",
      id: errorLog._id.toString(),
    });

    console.info("Error deleted", {
      userId: req.user.id,
      resourceId: errorLog._id.toString(),
      action: "delete",
    });

    res.json({ deletedId: errorLog._id.toString() });
  } catch (error) {
    next(error);
  }
}
