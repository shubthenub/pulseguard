import jwt from "jsonwebtoken";

/**
 * Middleware that verifies the Bearer JWT in the Authorization header.
 * Attaches the decoded user payload ({ id, name, email, role }) to req.user.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {void}
 */
export function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  let token = "";

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  } else if (req.query && typeof req.query.token === "string") {
    // Allow query token for browser EventSource SSE connections.
    token = req.query.token.trim();
  }

  if (!token) {
    res.status(401).json({ error: "Authorization token is required" });
    return;
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    res.status(500).json({ error: "Server JWT configuration is missing" });
    return;
  }

  try {
    const decoded = jwt.verify(token, jwtSecret);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

/**
 * Middleware factory that restricts route access to users with a specific role.
 * Must be used after verifyToken.
 *
 * @param {string} role - Required role ("lead" or "dev").
 * @returns {import("express").RequestHandler}
 */
export function requireRole(role) {
  return function checkUserRole(req, res, next) {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    if (req.user.role !== role) {
      res.status(403).json({ error: `Requires ${role} role` });
      return;
    }

    next();
  };
}

