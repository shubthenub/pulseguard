import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/User.js";

/**
 * Seeds the demo accounts (Team Lead and Developers) if they do not yet exist.
 * This allows immediate 1-click demo login and multi-developer assignment.
 *
 * @returns {Promise<void>}
 */
async function seedDemoUsers() {
  const passwordHash = await bcrypt.hash("demo123", 10);

  const demoUsers = [
    {
      name: "Team Lead",
      email: "lead@pulseguard.dev",
      passwordHash,
      role: "lead",
    },
    {
      name: "Shashank",
      email: "dev@pulseguard.dev",
      passwordHash,
      role: "dev",
    },
    {
      name: "Aarav",
      email: "dev2@pulseguard.dev",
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
 * Connects to MongoDB using MONGO_URI and runs initial demo user seeding.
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

  await seedDemoUsers();
}

