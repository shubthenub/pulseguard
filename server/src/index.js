import "dotenv/config";
import cors from "cors";
import express from "express";
import { connectDatabase } from "./config/db.js";
import { connectRedis } from "./config/redis.js";
import { startProjectMonitor } from "./controllers/projectController.js";
import { errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/authRoutes.js";
import errorRoutes from "./routes/errorRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "pulseguard-server" });
});

app.use("/api/auth", authRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/errors", errorRoutes);

app.use(errorHandler);

/**
 * Connects to MongoDB and Redis, then starts the HTTP server.
 *
 * @returns {Promise<void>}
 */
async function startServer() {
  await connectDatabase();
  await connectRedis();
  startProjectMonitor();

  app.listen(PORT, () => {
    console.log(`PulseGuard server listening on port ${PORT}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start PulseGuard server:", error.message);
  process.exit(1);
});

