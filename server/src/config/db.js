import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import ErrorLog from "../models/ErrorLog.js";
import Project from "../models/Project.js";
import User from "../models/User.js";

/**
 * Seeds 2 Team Leads and 4 Developers idempotently so manual sign-in
 * and multi-tenant project/team demos work out of the box.
 *
 * @returns {Promise<void>}
 */
async function seedDemoUsers() {
  const passwordHash = await bcrypt.hash("demo123", 10);

  const demoUsers = [
    {
      name: "Lead One",
      email: "lead1@pulseguard.dev",
      passwordHash,
      role: "lead",
    },
    {
      name: "Lead Two",
      email: "lead2@pulseguard.dev",
      passwordHash,
      role: "lead",
    },
    {
      name: "Shashank",
      email: "dev1@pulseguard.dev",
      passwordHash,
      role: "dev",
    },
    {
      name: "Aarav",
      email: "dev2@pulseguard.dev",
      passwordHash,
      role: "dev",
    },
    {
      name: "Priya",
      email: "dev3@pulseguard.dev",
      passwordHash,
      role: "dev",
    },
    {
      name: "Rohan",
      email: "dev4@pulseguard.dev",
      passwordHash,
      role: "dev",
    },
  ];

  for (const user of demoUsers) {
    await User.updateOne(
      { email: user.email },
      { $setOnInsert: user },
      { upsert: true }
    );
  }
}

/**
 * Connects to MongoDB using MONGO_URI, syncs indexes, and seeds demo accounts.
 *
 * @returns {Promise<void>}
 */
export async function connectDatabase() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI environment variable is required");
  }

  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB");

  // Remove legacy error logs without projectId before syncing the project-scoped unique index.
  await ErrorLog.deleteMany({ projectId: { $exists: false } });
  await Promise.all([Project.syncIndexes(), ErrorLog.syncIndexes()]);
  await seedDemoUsers();
}
