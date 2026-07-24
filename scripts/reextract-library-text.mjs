import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";
const concurrency = Math.max(1, Number(readOption("--concurrency", "3")));
const timeoutMs = Math.max(30_000, Number(readOption("--timeout", "180000")));
const limit = Math.max(0, Number(readOption("--limit", "0")));
const offset = Math.max(0, Number(readOption("--offset", "0")));

function readOption(name, fallback) {
  const value = process.argv.find((argument) => argument.startsWith(`${name}=`));
  return value ? value.slice(name.length + 1) : fallback;
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error(`request timed out after ${timeoutMs}ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function worker(queue, result, workerIndex) {
  while (queue.length) {
    const paper = queue.shift();
    if (!paper) return;

    result.started += 1;
    const sequence = result.started;
    const label = String(paper.title || paper.fileName || paper.id).slice(0, 72);
    try {
      const payload = await fetchJson(`${baseUrl}/api/papers/${paper.id}/extract-text`, {
        method: "POST",
      });
      const method = payload.extracted?.extraction?.method || "unknown";
      const preserved = !payload.quality?.usable && Boolean(paper.extractedText || paper.pdfText);
      result.ok += 1;
      result.pages += Number(payload.pageCount || 0);
      result.characters += Number(payload.textLength || 0);
      if (preserved) result.preserved += 1;
      console.log(
        `[${workerIndex}] OK ${sequence}/${result.total} ${label} | ${method} | ${payload.pageCount || 0} pages | ${payload.textLength || 0} chars${preserved ? " | old text preserved" : ""}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.failed += 1;
      result.failures.push({ id: paper.id, title: paper.title || paper.fileName || paper.id, error: message });
      console.log(`[${workerIndex}] FAIL ${sequence}/${result.total} ${label} | ${message}`);
    }
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    where: { storageKey: { not: null } },
    select: {
      id: true,
      title: true,
      fileName: true,
      extractedText: true,
      pdfText: true,
    },
    orderBy: { createdAt: "asc" },
  });
  const remaining = papers.slice(offset);
  const targets = limit ? remaining.slice(0, limit) : remaining;
  const result = {
    total: targets.length,
    started: 0,
    ok: 0,
    failed: 0,
    preserved: 0,
    pages: 0,
    characters: 0,
    failures: [],
  };

  console.log(`Reextracting ${targets.length}/${papers.length} local PDFs from offset ${offset} via ${baseUrl} with concurrency ${concurrency}.`);
  const queue = [...targets];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, (_, index) => worker(queue, result, index + 1)),
  );
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
