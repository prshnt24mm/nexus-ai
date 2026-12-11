import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import healthHandler from "./api/health.js";
import extractDocumentHandler from "./api/extract-document.js";
import embedHandler from "./api/embed.js";
import ragGenerateHandler from "./api/rag/generate.js";
import ragStreamHandler from "./api/rag/stream.js";
import studyGenerateHandler from "./api/study/generate.js";
import { buildProjectZipBuffer, getExportManifest } from "./server/zipExport.js";

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "14mb" }));

  // Local dev mounts the exact same Vercel Serverless Function handlers
  app.all("/api/health", (req, res) => healthHandler(req, res));
  app.all("/api/extract-document", (req, res) => void extractDocumentHandler(req, res));
  app.all("/api/embed", (req, res) => void embedHandler(req, res));
  app.all("/api/rag/generate", (req, res) => void ragGenerateHandler(req, res));
  app.all("/api/rag/stream", (req, res) => void ragStreamHandler(req, res));
  app.all("/api/study/generate", (req, res) => void studyGenerateHandler(req, res));

  // Project Export Manifest & Complete VS Code ZIP (nexus-ai-final.zip)
  app.get("/api/export/manifest", (_req, res) => {
    try {
      res.json(getExportManifest());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to build export manifest.",
      });
    }
  });

  app.get("/api/export/zip", async (_req, res) => {
    try {
      const buffer = await buildProjectZipBuffer();
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="nexus-ai-final.zip"');
      res.setHeader("Content-Length", String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to export nexus-ai-final.zip.",
      });
    }
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("/{*splat}", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NEXUS AI local server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start NEXUS AI server:", err);
  process.exit(1);
});
