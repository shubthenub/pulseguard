import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { findAccessibleProject } from "./projectController.js";
import ErrorLog from "../models/ErrorLog.js";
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
 * Lists ONLY the developers added to the specified projectId, along with each
 * developer's active ("investigating") incident count in that project.
 *
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 * @returns {Promise<void>}
 */
export async function listDevelopers(req, res, next) {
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

    if (!project.members || project.members.length === 0) {
      res.json({ items: [] });
      return;
    }

    const [developers, activeCounts] = await Promise.all([
      User.find({ _id: { $in: project.members }, role: "dev" })
        .select("name email role")
        .sort({ name: 1 })
        .lean(),
      ErrorLog.aggregate([
        {
          $match: {
            projectId: new mongoose.Types.ObjectId(projectId),
            status: "investigating",
            assignedTo: { $ne: null },
          },
        },
        { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
      ]),
    ]);

    const countByDevId = new Map();
    for (const entry of activeCounts) {
      countByDevId.set(entry._id.toString(), entry.count);
    }

    const items = developers.map((dev) => ({
      ...dev,
      activeCount: countByDevId.get(dev._id.toString()) || 0,
    }));

    res.json({ items });
  } catch (error) {
    next(error);
  }
}
