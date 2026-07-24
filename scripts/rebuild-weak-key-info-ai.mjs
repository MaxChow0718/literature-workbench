import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const baseUrl = process.argv.find((arg) => arg.startsWith("--base-url="))?.slice("--base-url=".length) || process.env.WORKBENCH_URL || "http://127.0.0.1:3000";
const limit = Math.max(1, Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 10));
const timeoutMs = Math.max(20_000, Number(process.argv.find((arg) => arg.startsWith("--timeout="))?.split("=")[1] || 90_000));

const coreFields = [
  "researchTopic",
  "researchObject",
  "researchMethod",
  "mainArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
];

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function isPlaceholder(value) {
  const text = clean(value);
  return !text || /^(未识别|待确认|暂缺|暂无|未定位|不适用|unknown|null|undefined)$/i.test(text);
}

function badJudgment(value) {
  const text = clean(value);
  if (!text) return false;
  if (/感谢|致谢|鸣谢|作者简介|通讯作者|基金项目|参考文献|References|DOI[:：]|中国知网|CNKI/i.test(text)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(text)) return true;
  if (text.length > 240 && !/[。！？；.!?;]/.test(text.slice(0, 200))) return true;
  return false;
}

function weakScore(paper) {
  const missing = coreFields.filter((field) => isPlaceholder(paper[field]));
  const bad = coreFields.filter((field) => badJudgment(paper[field]));
  const noEvidence = (paper._count?.excerpts || 0) + (paper._count?.evidences || 0) + (paper._count?.evidenceLinks || 0) === 0;
  return missing.length * 10 + bad.length * 16 + (noEvidence ? 8 : 0);
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error(`timeout after ${timeoutMs}ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      researchTopic: true,
      researchObject: true,
      researchMethod: true,
      mainArguments: true,
      mainFindings: true,
      academicContribution: true,
      researchGaps: true,
      futureDirections: true,
      _count: { select: { excerpts: true, evidences: true, evidenceLinks: true } },
    },
  });

  const targets = papers
    .map((paper) => ({ paper, score: weakScore(paper) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const results = [];
  for (const { paper, score } of targets) {
    const label = clean(paper.title).slice(0, 90);
    try {
      const data = await fetchJson(`${baseUrl}/api/papers/${paper.id}/key-info`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const sources = data?.keyInfo?.sources || {};
      const suggestionCount = Object.values(sources).filter((source) => source?.suggestion).length;
      results.push({ id: paper.id, title: label, score, ok: true, suggestionCount });
      console.log(`OK ${label} suggestions=${suggestionCount}`);
    } catch (error) {
      results.push({ id: paper.id, title: label, score, ok: false, error: error instanceof Error ? error.message : String(error) });
      console.log(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(JSON.stringify({ total: targets.length, ok: results.filter((item) => item.ok).length, results }, null, 2));
  if (results.some((item) => !item.ok)) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
