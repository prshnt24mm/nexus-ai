import fs from "fs";
import path from "path";
import JSZip from "jszip";
import type { ExportManifest } from "../src/types/nexus.js";

const ROOT_DIR = path.resolve(process.cwd());

const EXCLUDED_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  ".firebase",
  ".vercel",
  "coverage",
  ".aistudio",
  "data",
  "functions",
]);

const EXCLUDED_PATH_PREFIXES = ["public/assets/aistudio"];

const EXCLUDED_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  "firebase-applet-config.json",
  "package-lock.json",
  "bun.lock",
]);

export function isSafeToExport(relPosix: string): boolean {
  const base = path.posix.basename(relPosix);
  if (EXCLUDED_FILES.has(base)) return false;
  if (base.startsWith(".env") && base !== ".env.example") return false;
  if (base.endsWith(".log") || base.endsWith(".zip")) return false;
  for (const prefix of EXCLUDED_PATH_PREFIXES) {
    if (relPosix === prefix || relPosix.startsWith(`${prefix}/`)) return false;
  }
  return true;
}

function categorize(relPosix: string): string {
  if (relPosix.startsWith("api/")) return "Vercel Serverless API";
  if (relPosix.startsWith("src/")) return "Frontend (React + TS)";
  if (relPosix.startsWith("server/") || relPosix === "server.ts") return "Local Dev Server";
  if (relPosix.startsWith("tests/")) return "Automated Tests";
  if (relPosix.startsWith("scripts/")) return "Setup & Build Scripts";
  return "Config & Documentation";
}

function walkProject(
  dirAbs: string,
  baseRel = ""
): Array<{ abs: string; rel: string; size: number }> {
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  const results: Array<{ abs: string; rel: string; size: number }> = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      const nextRel = baseRel ? `${baseRel}/${entry.name}` : entry.name;
      if (!isSafeToExport(nextRel)) continue;
      results.push(...walkProject(path.join(dirAbs, entry.name), nextRel));
    } else if (entry.isFile()) {
      const rel = baseRel ? `${baseRel}/${entry.name}` : entry.name;
      if (!isSafeToExport(rel)) continue;
      const abs = path.resolve(dirAbs, entry.name);
      if (!abs.startsWith(ROOT_DIR + path.sep) && abs !== ROOT_DIR) continue;
      const stat = fs.statSync(abs);
      results.push({ abs, rel, size: stat.size });
    }
  }
  return results;
}

export function getExportManifest(): ExportManifest {
  const files = walkProject(ROOT_DIR).sort((a, b) => a.rel.localeCompare(b.rel));
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  return {
    fileCount: files.length,
    totalBytes,
    files: files.map((f) => ({
      path: `nexus-ai/${f.rel}`,
      sizeBytes: f.size,
      category: categorize(f.rel),
    })),
  };
}

export async function buildProjectZipBuffer(): Promise<Buffer> {
  const zip = new JSZip();
  const rootFolder = zip.folder("nexus-ai");
  if (!rootFolder) {
    throw new Error("Could not initialize ZIP archive.");
  }

  const files = walkProject(ROOT_DIR);
  for (const file of files) {
    const data = fs.readFileSync(file.abs);
    rootFolder.file(file.rel, data);
  }

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}
