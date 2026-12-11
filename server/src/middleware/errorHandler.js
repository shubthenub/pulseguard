/**
 * Centralized Express error-handling middleware.
 * Formats Mongoose validation/cast errors cleanly and avoids leaking stack traces in production.
 *
 * @param {Error} err
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {void}
 */
export function errorHandler(err, req, res, next) {
  if (err.name === "CastError") {
    res.status(400).json({ error: "Invalid resource identifier" });
    return;
  }

  if (err.name === "ValidationError") {
    res.status(400).json({ error: err.message });
    return;
  }

  const statusCode = err.statusCode || 500;
  const message = err.message || "Internal server error";

  console.error("Unhandled request error:", {
    method: req.method,
    path: req.originalUrl,
    statusCode,
    message,
  });

  res.status(statusCode).json({ error: message });
}

