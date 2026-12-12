import { Router } from "express";
import {
  assignError,
  deleteResolvedError,
  getErrorStats,
  ingestError,
  listErrors,
  resolveError,
  streamErrors,
  unassignError,
} from "../controllers/errorController.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireBodyFields } from "../middleware/validateRequest.js";

const router = Router();

/**
 * GET /api/errors/stream - Real-time SSE stream backed by Redis Pub/Sub.
 */
router.get("/stream", verifyToken, streamErrors);

/**
 * GET /api/errors/stats - Cached summary counts for KPI cards.
 */
router.get("/stats", verifyToken, getErrorStats);

/**
 * GET /api/errors - Paginated, filtered list of grouped error incidents.
 */
router.get("/", verifyToken, listErrors);

/**
 * POST /api/errors - Ingest an API error with deduplication and regression reopening.
 */
router.post("/", requireBodyFields(["endpoint", "statusCode", "message"]), ingestError);

/**
 * PATCH /api/errors/:id/assign - Lead-only assignment of an open incident to a developer.
 */
router.patch(
  "/:id/assign",
  verifyToken,
  requireRole("lead"),
  requireBodyFields(["assignedTo"]),
  assignError
);

/**
 * PATCH /api/errors/:id/unassign - Lead-only unassignment returning an incident to open.
 */
router.patch("/:id/unassign", verifyToken, requireRole("lead"), unassignError);

/**
 * PATCH /api/errors/:id/resolve - Resolve an assigned incident with mandatory test proof and note.
 */
router.patch(
  "/:id/resolve",
  verifyToken,
  requireBodyFields(["testCaseRef", "resolutionNote"]),
  resolveError
);

/**
 * DELETE /api/errors/:id - Lead-only deletion of a resolved incident.
 */
router.delete("/:id", verifyToken, requireRole("lead"), deleteResolvedError);

export default router;
