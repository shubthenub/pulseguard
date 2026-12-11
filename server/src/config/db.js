import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/User.js";

/**
 * Seeds the two demo accounts (Team Lead and Developer) if the users collection is empty.
 * This allows immediate 1-click demo login on a fresh database.
 *
 * @returns {Promise<void>}
 */
async function seedDemoUsers() {
  const existingCount = await User.countDocuments();
  if (existingCount > 0) {
    return;
  }

  const passwordHash = await bcrypt.hash("demo123", 10);

  await User.insertMany([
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
  ]);

  console.log("Seeded demo users: lead@pulseguard.dev and dev@pulseguard.dev");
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

