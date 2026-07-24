import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  assessReadableTextIntegrity,
  assessTextQuality,
  cleanExtractedText,
  cleanReadablePageText,
  extractMetadataFromText,
} from "../src/lib/text-quality.ts";

const execFileAsync = promisify(execFile);
const pdfPath = process.argv[2];
const previewTerm = process.argv.find((argument) => argument.startsWith("--preview="))?.slice("--preview=".length);
if (!pdfPath) throw new Error("Usage: node scripts/benchmark-text-cleaning.mjs <pdf-path>");

const tempDir = await mkdtemp(path.join(tmpdir(), "lw-text-benchmark-"));
const outputPath = path.join(tempDir, "raw.txt");

function timed(label, operation) {
  const started = performance.now();
  const result = operation();
  console.log(`${label}: ${(performance.now() - started).toFixed(1)}ms`);
  return result;
}

try {
  console.log("stage: pdftotext");
  await execFileAsync(process.env.PDFTOTEXT_PATH || "pdftotext", ["-raw", "-enc", "UTF-8", path.resolve(pdfPath), outputPath], {
    timeout: 45_000,
    windowsHide: true,
  });
  const raw = await readFile(outputPath, "utf8");
  const pages = raw.split(/\f/g).filter((page) => page.trim().length > 0);
  console.log(`stage: ${pages.length} pages, ${raw.length} raw characters`);
  if (previewTerm) {
    const rawPreviewIndex = raw.indexOf(previewTerm);
    console.log(`raw preview: ${rawPreviewIndex >= 0 ? JSON.stringify(raw.slice(Math.max(0, rawPreviewIndex - 80), rawPreviewIndex + 280)) : "not found"}`);
  }

  const cleanedPages = pages.map((page, index) => timed(`page ${index + 1}`, () => cleanReadablePageText(page)));
  const joined = cleanedPages.join("\n\n");
  if (previewTerm) {
    const previewIndex = joined.indexOf(previewTerm);
    console.log(`preview (${previewTerm}): ${previewIndex >= 0 ? joined.slice(Math.max(0, previewIndex - 100), previewIndex + 500) : "not found"}`);
  }
  const cleaned = timed("cleanExtractedText", () => cleanExtractedText(joined));
  timed("assessReadableTextIntegrity", () => assessReadableTextIntegrity(cleaned));
  const quality = timed("assessTextQuality", () => assessTextQuality(cleaned));
  const metadata = timed("extractMetadataFromText", () => extractMetadataFromText(cleaned, path.basename(pdfPath)));
  console.log(JSON.stringify({ cleanedLength: cleaned.length, quality, metadata }, null, 2));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
