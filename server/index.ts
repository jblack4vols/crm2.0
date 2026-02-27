import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { validateEnv } from "./middleware/envValidation";
import { globalErrorHandler } from "./middleware/errorHandler";

validateEnv();

const app = express();
app.set("trust proxy", 1);
const httpServer = createServer(app);

app.get("/health", (_req, res) => {
  res.status(200).send("OK");
});

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

let appReady = false;

app.use((req, res, next) => {
  if (!appReady && !req.path.startsWith("/health")) {
    return res.status(503).json({ message: "Server is starting up, please wait..." });
  }
  next();
});

const port = parseInt(process.env.PORT || "5000", 10);
httpServer.listen(
  {
    port,
    host: "0.0.0.0",
    ...(process.env.REPL_ID ? { reusePort: true } : {}),
  },
  () => {
    log(`serving on port ${port}`);

    (async () => {
      try {
        await registerRoutes(httpServer, app);

        app.use(globalErrorHandler as any);

        if (process.env.NODE_ENV === "production") {
          serveStatic(app);
        } else {
          const { setupVite } = await import("./vite");
          await setupVite(httpServer, app);
        }

        appReady = true;
        log("Application fully initialized");

        const { ensureSearchIndexes } = await import("./db");
        await ensureSearchIndexes().catch(err => console.error("Index error:", err));

        const { seed } = await import("./seed");
        await seed().catch(err => console.error("Seed error:", err));

        const { scheduleETL } = await import("./etl");
        scheduleETL();
      } catch (err) {
        console.error("Failed to initialize application:", err);
        process.exit(1);
      }
    })();
  },
);
