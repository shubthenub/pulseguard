import { Router } from "express";
import {
  addProjectMember,
  createProject,
  listProjects,
  toggleProjectMonitoring,
} from "../controllers/projectController.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireBodyFields } from "../middleware/validateRequest.js";

const router = Router();

/**
 * GET /api/projects - List projects owned by the Lead or joined by the Developer.
 */
router.get("/", verifyToken, listProjects);

/**
 * POST /api/projects - Lead creates a new project with name and serviceUrl.
 */
router.post(
  "/",
  verifyToken,
  requireRole("lead"),
  requireBodyFields(["name", "serviceUrl"]),
  createProject
);

/**
 * POST /api/projects/:id/members - Lead adds a Developer to the project by email.
 */
router.post(
  "/:id/members",
  verifyToken,
  requireRole("lead"),
  requireBodyFields(["email"]),
  addProjectMember
);

/**
 * PATCH /api/projects/:id/toggle - Lead toggles Live Monitor on/off for the project.
 */
router.patch("/:id/toggle", verifyToken, requireRole("lead"), toggleProjectMonitoring);

export default router;
