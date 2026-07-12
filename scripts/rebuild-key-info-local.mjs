import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const baseUrl = process.env.WORKBENCH_URL || "http://127.0.0.1:3000";
const concurrency = Math.max(1, Number(process.argv.find((arg) => arg.startsWith("--concurrency="))?.split("=")[1] || 3));
const timeoutMs = Math.max(5_000, Number(process.argv.find((arg) => arg.startsWith("--timeout="))?.split("=")[1] || 45_000));
const limit = Math.max(0, Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 0));
const onlyMissingActive = process.argv.includes("--missing-active");

function hasStructuredKeyInfo(paper) {
  return (paper.keyInfoExtractions || []).some((item) => {
    if (["superseded", "rejected"].includes(item.status)) return false;
    try {
      const parsed = JSON.parse(item.resultJson || "{}");
      return Boolean(parsed.sources && parsed.sourcePolicy);
    } catch {
      return false;
    }
  });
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

async function worker(queue, results, index) {
  while (queue.length) {
    const paper = queue.shift();
    if (!paper) return;
    const label = `${paper.title || paper.id}`.slice(0, 80);
    try {
      const payload = await fetchJson(`${baseUrl}/api/papers/${paper.id}/key-info`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localOnly: true }),
      });
      const suggestionCount = Object.values(payload.keyInfo?.sources || {}).filter((source) => source?.suggestion).length;
      results.ok += 1;
      console.log(`[${index}] OK ${results.ok + results.failed}/${results.total} ${label} - suggestions ${suggestionCount}`);
    } catch (error) {
      results.failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      results.failures.push({ id: paper.id, title: paper.title || paper.id, error: message });
      console.log(`[${index}] FAIL ${results.ok + results.failed}/${results.total} ${label} - ${message}`);
    }
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      keyInfoExtractions: {
        select: { status: true, resultJson: true },
        orderBy: { createdAt: "desc" },
        take: 3,
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  const candidates = onlyMissingActive ? papers.filter((paper) => !hasStructuredKeyInfo(paper)) : papers;
  const targets = limit ? candidates.slice(0, limit) : candidates;
  const results = { total: targets.length, ok: 0, failed: 0, failures: [] };
  console.log(`Rebuilding local key-info for ${targets.length}/${papers.length} papers via ${baseUrl}.`);
  const queue = [...targets];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, (_, index) => worker(queue, results, index + 1)));
  console.log(JSON.stringify(results, null, 2));
  if (results.failed) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
