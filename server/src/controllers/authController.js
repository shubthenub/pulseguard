import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";

/**
 * Authenticates a user by email and password and returns a signed JWT.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function login(req, res, next) {
  try {
    const email = String(req.body.email).toLowerCase().trim();
    const password = String(req.body.password);

    const user = await User.findOne({ email }).select("name email passwordHash role");
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      res.status(500).json({ error: "Server JWT configuration is missing" });
      return;
    }

    const payload = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    };

    const token = jwt.sign(payload, jwtSecret, { expiresIn: "12h" });

    console.info("User logged in", { userId: payload.id, action: "login" });
    res.json({ token, user: payload });
  } catch (error) {
    next(error);
  }
}

/**
 * Lists developer accounts so Team Leads can select an assignee in the UI.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function listDevelopers(req, res, next) {
  try {
    const developers = await User.find({ role: "dev" })
      .select("name email role")
      .sort({ name: 1 })
      .lean();

    res.json({ items: developers });
  } catch (error) {
    next(error);
  }
}

