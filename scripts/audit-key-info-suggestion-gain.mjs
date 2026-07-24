import { PrismaClient } from "@prisma/client";
import { isKeyInfoSuggestionImprovement } from "../src/lib/key-info-suggestion-quality.mjs";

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
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
];

const paperFieldMap = { researchMethods: "researchMethod" };

async function main() {
  const extractions = await prisma.keyInfoExtraction.findMany({
    where: { status: { in: ["pending", "needs_review"] } },
    include: { paper: true },
    orderBy: { createdAt: "desc" },
  });

  const reports = extractions.map((extraction) => inspectExtraction(extraction));
  const stale = reports.filter((item) => item.actionableFields.length === 0);
  const useful = reports.filter((item) => item.actionableFields.length > 0);

  if (shouldFix && stale.length) {
    await prisma.$transaction(async (tx) => {
      await tx.keyInfoExtraction.updateMany({
        where: { id: { in: stale.map((item) => item.extractionId) } },
        data: { status: "superseded" },
      });
      await tx.aiSuggestion.updateMany({
        where: {
          paperId: { in: stale.map((item) => item.paperId) },
          type: "key_info_extraction",
          status: "pending",
        },
        data: { status: "superseded" },
      });
    });
  }

  console.log(JSON.stringify({
    mode: shouldFix ? "fix" : "audit",
    openExtractions: reports.length,
    actionableExtractions: useful.length,
    staleExtractions: stale.length,
    actionableFields: useful.reduce((sum, item) => sum + item.actionableFields.length, 0),
    staleExamples: stale.slice(0, 12).map((item) => ({ title: item.title, extractionId: item.extractionId })),
    usefulExamples: useful.slice(0, 12).map((item) => ({ title: item.title, fields: item.actionableFields })),
  }, null, 2));
}

function inspectExtraction(extraction) {
  const parsed = safeJson(extraction.resultJson);
  const actionableFields = fields.filter((field) => {
    const source = parsed?.sources?.[field];
    const suggestion = clean(source?.suggestion ?? parsed?.[field]);
    if (!isSourceAdoptable(field, suggestion, source)) return false;
    const official = clean(extraction.paper[paperFieldMap[field] ?? field]);
    return isKeyInfoSuggestionImprovement(field, official, suggestion, {
      evidenceConfidence: source?.evidenceConfidence ?? source?.confidence,
      suggestionConfidence: source?.suggestionConfidence,
    });
  });
  return {
    extractionId: extraction.id,
    paperId: extraction.paperId,
    title: extraction.paper.title,
    actionableFields,
  };
}

function isSourceAdoptable(field, suggestion, source) {
  if (!suggestion || looksBroken(suggestion)) return false;
  if (!source) return true;
  const reviewStatus = source.reviewStatus || "";
  const suggestionType = source.suggestionType || "";
  const diagnostic = `${source.diagnostic || ""} ${source.reason || ""}`.replace(/\s+/g, " ");
  if (["blocked", "not_applicable"].includes(reviewStatus)) return false;
  if (["no_safe_suggestion", "not_applicable", "provisional_ai_judgment"].includes(suggestionType) || suggestionType.includes("blocked")) return false;
  if (/没有生成可采用建议|没有稳定原文来源句|低置信来源|不视为已核验|来源句没有足够关键词对应|正式建议被拦截/.test(diagnostic)) return false;

  const evidenceConfidence = source.evidenceConfidence ?? source.confidence;
  if (typeof evidenceConfidence === "number" && evidenceConfidence < evidenceThreshold(field)) return false;
  const suggestionConfidence = source.suggestionConfidence;
  if (requiresEvidence(field) && typeof suggestionConfidence === "number" && suggestionConfidence < 0.56) return false;
  return true;
}

function evidenceThreshold(field) {
  if (["academicContribution", "researchGaps", "futureDirections", "innovations", "limitations", "researchHypotheses"].includes(field)) return 0.72;
  if (["mainArguments", "mainFindings", "quotableStatements"].includes(field)) return 0.64;
  if (["dataSources", "researchMethods", "theoreticalBases", "coreVariables", "secondaryArguments"].includes(field)) return 0.58;
  return 0.46;
}

function requiresEvidence(field) {
  return !["researchTopic", "researchObject", "researchRegion", "relevanceToUser"].includes(field);
}

function looksBroken(value) {
  return /^(未识别|待识别|待确认|暂无|unknown|null)$/i.test(value) || /感谢|基金项目|作者简介|DOI[:：]|参考文献/.test(value);
}

function safeJson(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

main().finally(() => prisma.$disconnect());
