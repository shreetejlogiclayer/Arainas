import express from "express";
import cors from "cors";
import session from "express-session";
import { PrismaClient } from "@prisma/client";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { PrismaSessionStore } from "./services/prismaSessionStore.js";

const execFileAsync = promisify(execFile);

if (process.env.NODE_ENV !== "production") {
  const { default: dotenv } = await import("dotenv");
  dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });
}

const [
  { default: authRoutes },
  { default: orderRoutes },
  { default: adminRoutes },
  { default: contactRoutes },
  { ensureDefaultOrderCatalog },
] = await Promise.all([
  import("./routes/auth.js"),
  import("./routes/orders.js"),
  import("./routes/admin.js"),
  import("./routes/contact.js"),
  import("./services/orderService.js"),
]);

export const app = express();
const prisma = new PrismaClient();
const NODE_ENV = process.env.NODE_ENV || "development";
const frontendDistPath = fileURLToPath(new URL("../../dist/", import.meta.url));
const frontendIndexPath = path.join(frontendDistPath, "index.html");
let databaseReady = false;
let shutdownRequested = false;
let databaseRetryTimer;
let signalDatabaseReady;
const databaseReadyPromise = new Promise((resolve) => {
  signalDatabaseReady = resolve;
});

const waitForDatabaseReady = async (timeoutMs) => {
  if (databaseReady) return true;
  let timeoutId;
  const ready = await Promise.race([
    databaseReadyPromise.then(() => true),
    new Promise((resolve) => {
      timeoutId = setTimeout(() => resolve(false), timeoutMs);
    }),
  ]);
  clearTimeout(timeoutId);
  return ready;
};

const applyPrismaMigrations = async () => {
  const prismaCliPath = fileURLToPath(
    new URL("../node_modules/prisma/build/index.js", import.meta.url),
  );
  const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
  const { stdout = "", stderr = "" } = await execFileAsync(
    process.execPath,
    [prismaCliPath, "migrate", "deploy"],
    { cwd: serverDirectory, env: process.env, encoding: "utf8" },
  );

  if (stdout.trim()) console.log(stdout.trim());
  if (stderr.trim()) console.warn(stderr.trim());
};

if (NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// ==================== MIDDLEWARE ====================

// Body Parser
app.use("/api/orders", express.json({ limit: "7mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS Configuration
app.use(
  cors({
    origin: [
      process.env.FRONTEND_URL || "http://localhost:5173",
      process.env.ADMIN_DASHBOARD_ORIGIN || "https://adminportal.arainas.com",
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

// Session Configuration
app.use(
  session({
    secret:
      process.env.SESSION_SECRET || "your-session-secret-change-in-production",
    ...(NODE_ENV === "production" && {
      store: new PrismaSessionStore(prisma),
    }),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: NODE_ENV === "production", // HTTPS only in production
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  }),
);

// ==================== ROUTES ====================

// Health Check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/api/health", (req, res) => {
  res.status(200).json({ ok: true });
});

// API Version
app.get("/api/version", (req, res) => {
  res.json({
    version: "1.0.0",
    environment: NODE_ENV,
  });
});

app.get("/api/ready", (_req, res) => {
  res.status(databaseReady ? 200 : 503).json({
    status: databaseReady ? "ready" : "starting",
  });
});

app.use(
  ["/api/auth", "/api/orders", "/api/admin", "/api/contact"],
  async (req, res, next) => {
    if (databaseReady) return next();
    const isPayuCallback =
      req.baseUrl === "/api/orders" &&
      req.path.replace(/\/$/, "") === "/payu/callback" &&
      ["GET", "POST"].includes(req.method);
    if (isPayuCallback && (await waitForDatabaseReady(60_000))) {
      return next();
    }
    return res.status(503).json({
      error: {
        status: 503,
        message: "The service is starting. Please try again shortly.",
      },
    });
  },
);

// import profileRoutes from './routes/profile.js';
// import orderRoutes from './routes/orders.js';
// import referralRoutes from './routes/referrals.js';
// import couponRoutes from './routes/coupons.js';

// Use routes
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/contact", contactRoutes);
// app.use('/api/profile', profileRoutes);
// app.use('/api/orders', orderRoutes);
// app.use('/api/referrals', referralRoutes);
// app.use('/api/coupons', couponRoutes);

if (NODE_ENV === "production") {
  app.use(express.static(frontendDistPath));
  app.get("*", (req, res, next) => {
    if (
      req.path === "/api" ||
      req.path.startsWith("/api/") ||
      !req.accepts("html")
    ) {
      return next();
    }
    res.sendFile(frontendIndexPath, (error) => {
      if (error) next(error);
    });
  });
}

// ==================== ERROR HANDLING ====================

app.use((err, _req, res, _next) => {
  console.error("Error:", err);

  const status =
    Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599
      ? err.status
      : 500;
  const message =
    status >= 500
      ? "We’re having trouble completing this right now. Please try again shortly."
      : err?.type === "entity.parse.failed"
        ? "We couldn’t read that request. Check the information and try again."
        : err?.type === "entity.too.large"
          ? "That file is too large. Choose a smaller file and try again."
          : err?.message || "We couldn’t complete that request. Please try again.";

  res.status(status).json({
    error: {
      status,
      message,
    },
  });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    error: {
      status: 404,
      message: "Route not found",
    },
  });
});

// ==================== SERVER STARTUP ====================

let httpServer;

export const initializeDatabase = async () => {
  try {
    if (NODE_ENV === "production") {
      for (const name of ["SESSION_SECRET", "JWT_SECRET"]) {
        if (!process.env[name] || process.env[name].length < 32) {
          throw new Error(`${name} must be set to a secret of at least 32 characters in production.`);
        }
      }
    }
    await applyPrismaMigrations();
    await prisma.$connect();
    await ensureDefaultOrderCatalog();
    databaseReady = true;
    signalDatabaseReady();
    console.log("✓ Database connected");
    console.log("✓ Database initialization complete");
  } catch (error) {
    console.error("Database initialization failed; retrying in 10 seconds:", error);
    if (!shutdownRequested) {
      databaseRetryTimer = setTimeout(initializeDatabase, 10_000);
      databaseRetryTimer.unref();
    }
  }
};

export const startServer = (portValue) => {
  const PORT = Number(portValue);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("Hostinger PORT variable is missing or invalid");
  }

  httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on port ${PORT}`);
    console.log(`
╔══════════════════════════════════════════════════════════╗
║  🚀 ARAINA Backend Server                                 ║
║━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━║
║  Environment: ${NODE_ENV.padEnd(35)} ║
║  Port: ${PORT.toString().padEnd(45)} ║
║  API URL: /api                                             ║
║━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━║
║  ✓ HTTP server accepting requests                        ║
╚══════════════════════════════════════════════════════════╝
      `);
    void initializeDatabase();
  });
};

export const registerHttpServer = (server) => {
  httpServer = server;
};

const shutdown = async () => {
  shutdownRequested = true;
  if (databaseRetryTimer) clearTimeout(databaseRetryTimer);
  console.log("\nShutting down gracefully...");
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await prisma.$disconnect();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer(process.env.PORT);
}
