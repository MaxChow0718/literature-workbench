import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const fields = [
  "researchTopic",
  "researchObject",
  "researchRegion",
  "dataSources",
  "researchMethods",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "relevanceToUser",
];

function clean(value, max = 1000) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalize(value) {
  return clean(value)
    .replace(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-\s_]/g, "")
    .toLowerCase();
}

function parseJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

function paperValue(paper, field) {
  if (field === "researchMethods") return paper.researchMethod;
  return paper[field];
}

function looksLikeSourcePaste(source) {
  const suggestion = clean(source?.suggestion || source?.provisionalSuggestion);
  const sourceText = clean(source?.sourceText);
  if (!suggestion || !sourceText) return false;
  const left = normalize(suggestion);
  const right = normalize(sourceText);
  if (left.length < 20 || right.length < 20) return false;
  if (left === right) return true;
  return right.includes(left.slice(0, Math.min(left.length, 90)));
}

function looksUntranslatedEnglish(value) {
  const text = clean(value);
  return text.length >= 40 && !/[\u4e00-\u9fff]/.test(text) && /[A-Za-z]{4,}/.test(text);
}

function chineseDataSourceFromEvidence(value, sourceText) {
  const source = clean(sourceText, 500);
  if (/中国家庭金融调查|CHFS/i.test(source)) return "中国家庭金融调查 CHFS";
  if (/中国家庭追踪调查|CFPS/i.test(source)) return "中国家庭追踪调查 CFPS";
  if (/省级面板|province-level panel|省份.*面板/i.test(source)) return "中国省级面板数据";
  if (/实地调研|半结构化访谈|案例合作社|访谈法|调研法/.test(source)) return "实地调研与半结构化访谈";
  if (/问卷|调查数据/.test(source)) return "问卷调查数据";
  return clean(value, 160);
}

function buildSyncedSource(source, field, value) {
  const next = { ...(source || {}) };
  next.field = field;
  next.suggestion = clean(value, 420);
  next.provisionalSuggestion = "";
  next.provisionalReason = "";
  next.provisionalAction = "";
  next.plainExplanation = `已采用的学术判断：${clean(value, 220)}。下方原文线索只用于回到 PDF 核对，不再把原文句子当作 AI 结论。`;
  next.reason = "正式字段已有学术判断，系统已把来源区同步为“判断 + 原文线索”。";
  next.suggestionType = "reviewable_evidence_judgment";
  next.reviewStatus = next.reviewStatus === "adopted" ? "adopted" : "ready_for_review";
  next.nextAction = "正式写作前回到原文线索核对语境、页码和引用格式。";
  next.confidence = Math.min(Math.max(Number(next.confidence || 0.66), 0.66), 0.86);
  next.evidenceConfidence = Math.min(Math.max(Number(next.evidenceConfidence ?? next.confidence ?? 0.66), 0.66), 0.86);
  next.quality = next.evidenceConfidence >= 0.75 ? "可复核" : "需复核";
  next.evidenceQuality = next.sourceText ? "原文线索，需核对语境" : "缺少可定位原文证据";
  return next;
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const changes = [];

  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions[0];
    if (!extraction?.resultJson) continue;
    const payload = parseJson(extraction.resultJson);
    const sources = payload.sources || {};
    const paperUpdates = {};
    let changed = false;
    const fieldChanges = [];

    for (const field of fields) {
      const source = sources[field];
      let value = clean(paperValue(paper, field));
      if (!value && !source) continue;

      if (field === "dataSources" && looksUntranslatedEnglish(value)) {
        const translated = chineseDataSourceFromEvidence(value, source?.sourceText);
        if (translated && translated !== value) {
          paperUpdates.dataSources = translated;
          value = translated;
          fieldChanges.push({ field, action: "translate_data_source", value: translated });
        }
      }

      if (value && source && (looksLikeSourcePaste(source) || looksUntranslatedEnglish(source.suggestion))) {
        sources[field] = buildSyncedSource(source, field, value);
        changed = true;
        fieldChanges.push({ field, action: "sync_source_to_judgment", value });
      }
    }

    if (changed || Object.keys(paperUpdates).length) {
      changes.push({
        id: paper.id,
        title: paper.title,
        updates: paperUpdates,
        fields: fieldChanges,
      });
      if (shouldFix) {
        await prisma.$transaction(async (tx) => {
          if (Object.keys(paperUpdates).length) await tx.paper.update({ where: { id: paper.id }, data: paperUpdates });
          if (changed) await tx.keyInfoExtraction.update({ where: { id: extraction.id }, data: { resultJson: JSON.stringify({ ...payload, sources }) } });
        });
      }
    }
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "dry-run", changeCount: changes.length, changes: changes.slice(0, 30) }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
