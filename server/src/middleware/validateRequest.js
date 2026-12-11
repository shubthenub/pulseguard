/**
 * Middleware factory that checks for required non-empty fields on req.body.
 * Returns HTTP 400 with a clear message listing any missing fields.
 *
 * @param {string[]} requiredFields - List of field names required in req.body.
 * @returns {import("express").RequestHandler}
 */
export function requireBodyFields(requiredFields) {
  return function validateBody(req, res, next) {
    const missingFields = [];

    for (const field of requiredFields) {
      const value = req.body ? req.body[field] : undefined;
      const isEmptyString = typeof value === "string" && value.trim() === "";
      if (value === undefined || value === null || isEmptyString) {
        missingFields.push(field);
      }
    }

    if (missingFields.length > 0) {
      res.status(400).json({
        error: `Missing required fields: ${missingFields.join(", ")}`,
      });
      return;
    }

    next();
  };
}

