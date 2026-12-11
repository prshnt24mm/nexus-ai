/**
 * Generates nexus-ai-final.zip in the workspace root using the exact same
 * allow/exclude rules as /api/export/zip (zero node_modules, zero .env secrets).
 * Run with: npm run build:zip
 */
import fs from "fs";
import path from "path";
import { buildProjectZipBuffer, getExportManifest } from "../server/zipExport.js";

async function main() {
  const rootDir = process.cwd();
  const outputPath = path.join(rootDir, "nexus-ai-final.zip");

  const manifest = getExportManifest();
  const buffer = await buildProjectZipBuffer();

  fs.writeFileSync(outputPath, buffer);

  const kb = (buffer.length / 1024).toFixed(1);
  console.log(`Created ${outputPath}`);
  console.log(`Included ${manifest.fileCount} files (${kb} KB compressed).`);
}

main().catch((err) => {
  console.error("Failed to build nexus-ai-final.zip:", err);
  process.exit(1);
});
