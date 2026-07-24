import { PrismaClient } from "@prisma/client";
import {
  buildGroundingCorpus,
  classifyPaperEvidenceMode,
  doesEvidenceSupportField,
  doesSuggestionFitPaperContext,
  detectTechniqueTerms,
  findUnsupportedOfficialTechniqueTerms,
  inferGroundedDataSources,
  isSourceTextGrounded,
  keyInfoFieldSuggestionIssue,
  looksLikeNarrativeDataSource,
  sanitizeKeyInfoPayloadGrounding,
} from "../src/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";

const prisma = new PrismaClient();
const args = new Set(process.argv.slice(2));
const fix = args.has("--fix");
const strict = args.has("--strict");
const examplesLimit = Number(process.argv.find((arg) => arg.startsWith("--examples="))?.split("=")[1] || 16);

const officialFieldMap = {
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

const evidenceRequiredFields = new Set([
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
]);

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function parsePayload(value) {
  try {
    const payload = JSON.parse(value || "{}");
    return payload && typeof payload === "object" ? payload : {};
  } catch {
    return {};
  }
}

function sourceIssues(payload, corpus) {
  const issues = [];
  for (const [field, source] of Object.entries(payload?.sources ?? {})) {
    if (!source || typeof source !== "object" || source.suggestionType === "not_applicable") continue;
    const suggestion = clean(source.suggestion || payload[field]);
    const sourceText = clean(source.sourceText);
    const evidenceConfidence = Number(source.evidenceConfidence ?? source.confidence ?? 0);
    if (!sourceText && evidenceConfidence > 0.4) {
      issues.push({ field, type: "phantom_evidence", suggestion: suggestion.slice(0, 180) });
      continue;
    }
    if (!sourceText) continue;
    if (!isSourceTextGrounded(sourceText, corpus)) {
      issues.push({ field, type: "unlocatable_source", suggestion: suggestion.slice(0, 180), sourceText: sourceText.slice(0, 180) });
      continue;
    }
    if (suggestion && !doesEvidenceSupportField(field, suggestion, sourceText)) {
      issues.push({ field, type: "unsupported_judgment", suggestion: suggestion.slice(0, 180), sourceText: sourceText.slice(0, 180) });
    }
  }
  return issues;
}

function valueWasGenerated(paper, payload, field) {
  const paperField = officialFieldMap[field];
  const official = clean(paper[paperField]);
  if (!official) return false;
  const candidates = [payload[field], payload?.sources?.[field]?.suggestion]
    .map(clean)
    .filter(Boolean);
  return candidates.includes(official);
}

function fieldWasHumanReviewed(payload, field) {
  const source = payload?.sources?.[field] ?? {};
  const reviewedFields = payload?.groundingReview?.humanReviewedFields ?? [];
  return (
    source.evidenceOrigin === "human_review" ||
    source.reviewedBy === "human" ||
    source.reviewStatus === "human_confirmed" ||
    reviewedFields.includes(field)
  );
}

function safeOfficialReplacement(field, value, sourceText, corpus) {
  const candidate = clean(value);
  if (!candidate || keyInfoFieldSuggestionIssue(field, candidate)) return "";
  if (!evidenceRequiredFields.has(field)) return candidate;

  const evidence = clean(sourceText);
  if (!evidence || !isSourceTextGrounded(evidence, corpus)) return "";
  if (!doesEvidenceSupportField(field, candidate, evidence)) return "";
  return candidate;
}

function officialRepairs(paper, before, review, corpus) {
  const updates = {};
  const mode = review.mode || classifyPaperEvidenceMode({
    title: paper.title,
    abstract: paper.abstract,
    sourceText: paper.extractedText || paper.pdfText,
  });
  const inferredData = inferGroundedDataSources({
    title: paper.title,
    abstract: paper.abstract,
    sourceText: paper.extractedText || paper.pdfText,
  });

  for (const field of review.notApplicableFields) {
    const paperField = officialFieldMap[field];
    if (
      paperField &&
      clean(paper[paperField]) &&
      valueWasGenerated(paper, before, field) &&
      !fieldWasHumanReviewed(before, field)
    ) updates[paperField] = null;
  }

  if (["theoretical", "review"].includes(mode) && review.payload.researchMethods) {
    const official = clean(paper.researchMethod);
    const generated = valueWasGenerated(paper, before, "researchMethods");
    const empiricalLeak = /(?:问卷|调查|回归|双重差分|\bDID\b|固定效应|面板|实验)/i.test(official);
    const methodSource = review.payload?.sources?.researchMethods ?? {};
    const replacement = safeOfficialReplacement(
      "researchMethods",
      review.payload.researchMethods || methodSource.suggestion,
      methodSource.sourceText,
      corpus,
    );
    if (
      !fieldWasHumanReviewed(before, "researchMethods") &&
      (!official || generated || empiricalLeak) &&
      replacement !== official
    ) updates.researchMethod = replacement;
  }

  for (const field of review.downgradedFields) {
    if (
      !evidenceRequiredFields.has(field) ||
      !valueWasGenerated(paper, before, field) ||
      fieldWasHumanReviewed(before, field)
    ) continue;
    const paperField = officialFieldMap[field];
    if (paperField) updates[paperField] = null;
  }

  for (const field of ["mainArguments", "mainFindings"]) {
    const paperField = officialFieldMap[field];
    const official = clean(paper[paperField]);
    if (!official || !looksLikeGeneratedProfileTemplate(official)) continue;
    if (!doesSuggestionFitPaperContext(field, official, { title: paper.title, abstract: paper.abstract, keywords: paper.keywords })) {
      updates[paperField] = null;
    }
  }

  for (const field of review.relocatedFields) {
    if (!valueWasGenerated(paper, before, field) || fieldWasHumanReviewed(before, field)) continue;
    const paperField = officialFieldMap[field];
    const source = review.payload?.sources?.[field] ?? {};
    const replacement = safeOfficialReplacement(
      field,
      review.payload[field] || source.suggestion,
      source.sourceText,
      corpus,
    );
    if (paperField && replacement && replacement !== clean(paper[paperField])) updates[paperField] = replacement;
  }

  for (const [field, paperField] of [["dataSources", "dataSources"], ["researchMethods", "researchMethod"]]) {
    const official = clean(paper[paperField]);
    const source = review.payload?.sources?.[field] ?? {};
    const candidate = clean(source.suggestion || source.provisionalSuggestion || review.payload?.[field]);
    if (!official || !candidate || fieldWasHumanReviewed(before, field)) continue;
    const unsupportedTerms = findUnsupportedOfficialTechniqueTerms(official, corpus);
    const candidateTerms = new Set(detectTechniqueTerms(candidate));
    const hasAlternativeTechnique = candidateTerms.size > 0 && unsupportedTerms.some((term) => !candidateTerms.has(term));
    if (unsupportedTerms.length && hasAlternativeTechnique) updates[paperField] = null;
  }

  const officialData = clean(paper.dataSources);
  const officialDataWasGenerated = valueWasGenerated(paper, before, "dataSources");
  const officialDataSource = clean(review.payload?.sources?.dataSources?.sourceText);
  const officialDataIsGrounded = safeOfficialReplacement(
    "dataSources",
    officialData,
    officialDataSource,
    corpus,
  ) === officialData;
  const safeInferredData = safeOfficialReplacement(
    "dataSources",
    inferredData?.dataSource,
    inferredData?.sourceText,
    corpus,
  );
  if (
    !fieldWasHumanReviewed(before, "dataSources") &&
    safeInferredData &&
    safeInferredData !== officialData &&
    (
      !officialData ||
      (
        officialDataWasGenerated &&
        (
          looksLikeNarrativeDataSource(officialData) ||
          !officialDataIsGrounded
        )
      ) ||
      (/面板数据/i.test(officialData) && /CiteSpace|文献计量|知识图谱分析/i.test(corpus))
    )
  ) {
    updates.dataSources = safeInferredData;
  } else if (
    officialData &&
    !inferredData &&
    valueWasGenerated(paper, before, "dataSources") &&
    !fieldWasHumanReviewed(before, "dataSources") &&
    /^(?:问卷\/调查数据|面板数据|统计资料\/数据库|案例材料)$/.test(officialData)
  ) {
    updates.dataSources = null;
  }

  return updates;
}

function looksLikeGeneratedProfileTemplate(value) {
  return /数字技术只有嵌入农业生产、经营、治理和人才体系|技术适配、产业链协同、人才支撑和制度环境|数字技术或人工智能对农业发展的作用，需要放到技术能力、产业组织、治理条件和农民主体能力|农民增收不能只看单一收入来源，还需要从要素配置、就业流动、数字能力、产业连接和制度环境/.test(clean(value));
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      userId: true,
      title: true,
      abstract: true,
      keywords: true,
      pdfText: true,
      extractedText: true,
      researchTopic: true,
      researchObject: true,
      researchRegion: true,
      dataSources: true,
      researchMethod: true,
      theoreticalBases: true,
      coreVariables: true,
      researchHypotheses: true,
      mainArguments: true,
      secondaryArguments: true,
      mainFindings: true,
      academicContribution: true,
      researchGaps: true,
      futureDirections: true,
      innovations: true,
      limitations: true,
      quotableStatements: true,
      relevanceToUser: true,
      pageTexts: { orderBy: { pageNumber: "asc" }, select: { content: true } },
      keyInfoExtractions: {
        where: { status: { in: ["pending", "needs_review", "confirmed"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, resultJson: true, aiGenerated: true },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const beforeIssues = [];
  const afterIssues = [];
  const paperRepairs = [];
  let extractionCount = 0;
  let changedExtractions = 0;
  let relocated = 0;
  let downgraded = 0;
  let notApplicable = 0;

  for (const paper of papers) {
    const primaryPages = primaryArticlePageTexts(paper.pageTexts, paper.title);
    const pageTexts = primaryPages.map((page) => page.content);
    const extractedText = trimPrimaryArticleBackMatter(paper.extractedText, { minCutIndex: 420 }).content;
    const pdfText = trimPrimaryArticleBackMatter(paper.pdfText, { minCutIndex: 420 }).content;
    const corpus = buildGroundingCorpus(paper.title, paper.abstract, paper.keywords, extractedText, pdfText, pageTexts);
    let latestBefore = null;
    let latestReview = null;

    for (const extraction of paper.keyInfoExtractions) {
      extractionCount += 1;
      const before = parsePayload(extraction.resultJson);
      const issues = sourceIssues(before, corpus);
      beforeIssues.push(...issues.map((issue) => ({ paperId: paper.id, title: paper.title, extractionId: extraction.id, ...issue })));
      const review = sanitizeKeyInfoPayloadGrounding(before, {
        title: paper.title,
        abstract: paper.abstract,
        keywords: paper.keywords,
        sourceText: buildGroundingCorpus(extractedText, pdfText),
        pageTexts,
      });
      const resultJson = JSON.stringify(review.payload);
      if (!latestBefore) {
        latestBefore = before;
        latestReview = review;
      }
      relocated += review.relocatedFields.length;
      downgraded += review.downgradedFields.length;
      notApplicable += review.notApplicableFields.length;
      const post = sourceIssues(review.payload, corpus);
      afterIssues.push(...post.map((issue) => ({ paperId: paper.id, title: paper.title, extractionId: extraction.id, ...issue })));
      if (resultJson !== extraction.resultJson) {
        changedExtractions += 1;
        if (fix) await prisma.keyInfoExtraction.update({ where: { id: extraction.id }, data: { resultJson } });
      }
    }

    if (latestBefore && latestReview) {
      const updates = officialRepairs(paper, latestBefore, latestReview, corpus);
      if (Object.keys(updates).length) {
        paperRepairs.push({ paperId: paper.id, title: paper.title, updates });
        if (fix) await prisma.paper.update({ where: { id: paper.id }, data: updates });
      }
      if (fix) {
        const resultJson = JSON.stringify(latestReview.payload);
        await prisma.aiSuggestion.updateMany({
          where: { paperId: paper.id, userId: paper.userId, type: "key_info_extraction", status: "pending" },
          data: {
            content: resultJson,
            reason: "结构化精读已通过原文定位闸门；无法定位的历史证据已撤销或降级为待核对候选。",
          },
        });
      }
    }
  }

  const countByType = (issues) => issues.reduce((counts, issue) => {
    counts[issue.type] = (counts[issue.type] || 0) + 1;
    return counts;
  }, {});
  const summary = {
    mode: fix ? "fixed" : "audit_only",
    papers: papers.length,
    activeExtractions: extractionCount,
    changedExtractions,
    repairedOfficialPapers: paperRepairs.length,
    relocatedSources: relocated,
    downgradedSources: downgraded,
    notApplicableFields: notApplicable,
    before: { issueCount: beforeIssues.length, counts: countByType(beforeIssues) },
    after: { issueCount: afterIssues.length, counts: countByType(afterIssues) },
    examples: beforeIssues.slice(0, examplesLimit),
    afterExamples: afterIssues.slice(0, examplesLimit),
    officialRepairExamples: paperRepairs.slice(0, examplesLimit),
  };
  console.log(JSON.stringify(summary, null, 2));
  const unresolvedIssues = afterIssues.length > 0;
  const auditFoundChanges = !fix && (beforeIssues.length > 0 || changedExtractions > 0 || paperRepairs.length > 0);
  if (strict && (unresolvedIssues || auditFoundChanges)) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
