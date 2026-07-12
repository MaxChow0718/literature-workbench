import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const dirArg = args.find((arg) => arg.startsWith("--dir="))?.slice("--dir=".length);
const urlArg = args.find((arg) => arg.startsWith("--url="))?.slice("--url=".length) || "http://localhost:3000";

if (!dirArg) {
  console.error("Usage: node scripts/import-core-pdfs.mjs --dir=<pdf-directory> [--url=http://localhost:3000]");
  process.exit(1);
}

const sourceDir = path.resolve(dirArg);
const files = (await readdir(sourceDir))
  .filter((file) => /\.pdf$/i.test(file))
  .filter((file) => !/sample-paper/i.test(file))
  .sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));

if (!files.length) {
  console.error(`No PDF files found in ${sourceDir}`);
  process.exit(1);
}

const results = [];

for (const file of files) {
  const filePath = path.join(sourceDir, file);
  const bytes = await readFile(filePath);
  const form = new FormData();
  form.append("files", new Blob([bytes], { type: "application/pdf" }), cleanUploadName(file));
  form.append("tags", "核心文献,自动解析,待复核");
  form.append("isCore", "true");
  form.append("autoOcr", "true");
  form.append("sourceType", "user_upload");

  const response = await fetch(`${urlArg.replace(/\/$/, "")}/api/papers`, {
    method: "POST",
    body: form,
  });
  const data = await response.json().catch(() => ({}));
  const processing = Array.isArray(data.processing) ? data.processing[0] : null;
  results.push({
    file,
    ok: response.ok,
    status: response.status,
    title: processing?.title || data.paper?.title,
    ocrStatus: processing?.ocrStatus || data.paper?.ocrStatus,
    textUsable: processing?.textQuality?.usable,
    qualityReason: processing?.textQuality?.reason,
    error: data.error || data.errors?.[0]?.error,
  });
  console.log(JSON.stringify(results.at(-1), null, 2));
}

const imported = results.filter((item) => item.ok).length;
console.log(
  JSON.stringify(
    {
      ok: imported > 0,
      sourceDir,
      total: files.length,
      imported,
      failed: results.length - imported,
    },
    null,
    2,
  ),
);

function cleanUploadName(fileName) {
  return fileName.replace(/^[0-9a-f-]{36}-/i, "");
}
