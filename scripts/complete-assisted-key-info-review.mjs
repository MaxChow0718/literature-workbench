import { PrismaClient } from "@prisma/client";
import {
  academicJudgmentFluencyIssue,
  academicJudgmentSpecificityIssue,
  buildGroundingCorpus,
  doesEvidenceSupportField,
  doesSuggestionFitPaperContext,
  fieldEvidenceSupportScore,
  findBestGroundedEvidence,
  inferGroundedDataSources,
  inferGroundedResearchRegion,
  inferGroundedTheoreticalBases,
  isSourceTextGrounded,
  keyInfoFieldSuggestionIssue,
  keyInfoTextQualityIssue,
  sanitizeKeyInfoPayloadGrounding,
} from "../src/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const includeMedium = process.argv.includes("--include-medium");
const reconcileConfirmed = process.argv.includes("--reconcile-confirmed");
const summaryOnly = process.argv.includes("--summary-only");
const paperFilter = process.argv
  .find((argument) => argument.startsWith("--paper="))
  ?.slice("--paper=".length)
  .trim();

const fieldMap = {
  researchTopic: "researchTopic",
  researchObject: "researchObject",
  researchRegion: "researchRegion",
  dataSources: "dataSources",
  researchMethods: "researchMethod",
  theoreticalBases: "theoreticalBases",
  coreVariables: "coreVariables",
  researchHypotheses: "researchHypotheses",
  mainArguments: "mainArguments",
  secondaryArguments: "secondaryArguments",
  mainFindings: "mainFindings",
  academicContribution: "academicContribution",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  innovations: "innovations",
  limitations: "limitations",
  quotableStatements: "quotableStatements",
  relevanceToUser: "relevanceToUser",
};

const interpretiveFields = new Set([
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "relevanceToUser",
]);

const relocatableOfficialFields = new Set([
  "researchRegion",
  "dataSources",
  "researchMethods",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "mainFindings",
  "quotableStatements",
]);

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function parseJson(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function candidateAssessment(
  field,
  payload,
  paper,
  corpus,
  suggestionOverride = "",
  allowMedium = false,
  sourceTextOverride = "",
  confidenceOverride = 0,
) {
  const originalSource = payload?.sources?.[field] ?? {};
  const source = sourceTextOverride
    ? {
        ...originalSource,
        sourceText: sourceTextOverride,
        evidenceConfidence: Math.max(Number(originalSource.evidenceConfidence ?? 0), confidenceOverride),
        confidence: Math.max(Number(originalSource.confidence ?? 0), confidenceOverride),
      }
    : originalSource;
  const suggestion = clean(suggestionOverride || source.suggestion || payload?.[field]);
  const sourceText = clean(source.sourceText);
  const evidenceConfidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
  const supportScore = fieldEvidenceSupportScore(field, suggestion, sourceText);
  const notApplicable = source.suggestionType === "not_applicable" || source.reviewStatus === "not_applicable";

  if (notApplicable) return { outcome: "not_applicable", source, suggestion, sourceText, evidenceConfidence, supportScore };
  if (!suggestion || !sourceText || (!suggestionOverride && ["blocked", "ignored"].includes(source.reviewStatus))) {
    return { outcome: "no_safe_suggestion", source, suggestion, sourceText, evidenceConfidence, supportScore };
  }

  const invalidReason = [
    !isSourceTextGrounded(sourceText, corpus) ? "原文证据无法重新定位" : "",
    !doesEvidenceSupportField(field, suggestion, sourceText) ? "原文不支持该字段判断" : "",
    keyInfoTextQualityIssue(suggestion) || "",
    keyInfoFieldSuggestionIssue(field, suggestion) || "",
    academicJudgmentFluencyIssue(suggestion) || "",
    academicJudgmentSpecificityIssue(field, suggestion, sourceText) || "",
    !doesSuggestionFitPaperContext(field, suggestion, {
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
    }) ? "建议与本文主题不匹配" : "",
  ].filter(Boolean)[0];

  if (invalidReason) {
    return { outcome: "rejected", reason: invalidReason, source, suggestion, sourceText, evidenceConfidence, supportScore };
  }

  const confidenceThreshold = interpretiveFields.has(field) ? 0.78 : 0.74;
  const supportThreshold = interpretiveFields.has(field) ? 0.48 : 0.55;
  const highConfidence = evidenceConfidence >= confidenceThreshold && supportScore >= supportThreshold;
  if (highConfidence || includeMedium || allowMedium) {
    return { outcome: highConfidence ? "adopt" : "adopt_medium", source, suggestion, sourceText, evidenceConfidence, supportScore };
  }
  return {
    outcome: "reviewed_not_adopted",
    reason: `证据置信度 ${Math.round(evidenceConfidence * 100)}%，支撑分 ${Math.round(supportScore * 100)}%，未达到辅助终审阈值。`,
    source,
    suggestion,
    sourceText,
    evidenceConfidence,
    supportScore,
  };
}

function contextFitScore(value, context) {
  const normalize = (input) => String(input ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/作者的核心观点可概括为|本文的可靠结论可概括为|本文主要结论是|文章的核心主张是|研究表明|研究发现/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
  const tokens = (input) => {
    const text = normalize(input);
    const result = new Set(text.match(/[a-z][a-z0-9]{3,}/g) ?? []);
    const chinese = text.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
    for (const run of chinese) {
      for (let index = 0; index < run.length - 1; index += 1) {
        const pair = run.slice(index, index + 2);
        if (!/^(研究|影响|作用|结果|文章|本文|分析|问题|发展)$/.test(pair)) result.add(pair);
      }
    }
    return result;
  };
  const candidate = tokens(value);
  const target = tokens(context);
  if (!candidate.size || !target.size) return 0;
  const intersection = [...target].filter((token) => candidate.has(token)).length;
  return intersection / target.size;
}

function markAdoptedSource(field, source, assessment) {
  return {
    ...source,
    field,
    suggestion: assessment.suggestion,
    evidenceOrigin: source.evidenceOrigin === "human_review" ? "human_review" : "codex_assisted_review",
    reviewStatus: "confirmed",
    suggestionType: "evidence_backed_judgment",
    quality: source.quality || "辅助人工终审通过",
    evidenceQuality: source.evidenceQuality || "原文可定位且语义匹配",
    reason: "Codex 按原文定位、字段角色、语义支撑、语言质量和主题一致性逐项复核后采纳。",
    nextAction: "已完成辅助人工终审；正式引用时仍需回到 PDF 核对页码与完整语境。",
    reviewedBy: "codex_assisted_review",
    reviewedAt: new Date().toISOString(),
  };
}

function markReviewedWithoutAdoption(field, source, assessment) {
  const notApplicable = assessment.outcome === "not_applicable";
  const provisional = clean(source.provisionalSuggestion || assessment.suggestion);
  const rejectedSourceText = clean(source.sourceText);
  return {
    ...source,
    field,
    suggestion: "",
    provisionalSuggestion: provisional,
    sourceText: notApplicable ? rejectedSourceText : "",
    provisionalSourceText: notApplicable ? clean(source.provisionalSourceText) : rejectedSourceText,
    evidenceConfidence: notApplicable ? Number(source.evidenceConfidence ?? source.confidence ?? 0) : 0,
    reviewStatus: notApplicable ? "not_applicable" : "blocked",
    suggestionType: notApplicable ? "not_applicable" : "no_safe_suggestion",
    evidenceOrigin: source.evidenceOrigin || "codex_assisted_review",
    reason: notApplicable
      ? clean(source.reason) || "辅助人工终审确认该字段不适用于本文研究设计。"
      : assessment.reason || clean(source.reason) || "辅助人工终审未找到足够稳定的原文证据，因此不写入正式字段。",
    diagnostic: notApplicable
      ? clean(source.diagnostic) || "该字段不适用，无需用户补写。"
      : "已审核但未采纳：系统不会用低置信候选填充正式精读卡。",
    nextAction: notApplicable
      ? clean(source.nextAction) || "无需处理；若后续在原文中找到明确表述，可重新生成。"
      : "仅在补充了可定位原文证据后重新生成；当前无需继续人工确认。",
    reviewedBy: "codex_assisted_review",
    reviewedAt: new Date().toISOString(),
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    where: paperFilter ? { id: paperFilter } : undefined,
    include: {
      pageTexts: { orderBy: { pageNumber: "asc" } },
      keyInfoExtractions: {
        where: { status: { in: reconcileConfirmed ? ["confirmed"] : ["pending", "needs_review"] } },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const report = {
    mode: shouldFix ? "fixed" : "audit_only",
    openPaperCount: papers.filter((paper) => paper.keyInfoExtractions.length).length,
    adoptedFieldCount: 0,
    retainedOfficialFieldCount: 0,
    notApplicableFieldCount: 0,
    reviewedWithoutAdoptionCount: 0,
    rejectedFieldCount: 0,
    confirmedExtractionCount: 0,
    correctedOfficialFieldCount: 0,
    clearedUnsupportedOfficialFieldCount: 0,
    protectedHumanFieldCount: 0,
    examples: [],
  };

  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions[0];
    if (!extraction) continue;
    const primaryPages = primaryArticlePageTexts(paper.pageTexts, paper.title);
    const pageTexts = primaryPages.map((page) => page.content);
    const extractedText = trimPrimaryArticleBackMatter(paper.extractedText, { minCutIndex: 420 }).content;
    const pdfText = trimPrimaryArticleBackMatter(paper.pdfText, { minCutIndex: 420 }).content;
    const corpus = buildGroundingCorpus(paper.title, paper.abstract, paper.keywords, extractedText, pdfText, pageTexts);
    const groundingInput = {
      title: paper.title,
      abstract: paper.abstract,
      sourceText: buildGroundingCorpus(extractedText, pdfText),
      pageTexts,
    };
    const groundedRegion = inferGroundedResearchRegion(groundingInput);
    const groundedData = inferGroundedDataSources(groundingInput);
    const groundedTheory = inferGroundedTheoreticalBases(groundingInput);
    const sanitized = sanitizeKeyInfoPayloadGrounding(parseJson(extraction.resultJson), {
      title: paper.title,
      abstract: paper.abstract,
      keywords: paper.keywords,
      sourceText: buildGroundingCorpus(extractedText, pdfText),
      pageTexts,
    });
    const payload = sanitized.payload;
    payload.sources ||= {};
    const paperUpdates = {};
    const outcomes = {};
    const changes = {};

    for (const [field, paperField] of Object.entries(fieldMap)) {
      const official = clean(paper[paperField]);
      const source = payload?.sources?.[field] ?? {};
      const humanProtected = ["user_confirmed", "confirmed_by_user", "human_confirmed"].includes(source.reviewStatus) ||
        (source.reviewedBy === "human_review" && source.reviewStatus === "confirmed");
      if (reconcileConfirmed && humanProtected && official) {
        report.protectedHumanFieldCount += 1;
        report.retainedOfficialFieldCount += 1;
        outcomes[field] = "protected_human_field";
        continue;
      }
      if (!reconcileConfirmed && official) {
        report.retainedOfficialFieldCount += 1;
        outcomes[field] = "retained_official";
        continue;
      }

      let assessment = candidateAssessment(field, payload, paper, corpus);
      if (field === "researchRegion" && groundedRegion) {
        const inferredAssessment = candidateAssessment(
          field,
          payload,
          paper,
          corpus,
          groundedRegion.region,
          true,
          groundedRegion.sourceText,
          groundedRegion.confidence,
        );
        if (!["adopt", "adopt_medium"].includes(assessment.outcome)) assessment = inferredAssessment;
      }
      if (field === "dataSources" && groundedData) {
        const inferredAssessment = candidateAssessment(
          field,
          payload,
          paper,
          corpus,
          groundedData.dataSource,
          true,
          groundedData.sourceText,
          groundedData.confidence,
        );
        const currentIssue = keyInfoFieldSuggestionIssue(field, assessment.suggestion);
        if (!["adopt", "adopt_medium"].includes(assessment.outcome) || currentIssue) assessment = inferredAssessment;
      }
      if (field === "theoreticalBases" && groundedTheory) {
        const inferredAssessment = candidateAssessment(
          field,
          payload,
          paper,
          corpus,
          groundedTheory.theoreticalBases,
          true,
          groundedTheory.sourceText,
          groundedTheory.confidence,
        );
        if (!["adopt", "adopt_medium"].includes(assessment.outcome)) assessment = inferredAssessment;
      }
      if (reconcileConfirmed && official) {
        let officialAssessment = candidateAssessment(field, payload, paper, corpus, official, true);
        const officialAdoptableBeforeRelocation = ["adopt", "adopt_medium"].includes(officialAssessment.outcome);
        let relocated = { text: "", score: 0 };
        if (field === "researchRegion") {
          if (groundedRegion && clean(groundedRegion.region) === official) {
            relocated = { text: groundedRegion.sourceText, score: groundedRegion.confidence };
          }
        }
        if (field === "dataSources") {
          if (groundedData && clean(groundedData.dataSource) === official) {
            relocated = { text: groundedData.sourceText, score: groundedData.confidence };
          }
        }
        const shouldRelocate =
          relocatableOfficialFields.has(field) &&
          (!officialAdoptableBeforeRelocation || ["mainArguments", "mainFindings"].includes(field));
        if (!relocated.text && shouldRelocate) relocated = findBestGroundedEvidence(field, official, corpus);
        if (relocated.text) {
          officialAssessment = candidateAssessment(
            field,
            payload,
            paper,
            corpus,
            official,
            true,
            relocated.text,
            relocated.score,
          );
        }
        const latestAdoptable = ["adopt", "adopt_medium"].includes(assessment.outcome);
        const officialAdoptable = ["adopt", "adopt_medium"].includes(officialAssessment.outcome);
        if (!latestAdoptable && officialAdoptable) {
          assessment = officialAssessment;
        } else if (latestAdoptable && officialAdoptable && ["mainArguments", "mainFindings"].includes(field)) {
          const context = clean(payload.researchTopic || paper.researchTopic || paper.title);
          const latestFit = contextFitScore(assessment.suggestion, context);
          const officialFit = contextFitScore(officialAssessment.suggestion, context);
          if (officialFit > latestFit + 0.08) assessment = officialAssessment;
        }
      }
      outcomes[field] = assessment.outcome;
      if (assessment.outcome === "adopt" || assessment.outcome === "adopt_medium") {
        if (official !== assessment.suggestion) {
          paperUpdates[paperField] = assessment.suggestion;
          changes[field] = { from: official, to: assessment.suggestion };
          if (official) report.correctedOfficialFieldCount += 1;
        }
        payload[field] = assessment.suggestion;
        payload.sources[field] = markAdoptedSource(field, assessment.source, assessment);
        report.adoptedFieldCount += 1;
      } else {
        if (reconcileConfirmed && official) {
          paperUpdates[paperField] = null;
          changes[field] = { from: official, to: "" };
          report.clearedUnsupportedOfficialFieldCount += 1;
        }
        payload[field] = "";
        payload.sources[field] = markReviewedWithoutAdoption(field, assessment.source, assessment);
        if (assessment.outcome === "not_applicable") report.notApplicableFieldCount += 1;
        else if (assessment.outcome === "rejected") report.rejectedFieldCount += 1;
        else report.reviewedWithoutAdoptionCount += 1;
      }
    }

    payload.groundingReview ||= {};
    payload.groundingReview.assistedReview = {
      completed: true,
      reviewedBy: "codex_assisted_review",
      reviewedAt: new Date().toISOString(),
      policy: "只采纳原文可定位、字段角色匹配、语义支撑充分且达到置信阈值的建议；其余明确退回或标记不适用。",
      outcomes,
    };

    if (shouldFix) {
      await prisma.$transaction(async (tx) => {
        if (Object.keys(paperUpdates).length) {
          await tx.paper.update({
            where: { id: paper.id },
            data: reconcileConfirmed ? { ...paperUpdates, updatedAt: paper.updatedAt } : paperUpdates,
          });
        }
        await tx.keyInfoExtraction.update({
          where: { id: extraction.id },
          data: { resultJson: JSON.stringify(payload), status: "confirmed", confirmedAt: extraction.confirmedAt || new Date() },
        });
        const olderIds = paper.keyInfoExtractions.slice(1).map((item) => item.id);
        if (olderIds.length) {
          await tx.keyInfoExtraction.updateMany({ where: { id: { in: olderIds } }, data: { status: "superseded" } });
        }
        await tx.aiSuggestion.updateMany({
          where: { paperId: paper.id, type: "key_info_extraction", status: "pending" },
          data: {
            status: "accepted",
            reason: "已完成辅助人工终审：可靠字段已写入，证据不足字段已明确退回或标记不适用。",
          },
        });
      });
    }

    report.confirmedExtractionCount += 1;
    if (!summaryOnly && report.examples.length < 12 && (!reconcileConfirmed || Object.keys(changes).length)) {
      report.examples.push({ paperId: paper.id, title: paper.title, changes, outcomes });
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
