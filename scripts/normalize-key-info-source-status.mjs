import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const maxPapers = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 300);

function clean(value, max = 1200) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function isPlaceholderSource(value) {
  const text = clean(value);
  return (
    !text ||
    /^没有找到可直接定位的原文证据/.test(text) ||
    /^请回到\s*PDF/.test(text) ||
    /^待补证据/.test(text) ||
    /^暂无稳定/.test(text)
  );
}

function isBadSourceText(value) {
  const text = clean(value);
  if (!text) return false;
  if (isPlaceholderSource(text)) return true;
  if (/锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|https?:\s*\/\s*\/|www\.|www\s*\.|ISSN|E-mail|通信作者|作者简介|基金项目|收稿日期|中图分类号|文献标识码/.test(text)) return true;
  if (/^(DOI|CNKI|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|References|Keywords?|Abstract)[:：\s]/i.test(text)) return true;
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(text)) return true;
  if (/公式如下|模型如下|模型、变量与数据|表\s*\d|图\s*\d|数据来源[:：]|指标人均|变量与数据|传导机制及作用路径|随机边界模型|Stochastic Frontier|Theil index|Yi\s*=|式\s*\(\d+\)|式中|评价指标|熵值/.test(text)) return true;
  const digitRatio = (text.match(/\d/g) || []).length / Math.max(text.length, 1);
  if (text.length > 60 && digitRatio > 0.42) return true;
  if (text.length > 140 && /[\u7684\u548c\u4e0e\u53ca\u5728\u4e3a\u5bf9\u4ee5\u5c06\u628a]$/.test(text)) return true;
  return false;
}

function normalizeSourceText(value) {
  return clean(value)
    .replace(/^[\]\)）】、,，.。;；:\s]+/, "")
    .replace(/^(和|与|及|并且|同时|因此|此外|另外|其次|最后)[,，、\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeSource(source) {
  let changed = false;
  const next = { ...source };
  const suggestion = clean(next.suggestion || next.provisionalSuggestion || "");
  const normalizedSource = normalizeSourceText(next.sourceText);
  if (normalizedSource && normalizedSource !== clean(next.sourceText)) {
    next.sourceText = normalizedSource;
    changed = true;
  }
  const sourceSection = clean(next.sourceSection);
  const sourceLength = clean(next.sourceText).length;
  const badSource =
    isBadSourceText(next.sourceText) ||
    ((sourceSection === "\u5f85\u8865\u8bc1\u636e" || sourceSection === "待补证据") && sourceLength > 360);

  if (suggestion && (next.reviewStatus === "blocked" || next.suggestionType === "no_safe_suggestion")) {
    next.reviewStatus = "needs_human_review";
    next.suggestionType = "reviewable_evidence_judgment";
    next.quality = "待复核建议";
    next.reason = next.reason || "系统已有候选判断，但需要人工核对证据后才能进入正式字段。";
    next.nextAction = next.nextAction || "先核对原文证据；若缺证据，点“需补证据”而不是直接采用。";
    next.suggestionConfidence = Math.max(Number(next.suggestionConfidence || 0), 0.58);
    changed = true;
  }

  if (suggestion && !next.suggestion && next.provisionalSuggestion) {
    next.suggestion = suggestion;
    next.provisionalSuggestion = "";
    next.provisionalReason = "";
    next.provisionalAction = "";
    changed = true;
  }

  if (badSource) {
    next.sourceText = "";
    next.sourceSection = "待补证据";
    next.evidenceQuality = "缺少可定位原文证据";
    next.evidenceConfidence = 0.32;
    next.diagnostic = "当前没有稳定原文来源句。系统保留候选判断，但不会把它视为已核验结论。";
    next.nextAction = "请在阅读页选中摘要、方法、结果或结论中的关键句并保存为摘录。";
    changed = true;
  }

  return { source: next, changed };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: { keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ updatedAt: "desc" }],
    take: maxPapers,
  });

  const changed = [];
  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions?.[0];
    if (!extraction) continue;
    const parsed = parseJson(extraction.resultJson);
    if (!parsed.sources || typeof parsed.sources !== "object") continue;

    const paperData = {};
    const fields = [];
    if (clean(paper.researchMethod) === "问卷/调查研究") {
      paperData.researchMethod = "问卷调查分析";
    }

    for (const [field, source] of Object.entries(parsed.sources)) {
      if (!source || typeof source !== "object") continue;
      const result = sanitizeSource(source);
      if (!result.changed) continue;
      parsed.sources[field] = result.source;
      fields.push(field);
    }

    if (!fields.length && !Object.keys(paperData).length) continue;
    parsed.sourcePolicy =
      "AI建议必须区分学术判断、中文解释、可写入位置和原文证据；缺少证据时提示用户补证据，不自动编造。";
    if (!dryRun) {
      if (Object.keys(paperData).length) await prisma.paper.update({ where: { id: paper.id }, data: paperData });
      await prisma.keyInfoExtraction.update({ where: { id: extraction.id }, data: { resultJson: JSON.stringify(parsed) } });
    }
    changed.push({ id: paper.id, title: paper.title, fields, updatedPaperFields: Object.keys(paperData) });
  }

  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "fix", changedCount: changed.length, changed: changed.slice(0, 80) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
