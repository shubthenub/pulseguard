import mongoose from "mongoose";

/**
 * Mongoose schema representing a grouped API fault incident belonging to a Project.
 * Incoming errors are deduplicated by projectId, endpoint, statusCode, and errorSignature.
 */
const errorLogSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    endpoint: {
      type: String,
      required: true,
      trim: true,
    },
    method: {
      type: String,
      default: "GET",
      uppercase: true,
      trim: true,
    },
    statusCode: {
      type: Number,
      required: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    stackTrace: {
      type: String,
      default: "",
    },
    errorSignature: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["open", "investigating", "resolved"],
      default: "open",
    },
    occurrenceCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    isRegression: {
      type: Boolean,
      default: false,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    testCaseRef: {
      type: String,
      default: "",
      trim: true,
    },
    resolutionNote: {
      type: String,
      default: "",
      trim: true,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for fast per-project deduplication lookup on ingestion.
errorLogSchema.index(
  { projectId: 1, endpoint: 1, statusCode: 1, errorSignature: 1 },
  { unique: true }
);

// Index for default list sorting by most recently seen incident.
errorLogSchema.index({ lastSeenAt: -1 });

const ErrorLog = mongoose.model("ErrorLog", errorLogSchema);

export default ErrorLog;
