import { Router } from "express";
import { login, listDevelopers } from "../controllers/authController.js";
import { verifyToken } from "../middleware/auth.js";
import { requireBodyFields } from "../middleware/validateRequest.js";

const router = Router();

/**
 * POST /api/auth/login - Authenticate with email and password to receive a JWT.
 */
router.post("/login", requireBodyFields(["email", "password"]), login);

/**
 * GET /api/auth/developers - List available developers for incident assignment.
 */
router.get("/developers", verifyToken, listDevelopers);

export default router;

