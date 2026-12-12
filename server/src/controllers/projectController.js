import crypto from "node:crypto";
import Project from "../models/Project.js";
import User from "../models/User.js";
import { upsertErrorIncident } from "./errorController.js";

const MONITOR_INTERVAL_MS = 10_000;

/**
 * Checks a single active project's serviceUrl and ingests any 4xx/5xx or
 * offline (503 ECONNREFUSED) failure via upsertErrorIncident + Redis Pub/Sub.
 *
 * @param {object} project
 * @returns {Promise<void>}
 */
async function checkProjectHealth(project) {
  if (!project || !project.serviceUrl || !project.isMonitoring) {
    return;
  }

  try {
    const parsed = new URL(project.serviceUrl);
    const endpointPath = `${parsed.origin}${parsed.pathname}`;

    try {
      const response = await fetch(project.serviceUrl, {
        method: "GET",
        signal: AbortSignal.timeout(3000),
      });

      if (response.status >= 400) {
        const message = `HTTP ${response.status} ${response.statusText || "Error"} from ${endpointPath}`;
        await upsertErrorIncident({
          projectId: project._id,
          endpoint: endpointPath,
          method: "GET",
          statusCode: response.status,
          message,
          stackTrace: `MonitorError: ${message}\n    at checkProjectHealth (${project.serviceUrl})`,
        });
      }
    } catch (networkError) {
      const reason = networkError.cause?.code || networkError.message || "Target unreachable";
      const message = `Service unreachable (${reason}) at ${endpointPath}`;
      await upsertErrorIncident({
        projectId: project._id,
        endpoint: endpointPath,
        method: "GET",
        statusCode: 503,
        message,
        stackTrace: `ConnectionError: ${reason}\n    at checkProjectHealth (${project.serviceUrl})`,
      });
    }
  } catch (error) {
    console.warn("Project health check failed:", error.message);
  }
}

/**
 * Starts the server-side monitor loop for all projects with isMonitoring=true,
 * ensuring offline services (ECONNREFUSED) are captured even when the UI is closed.
 *
 * @returns {NodeJS.Timeout}
 */
export function startProjectMonitor() {
  return setInterval(async () => {
    try {
      const activeProjects = await Project.find({ isMonitoring: true })
        .select("_id serviceUrl isMonitoring")
        .lean();

      await Promise.all(activeProjects.map(checkProjectHealth));
    } catch (error) {
      console.warn("Project monitor loop error:", error.message);
    }
  }, MONITOR_INTERVAL_MS);
}

/**
 * Finds a project and verifies the requesting user is either its owner (Lead)
 * or an added member (Developer). Returns null if not found or unauthorized.
 *
 * @param {string} projectId
 * @param {string} userId
 * @returns {Promise<object | null>}
 */
export async function findAccessibleProject(projectId, userId) {
  if (!projectId) {
    return null;
  }

  return Project.findOne({
    _id: projectId,
    $or: [{ ownerId: userId }, { members: userId }],
  });
}

/**
 * Lists projects owned by the logged-in Lead, or projects where the logged-in Dev is a member.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function listProjects(req, res, next) {
  try {
    const filter =
      req.user.role === "lead"
        ? { ownerId: req.user.id }
        : { members: req.user.id };

    const items = await Project.find(filter)
      .select("name serviceUrl projectKey ownerId members isMonitoring createdAt")
      .populate("ownerId", "name email")
      .populate("members", "name email")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ items });
  } catch (error) {
    next(error);
  }
}

/**
 * Creates a new monitored project owned by the logged-in Team Lead.
 * Generates a unique projectKey used in x-pulseguard-key webhook headers.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function createProject(req, res, next) {
  try {
    const name = String(req.body.name).trim();
    const serviceUrl = String(req.body.serviceUrl).trim().replace(/\/+$/, "");

    let parsed;
    try {
      parsed = new URL(serviceUrl);
    } catch {
      res.status(400).json({ error: "Provide a valid http:// or https:// serviceUrl" });
      return;
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      res.status(400).json({ error: "serviceUrl must use http or https" });
      return;
    }

    const projectKey = `pg_${crypto.randomBytes(8).toString("hex")}`;

    const project = await Project.create({
      name,
      serviceUrl,
      projectKey,
      ownerId: req.user.id,
      members: [],
      isMonitoring: false,
    });

    const populated = await Project.findById(project._id)
      .populate("ownerId", "name email")
      .populate("members", "name email")
      .lean();

    console.info("Project created", {
      userId: req.user.id,
      resourceId: project._id.toString(),
      action: "create_project",
    });

    res.status(201).json({ project: populated });
  } catch (error) {
    next(error);
  }
}

/**
 * Adds a Developer to a Lead's project by email.
 * Only developers added to a project can view it or be assigned its incidents.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function addProjectMember(req, res, next) {
  try {
    const { id } = req.params;
    const email = String(req.body.email).toLowerCase().trim();

    const project = await Project.findOne({ _id: id, ownerId: req.user.id });
    if (!project) {
      res.status(404).json({ error: "Project not found or not owned by you" });
      return;
    }

    const developer = await User.findOne({ email, role: "dev" }).select("_id name email");
    if (!developer) {
      res.status(404).json({ error: `No developer found with email ${email}` });
      return;
    }

    const updated = await Project.findByIdAndUpdate(
      project._id,
      { $addToSet: { members: developer._id } },
      { new: true }
    )
      .populate("ownerId", "name email")
      .populate("members", "name email")
      .lean();

    console.info("Member added to project", {
      userId: req.user.id,
      resourceId: project._id.toString(),
      action: "add_member",
    });

    res.json({ project: updated });
  } catch (error) {
    next(error);
  }
}

/**
 * Removes a Developer from a Lead-owned project.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function removeProjectMember(req, res, next) {
  try {
    const { id, userId } = req.params;

    const project = await Project.findOne({ _id: id, ownerId: req.user.id });
    if (!project) {
      res.status(404).json({ error: "Project not found or not owned by you" });
      return;
    }

    const updated = await Project.findByIdAndUpdate(
      project._id,
      { $pull: { members: userId } },
      { new: true }
    )
      .populate("ownerId", "name email")
      .populate("members", "name email")
      .lean();

    console.info("Member removed from project", {
      userId: req.user.id,
      resourceId: project._id.toString(),
      action: "remove_member",
      removedUserId: userId,
    });

    res.json({ project: updated });
  } catch (error) {
    next(error);
  }
}

/**
 * Toggles Live Monitor (isMonitoring) on a Lead's project.
 * When active, POST /api/errors accepts and deduplicates faults even if the UI is closed.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function toggleProjectMonitoring(req, res, next) {
  try {
    const { id } = req.params;
    const project = await Project.findOne({ _id: id, ownerId: req.user.id });
    if (!project) {
      res.status(404).json({ error: "Project not found or not owned by you" });
      return;
    }

    project.isMonitoring = !project.isMonitoring;
    await project.save();

    if (project.isMonitoring) {
      await checkProjectHealth(project);
    }

    const populated = await Project.findById(project._id)
      .populate("ownerId", "name email")
      .populate("members", "name email")
      .lean();

    console.info("Project monitoring toggled", {
      userId: req.user.id,
      resourceId: project._id.toString(),
      action: project.isMonitoring ? "start_monitoring" : "pause_monitoring",
    });

    res.json({ project: populated });
  } catch (error) {
    next(error);
  }
}
