import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { runAiJson } from "@/lib/ai-provider";
import { prisma } from "@/lib/prisma";
import { analyzePaperHealth, type Tone } from "@/lib/research-intelligence";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { buildCoreVerificationPlan } from "@/lib/review-verification.mjs";
import { buildCrossPaperSynthesis } from "@/lib/review-synthesis.mjs";
import { buildSubmissionCandidate } from "@/lib/submission-candidate.mjs";
import { buildUnifiedReviewGate } from "@/lib/review-overall-gate.mjs";
import { buildReviewAuditCopy } from "@/lib/review-audit-copy.mjs";
import { buildCrossPaperAnalysis } from "@/lib/cross-paper-analysis.mjs";
import { buildReviewAiContext } from "@/lib/review-ai-context.mjs";
import {
  applyAiEvidenceSuggestionMarker,
  assessEvidenceSupportQuality,
  extractAiEvidenceSuggestion,
  normalizeEvidenceDecision,
} from "@/lib/evidence-confirmation.mjs";
import {
  buildGroundingCorpus,
  classifyPaperEvidenceMode,
  doesEvidenceSupportField,
  isAuthenticSourceEvidence,
  syntheticEvidenceReason,
} from "@/lib/key-info-grounding.mjs";
import { hasExactTag } from "@/lib/tag-state.mjs";
import {
  buildEvidenceBoundHypotheses,
  buildReviewCorpusBoundary,
  buildCompactReviewGapPresentation,
  buildReviewGapTitle,
  classifyReviewCluster,
  ensureReviewGapActionability,
  filterReviewLabelsForCluster,
  findReviewGapMatch,
  harmonizeGapAssessment,
  isUsableReviewDataSource,
  isUsableReviewHypothesis,
  isGeneratedReviewEvidencePlaceholder,
  isReadableReviewEvidenceText,
  normalizeReviewPaperTitle,
  paperTitleFitsReviewGap,
  reviewClusterFitsTopic,
  reviewPaperFitsTopic,
  sanitizeReviewContributionClaim,
  uniqueReviewPaperTitles,
} from "@/lib/review-quality.mjs";

type ReviewPaper = Awaited<ReturnType<typeof loadReviewPapers>>[number];
type ReviewClaim = Awaited<ReturnType<typeof loadReviewClaims>>[number];
type CrossPaperSynthesis = ReturnType<typeof buildCrossPaperSynthesis> & { generationNote?: string };
type CrossPaperAnalysis = ReturnType<typeof buildCrossPaperAnalysis>;
type PaperStudyType = "empirical" | "theoretical" | "review" | "unknown";

type PaperCard = {
  id: string;
  title: string;
  authors: string;
  year: string;
  journal: string;
  scopeText: string;
  topic: string;
  theory: string;
  method: string;
  data: string;
  variables: string;
  hypothesis: string;
  finding: string;
  contribution: string;
  limitation: string;
  explicitGap: string;
  future: string;
  studyType: PaperStudyType;
  evidenceCount: number;
  score: number;
  reviewed: boolean;
  pendingKeyInfo: boolean;
  excellent: boolean;
  textQuality: "good" | "usable" | "weak";
  evidenceCandidates: EvidenceCandidate[];
};

type EvidenceCandidate = {
  id: string;
  paperId: string;
  paperTitle: string;
  type: "excerpt" | "evidence" | "claim_link" | "key_info";
  text: string;
  explanation: string;
  pageNumber?: number | null;
  writingUse?: string | null;
  sourceSection?: string | null;
  score?: number;
};

type ThemeCluster = {
  id: string;
  label: string;
  papers: PaperCard[];
  theories: string[];
  methods: string[];
  dataSources: string[];
  findings: string[];
  gaps: string[];
  evidenceCount: number;
  score: number;
};

type GapMaturity = {
  score: number;
  level: "high" | "medium" | "low";
  label: string;
  decision: string;
  reasons: string[];
  nextAction: string;
};

type ReviewOutputAudit = {
  score: number;
  level: "pass" | "warning" | "fail";
  summary: string;
  nextAction: string;
  checks: Array<{
    id: "evidence_boundary" | "local_sources" | "readability" | "actionability" | "review_state";
    label: string;
    status: "pass" | "warning" | "fail";
    detail: string;
  }>;
};

type TopJournalPackage = {
  type: "top_journal_review_package";
  meta: {
    paperCount: number;
    selectedPaperCount?: number;
    excludedPaperCount?: number;
    evidenceCount: number;
    generatedAt: string;
    source: string;
    aiEnhanced: boolean;
    provider?: string;
    fallbackReason?: string;
  };
  verificationPlan: ReturnType<typeof buildCoreVerificationPlan>;
  readiness: ReturnType<typeof buildReadiness>;
  crossPaperSynthesis: CrossPaperSynthesis;
  crossPaperAnalysis: CrossPaperAnalysis;
  submissionCandidate: ReturnType<typeof buildSubmissionCandidate>;
  outputAudit?: ReviewOutputAudit;
  overallGate?: ReturnType<typeof buildUnifiedReviewGate>;
  thesis: ReturnType<typeof buildThesis>;
  sections: ReturnType<typeof buildReviewSections>;
  researchGaps: ReturnType<typeof buildResearchGaps>;
  writingDirections: ReturnType<typeof buildWritingDirections>;
  proposalBlueprint: ReturnType<typeof buildProposalBlueprint>;
  mentorDashboard: ReturnType<typeof buildMentorDashboard>;
  reviewDraft: ReturnType<typeof buildDraft>;
  qualityWarnings: string[];
};

type AiReviewResponse = {
  thesis?: Partial<TopJournalPackage["thesis"]>;
  sections?: Array<Partial<TopJournalPackage["sections"][number]>>;
  researchGaps?: Array<{
    title?: string;
    whyGap?: string;
    whyTopJournal?: string;
    suggestedQuestion?: string;
    feasibleDesign?: string;
    dataAndMethod?: string;
    risk?: string;
    nextEvidence?: string[];
    evidenceSummary?: string;
    writableParagraph?: string;
    missingLiterature?: string[];
    counterEvidenceQueries?: string[];
    evidenceLevel?: "high" | "medium" | "low";
    writability?: string;
    verificationAction?: string;
  }>;
  writingDirections?: Array<Partial<TopJournalPackage["writingDirections"][number]>>;
  reviewDraft?: Partial<TopJournalPackage["reviewDraft"]>;
  qualityWarnings?: string[];
};

const pendingPattern = /^(待确认|未识别|未定位|暂无|未填写|不适用|unknown|null)$/i;

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds.filter((id: unknown) => typeof id === "string" && id.trim()) : [];
  const researchTopic = typeof body.researchTopic === "string" ? body.researchTopic.trim() : "";
  const papers = await loadReviewPapers(userId, paperIds);

  if (!papers.length) {
    return NextResponse.json({ error: "请先选择至少一篇文献。" }, { status: 400 });
  }

  const backgroundTask = await resolveBackgroundTask(request, {
    userId,
    workspaceId,
    kind: "review_generation",
    title: `生成 ${papers.length} 篇文献的综述材料`,
    totalItems: papers.length,
    resultUrl: "/review",
  });

  try {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "metadata",
      totalItems: papers.length,
      message: `正在检查 ${papers.length} 篇文献的题录、精读字段与原文证据。`,
    });

  const cards = papers.map(toPaperCard);
  const paperLevelMatches = researchTopic ? cards.filter((card) => reviewPaperFitsTopic(card, researchTopic)) : cards;
  if (researchTopic && !paperLevelMatches.length) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      processedItems: papers.length,
      totalItems: papers.length,
      resultUrl: "/review",
      message: `所选文献中没有找到与“${researchTopic}”直接匹配的题名、关键词或摘要。`,
    });
    return NextResponse.json(
      {
        code: "NO_TOPIC_MATCH",
        error: `所选文献中没有找到与“${researchTopic}”直接匹配的文献。请调整研究方向，或先上传相关文献；系统不会改用无关文献凑出综述。`,
        selectedPaperCount: cards.length,
      },
      { status: 422 },
    );
  }
  const scopeCandidates = paperLevelMatches;
  const allClusters = buildThemeClusters(scopeCandidates, researchTopic);
  const topicMatchedClusters = allClusters.filter((cluster) => reviewClusterFitsTopic(cluster.label, researchTopic));
  const clusters = topicMatchedClusters.length ? topicMatchedClusters : allClusters;
  const scopedPaperIds = new Set(clusters.flatMap((cluster) => cluster.papers.map((paper) => paper.id)));
  const scopedCards = cards.filter((card) => scopedPaperIds.has(card.id));
  const activeCards = scopedCards.length ? scopedCards : scopeCandidates;
  const excludedPaperCount = Math.max(0, cards.length - activeCards.length);
  const activePaperIds = activeCards.map((card) => card.id);
  let reviewClaims = filterReviewClaimsByAuthenticEvidence(await loadReviewClaims(userId, activePaperIds), papers);
  const roleSuggestionResult = await ensureReviewEvidenceRoleSuggestions({ reviewClaims });
  if (roleSuggestionResult.updated) {
    reviewClaims = filterReviewClaimsByAuthenticEvidence(await loadReviewClaims(userId, activePaperIds), papers);
  }
  let baseCrossPaperSynthesis = buildCrossPaperSynthesis(reviewClaims, activePaperIds);
  let crossPaperSuggestionNote = roleSuggestionResult.note;
  if (activeCards.length >= 2 && !baseCrossPaperSynthesis.confirmedCount && !baseCrossPaperSynthesis.pendingCount) {
    const suggestionResult = await ensureReviewCrossPaperSuggestions({
      userId,
      workspaceId,
      cards: activeCards,
      clusters,
      researchTopic,
    });
    crossPaperSuggestionNote = [crossPaperSuggestionNote, suggestionResult.note].filter(Boolean).join("；");
    if (suggestionResult.created || suggestionResult.updated) {
      reviewClaims = filterReviewClaimsByAuthenticEvidence(await loadReviewClaims(userId, activePaperIds), papers);
      baseCrossPaperSynthesis = buildCrossPaperSynthesis(reviewClaims, activePaperIds);
    }
  }
  const crossPaperSynthesis: CrossPaperSynthesis = {
    ...baseCrossPaperSynthesis,
    generationNote: crossPaperSuggestionNote,
  };
  const crossPaperAnalysis = buildCrossPaperAnalysis(
    reviewClaims,
    activePaperIds,
    papers.filter((paper) => activePaperIds.includes(paper.id)),
  );
  const submissionCandidate = buildSubmissionCandidate(crossPaperSynthesis);
  const gaps = ensureReviewGapActionability(
    applyCrossPaperBoundaryToGaps(buildResearchGaps(clusters, activeCards, researchTopic), crossPaperSynthesis),
  );
  const directions = buildWritingDirections(clusters, activeCards, gaps, researchTopic);
  const proposalBlueprint = buildProposalBlueprint(gaps, directions, clusters, activeCards, researchTopic);
  const sections = buildReviewSections(clusters, activeCards, gaps, researchTopic, crossPaperSynthesis);
  const verificationPlan = buildCoreVerificationPlan(activeCards, clusters);
  const readiness = buildReadiness(activeCards, clusters, gaps, verificationPlan, crossPaperSynthesis);
  const thesis = buildThesis(clusters, gaps, researchTopic);
  const mentorDashboard = buildMentorDashboard({ cards: activeCards, clusters, gaps, directions, readiness, researchTopic });
  const draft = buildDraft(thesis, sections, gaps, directions, activeCards);
  const structuredDraft = {
    ...draft,
    fullDraft: composeStructuredReviewDraft({
      thesis,
      sections,
      gaps,
      directions,
      proposalBlueprint,
      cards: activeCards,
      crossPaperSynthesis,
      crossPaperAnalysis,
    }),
  };
  const localPackage: TopJournalPackage = {
    type: "top_journal_review_package",
    meta: {
      paperCount: activeCards.length,
      selectedPaperCount: cards.length,
      excludedPaperCount,
      evidenceCount: activeCards.reduce((sum, card) => sum + card.evidenceCount, 0),
      generatedAt: new Date().toISOString(),
      source: "local_library",
      aiEnhanced: false,
    },
    verificationPlan,
    readiness,
    crossPaperSynthesis,
    crossPaperAnalysis,
    submissionCandidate,
    thesis,
    sections,
    researchGaps: gaps,
    writingDirections: directions,
    proposalBlueprint,
    mentorDashboard,
    reviewDraft: structuredDraft,
    qualityWarnings: unique([
      ...buildQualityWarnings(activeCards, clusters),
      excludedPaperCount
        ? `${excludedPaperCount} 篇文献与当前研究主题不匹配，未用于本次结论、空白和综述草稿。`
        : "",
    ]).filter(Boolean),
  };
  enforcePackageEvidenceBoundary(localPackage, activeCards);
  localPackage.outputAudit = auditReviewOutput(localPackage, activeCards);
  localPackage.overallGate = buildUnifiedReviewGate(localPackage);

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "running",
    stage: "verifying",
    processedItems: papers.length,
    totalItems: papers.length,
    message: "本地证据矩阵已经生成，正在检查研究空白、引用边界和段落可读性。",
  });

  if (activeCards.length > 30 && !body.forceAi) {
    localPackage.qualityWarnings = unique([
      ...localPackage.qualityWarnings,
      `本次覆盖 ${activeCards.length} 篇主题匹配文献：系统先做聚类和质量筛选，再把最核心的文献卡压缩给真实 AI，避免长文献包导致模型跑偏。`,
    ]).slice(0, 8);
  }

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "running",
    stage: "ai_analysis",
    processedItems: papers.length,
    totalItems: papers.length,
    message: "正在用 AI 比较跨文献观点、方法差异和可验证研究空白。",
  });
  const enhancedPackage = await enhanceWithRealAi({
    localPackage,
    cards: activeCards,
    clusters,
    researchTopic,
    userId,
    workspaceId,
  });
  const result = enhancedPackage || localPackage;
  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "completed",
    stage: "completed",
    processedItems: papers.length,
    totalItems: papers.length,
    resultUrl: "/review",
    message: `综述材料已经生成，总体准备度 ${result.overallGate?.score ?? result.readiness.score} 分；请先处理未通过的质量门槛。`,
  });
  return NextResponse.json({ ...result, backgroundTaskId: backgroundTask.id });
  } catch (error) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      resultUrl: "/review",
      message: "综述材料没有完成，已选择的文献和原始证据不会丢失。",
      error: error instanceof Error ? error.message : "综述生成失败",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "综述生成失败" }, { status: 500 });
  }
}

async function loadReviewPapers(userId: string, paperIds: string[]) {
  return prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    select: {
      id: true,
      title: true,
      fileName: true,
      abstract: true,
      journal: true,
      publisher: true,
      year: true,
      keywords: true,
      status: true,
      ocrStatus: true,
      extractedText: true,
      pdfText: true,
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
      relevanceToUser: true,
      authors: { include: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
      excerpts: {
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, content: true, comment: true, note: true, pageNumber: true, writingUse: true, sourceSection: true, tags: true },
      },
      evidenceLinks: {
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, originalText: true, chineseExplanation: true, paperPosition: true, relevanceNote: true, excerptId: true },
      },
      evidences: {
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, originalText: true, explanationZh: true, pageNumber: true, writingUse: true, relationToTopic: true, credibilityNote: true, excerptId: true },
      },
      keyInfoExtractions: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, resultJson: true, status: true },
      },
      _count: {
        select: {
          excerpts: true,
          evidenceLinks: true,
          evidences: true,
          knowledgeNodes: true,
        },
      },
    },
    orderBy: [{ year: "desc" }, { updatedAt: "desc" }],
  });
}

async function loadReviewClaims(userId: string, paperIds: string[]) {
  if (!paperIds.length) return [];
  return prisma.claim.findMany({
    where: {
      userId,
      OR: [
        { evidences: { some: { paperId: { in: paperIds } } } },
        { evidenceLinks: { some: { paperId: { in: paperIds } } } },
      ],
    },
    select: {
      id: true,
      title: true,
      topic: true,
      statement: true,
      explanation: true,
      tags: true,
      applicableSection: true,
      evidences: {
        select: {
          id: true,
          originalText: true,
          explanationZh: true,
          pageNumber: true,
          writingUse: true,
          tags: true,
          credibilityNote: true,
          excerpt: { select: { pageNumber: true } },
          paper: {
            select: {
              id: true,
              title: true,
              year: true,
              journal: true,
              doi: true,
              authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
            },
          },
        },
      },
      evidenceLinks: {
        select: {
          id: true,
          originalText: true,
          chineseExplanation: true,
          paperPosition: true,
          relevanceNote: true,
          excerpt: { select: { pageNumber: true } },
          paper: {
            select: {
              id: true,
              title: true,
              year: true,
              journal: true,
              doi: true,
              authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
            },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
}

function buildPaperSourceCorpus(paper: Pick<ReviewPaper, "title" | "abstract" | "keywords" | "extractedText" | "pdfText">) {
  return buildGroundingCorpus(paper.title, paper.abstract, paper.keywords, paper.extractedText, paper.pdfText);
}

function filterReviewClaimsByAuthenticEvidence(claims: ReviewClaim[], papers: ReviewPaper[]): ReviewClaim[] {
  const corpora = new Map(papers.map((paper) => [paper.id, buildPaperSourceCorpus(paper)]));
  return claims.map((claim) => ({
    ...claim,
    evidences: claim.evidences.filter((evidence) => {
      const corpus = corpora.get(evidence.paper.id) || "";
      return isAuthenticSourceEvidence(evidence.originalText, corpus);
    }),
    evidenceLinks: claim.evidenceLinks.filter((evidence) => {
      const corpus = corpora.get(evidence.paper.id) || "";
      return isAuthenticSourceEvidence(evidence.originalText, corpus);
    }),
  }));
}

function toPaperCard(paper: ReviewPaper): PaperCard {
  const keyInfo = parseKeyInfo(paper);
  const frontMatterText = compactText([paper.title, paper.keywords, paper.abstract].filter(Boolean).join("\n"), 5200);
  const text = compactText([paper.title, paper.keywords, paper.abstract, paper.extractedText || paper.pdfText].filter(Boolean).join("\n"), 9000);
  const authors = paper.authors.map((item) => item.author.name).filter(Boolean).join("; ");
  const evidenceCandidates = buildPaperEvidenceCandidates(paper);
  const evidenceCount = evidenceCandidates.length;
  const health = analyzePaperHealth({
    ...paper,
    authorNames: paper.authors.map((item) => item.author.name),
    excerpts: placeholder(paper._count.excerpts),
    evidenceLinks: placeholder(paper._count.evidenceLinks),
    evidences: placeholder(paper._count.evidences),
    knowledgeNodes: placeholder(paper._count.knowledgeNodes),
  });
  const reviewed = health.checks.some((item) => item.id === "reviewed" && item.ok);
  const pendingKeyInfo = (paper.keyInfoExtractions || []).some(
    (extraction) => (extraction.status === "pending" || extraction.status === "needs_review") && hasReviewableCoreSuggestion(extraction.resultJson),
  );

  const card: PaperCard = {
    id: paper.id,
    title: clean(normalizeReviewPaperTitle(paper.title), "未命名文献", 180),
    authors: clean(authors, "作者待确认", 120),
    year: paper.year ? String(paper.year) : "年份待确认",
    journal: cleanJournal(paper.journal),
    scopeText: frontMatterText,
    topic: safeFirstUseful([keyInfo.researchTopic, paper.researchTopic, inferTopic(text)], "topic"),
    theory: safeFirstUseful([keyInfo.theoreticalBases, inferTheory(frontMatterText)], "theory"),
    method: safeFirstUseful([keyInfo.researchMethods, inferMethod(frontMatterText)], "method"),
    data: safeFirstUseful([keyInfo.dataSources, paper.dataSources, inferData(frontMatterText)], "data"),
    variables: safeFirstUseful([keyInfo.coreVariables, paper.coreVariables, inferVariables(text)], "variables"),
    hypothesis: safeFirstUseful([keyInfo.researchHypotheses, paper.researchHypotheses], "hypothesis"),
    finding: safeFirstUseful([keyInfo.mainFindings, paper.mainFindings, paper.mainArguments, inferFinding(text)], "finding"),
    contribution: safeFirstUseful([keyInfo.academicContribution, paper.academicContribution, paper.innovations], "contribution"),
    limitation: safeFirstUseful([keyInfo.limitations, paper.limitations], "limitation"),
    explicitGap: safeFirstUseful([keyInfo.researchGaps, paper.researchGaps], "gap"),
    future: safeFirstUseful([keyInfo.futureDirections, paper.futureDirections], "future"),
    studyType: normalizePaperStudyType(
      keyInfo.studyType,
      classifyPaperEvidenceMode({
        title: paper.title,
        abstract: paper.abstract,
        sourceText: text,
      }),
    ),
    evidenceCount,
    score: health.score,
    reviewed,
    pendingKeyInfo,
    excellent: health.isExcellent,
    textQuality: paper.ocrStatus === "needs_ocr" || health.score < 55 ? "weak" : health.score >= 82 ? "good" : "usable",
    evidenceCandidates,
  };
  return sanitizePaperCardDomain(card, text);
}

function hasReviewableCoreSuggestion(resultJson: string) {
  try {
    const payload = JSON.parse(resultJson || "{}") as Record<string, unknown>;
    const sources = payload.sources && typeof payload.sources === "object" && !Array.isArray(payload.sources) ? (payload.sources as Record<string, unknown>) : {};
    return ["researchTopic", "researchMethods", "mainFindings"].some((field) => {
      const source = sources[field] && typeof sources[field] === "object" && !Array.isArray(sources[field]) ? (sources[field] as Record<string, unknown>) : {};
      const suggestion = clean(String(payload[field] ?? source.suggestion ?? ""), "", 360);
      const reviewStatus = String(source.reviewStatus ?? "");
      return Boolean(suggestion) && !/^(blocked|not_applicable|adopted)$/i.test(reviewStatus);
    });
  } catch {
    return false;
  }
}

function normalizePaperStudyType(value: unknown, fallback: unknown): PaperStudyType {
  const normalized = String(value || fallback || "unknown").trim().toLowerCase();
  if (normalized === "empirical") return "empirical";
  if (normalized === "theoretical") return "theoretical";
  if (normalized === "review") return "review";
  return "unknown";
}

function sanitizePaperCardDomain(card: PaperCard, sourceText: string): PaperCard {
  const methodTerms = filterCompatibleReviewTerms(splitReviewTerms(card.method), card, sourceText, "method");
  const dataTerms = filterCompatibleReviewTerms(splitReviewTerms(card.data), card, sourceText, "data");
  const variableTerms = filterCompatibleReviewTerms(splitReviewTerms(card.variables), card, sourceText, "variables");

  return {
    ...card,
    method: methodTerms.join("；"),
    data: dataTerms.join("；"),
    variables: variableTerms.join("；"),
  };
}

function splitReviewTerms(value: string) {
  return clean(value, "", 720)
    .split(/[;；、，,\/|]+/)
    .map((item) => clean(item, "", 80))
    .filter(Boolean)
    .filter((item) => !/^(待确认|未识别|暂缺|不适用|unknown|null)$/i.test(item));
}

function filterCompatibleReviewTerms(terms: string[], card: PaperCard, sourceText: string, kind: "method" | "data" | "variables") {
  return unique(terms.filter((term) => isReviewTermCompatibleWithPaper(term, card, sourceText, kind))).slice(0, 8);
}

function isReviewTermCompatibleWithPaper(term: string, card: PaperCard, sourceText: string, kind: "method" | "data" | "variables") {
  const normalized = clean(term, "", 120).toLowerCase();
  const evidenceText = `${card.title} ${card.journal} ${card.topic} ${sourceText}`.toLowerCase();

  if (kind === "data" && !isUsableReviewDataSource(normalized)) return false;

  if (/(风险游戏|共担游戏|模拟游戏|实验经济|risk game|risk experiment|risk-sharing experiment|risk sharing experiment)/i.test(normalized)) {
    return /(风险游戏|共担游戏|模拟游戏|黄球|白球|抽球|共担风险|风险共担|risk game|risk-sharing experiment|risk sharing experiment)/i.test(evidenceText);
  }

  if (/(风险偏好|风险厌恶|共担风险|风险共担|risk preference|risk aversion|risk sharing)/i.test(normalized)) {
    return /(风险偏好|风险厌恶|共担风险|风险共担|risk preference|risk aversion|risk sharing)/i.test(evidenceText);
  }

  if (/(cfps|中国家庭追踪调查)/i.test(normalized)) {
    return /(cfps|中国家庭追踪调查|家庭追踪)/i.test(evidenceText);
  }

  if (/(chfs|中国家庭金融调查)/i.test(normalized)) {
    return /(chfs|中国家庭金融调查|家庭金融调查)/i.test(evidenceText);
  }

  if (/(charls|中国健康与养老追踪调查)/i.test(normalized)) {
    return /(charls|中国健康与养老追踪调查|健康与养老追踪)/i.test(evidenceText);
  }

  if (/(did|双重差分|准自然实验|自然实验)/i.test(normalized)) {
    return /(did|双重差分|准自然实验|自然实验|政策试点|试点政策|treatment|control|difference-in-differences)/i.test(evidenceText);
  }

  if (/(psm|倾向得分匹配)/i.test(normalized)) {
    return /(psm|倾向得分匹配|propensity score)/i.test(evidenceText);
  }

  if (/(iv|工具变量)/i.test(normalized)) {
    return /(iv|工具变量|内生性|instrumental variable)/i.test(evidenceText);
  }

  if (/(dea|malmquist|sbm|全要素生产率|tfp|gtfp)/i.test(normalized)) {
    return /(dea|malmquist|sbm|全要素生产率|tfp|gtfp|green total factor|生产率)/i.test(evidenceText);
  }

  if (/(空间计量|空间杜宾|空间溢出|sdm|sar|sem)/i.test(normalized)) {
    return /(空间计量|空间杜宾|空间溢出|sdm|sar|sem|spatial)/i.test(evidenceText);
  }

  if (/(面板|panel)/i.test(normalized)) {
    return /(面板|panel|省级|县域|地级市|年度数据|统计年鉴|固定效应|fixed effects?)/i.test(evidenceText);
  }

  if (/(问卷|调查|访谈|实地|survey|interview|field)/i.test(normalized)) {
    return /(问卷|调查|访谈|实地|样本|农户调研|survey|interview|field|sample)/i.test(evidenceText);
  }

  if (kind === "data" && /(数据|样本|database|dataset)/i.test(normalized)) {
    return /(数据|样本|数据库|年鉴|统计|调查|访谈|dataset|database|sample)/i.test(evidenceText);
  }

  return true;
}

function buildPaperEvidenceCandidates(paper: ReviewPaper): EvidenceCandidate[] {
  const paperTitle = clean(paper.title, "未命名文献", 180);
  const corpus = buildPaperSourceCorpus(paper);
  const excerpts = (paper.excerpts || []).map((excerpt) => ({
    id: `excerpt:${excerpt.id}`,
    paperId: paper.id,
    paperTitle,
    type: "excerpt" as const,
    text: clean(excerpt.content, "", 420),
    explanation: clean(excerpt.comment || excerpt.note || excerpt.tags || "", "用户保存的原文摘录。", 220),
    pageNumber: excerpt.pageNumber,
    writingUse: excerpt.writingUse,
    sourceSection: excerpt.sourceSection,
  }));
  const links = (paper.evidenceLinks || []).map((link) => ({
    id: `claim_link:${link.id}`,
    paperId: paper.id,
    paperTitle,
    type: "claim_link" as const,
    text: clean(link.originalText, "", 420),
    explanation: clean(link.chineseExplanation || link.relevanceNote || "", "已加入观点证据链的原文证据。", 220),
    pageNumber: null,
    writingUse: link.paperPosition,
    sourceSection: link.paperPosition,
  }));
  const evidences = (paper.evidences || []).map((evidence) => ({
    id: `evidence:${evidence.id}`,
    paperId: paper.id,
    paperTitle,
    type: "evidence" as const,
    text: clean(evidence.originalText, "", 420),
    explanation: clean(evidence.explanationZh || evidence.relationToTopic || evidence.credibilityNote || "", "已保存的证据链材料。", 220),
    pageNumber: evidence.pageNumber,
    writingUse: evidence.writingUse,
    sourceSection: evidence.writingUse,
  }));
  const keyInfoSources = buildKeyInfoSourceCandidates(paper, paperTitle);
  return uniqueEvidenceCandidates([...links, ...evidences, ...excerpts, ...keyInfoSources])
    .filter((candidate) => !isGeneratedReviewEvidencePlaceholder(candidate.text))
    .filter((candidate) => isAuthenticSourceEvidence(candidate.text, corpus))
    .map(normalizeEvidenceCandidateForReview)
    .filter(isEvidenceCandidateUsable)
    .slice(0, 12);
}

function buildKeyInfoSourceCandidates(paper: ReviewPaper, paperTitle: string): EvidenceCandidate[] {
  const fieldLabels: Record<string, string> = {
    mainFindings: "主要结论",
    mainArguments: "主要观点",
    secondaryArguments: "次要观点",
    researchMethods: "研究方法",
    academicContribution: "学术贡献",
    limitations: "局限性",
    researchGaps: "研究空白",
  };
  const extraction = (paper.keyInfoExtractions || []).find((item) => /^(confirmed|pending|needs_review)$/i.test(item.status || ""));
  if (!extraction) return [];
  try {
    const payload = JSON.parse(extraction.resultJson || "{}") as Record<string, unknown> & {
      sources?: Record<string, { sourceText?: string; sourceSection?: string }>;
    };
    return Object.entries(fieldLabels).flatMap(([field, label]) => {
      const source = payload.sources?.[field];
      const sourceText = clean(source?.sourceText, "", 520);
      const value = clean(String(payload[field] ?? ""), "", 320) || inferReviewSuggestionFromSource(field, sourceText);
      if (!value || !sourceText || /待补证据|未定位|无法定位/.test(String(source?.sourceSection || ""))) return [];
      if (syntheticEvidenceReason(sourceText) || !isAuthenticSourceEvidence(sourceText, buildPaperSourceCorpus(paper))) return [];
      if (!doesEvidenceSupportField(field, value, sourceText)) return [];
      return [{
        id: `key_info:${extraction.id}:${field}`,
        paperId: paper.id,
        paperTitle,
        type: "key_info" as const,
        text: sourceText,
        explanation: `该原文是 AI 候选“${label}：${value}”的定位依据，核验时应检查研究对象、方法和适用边界是否一致。`,
        pageNumber: null,
        writingUse: field === "researchMethods" ? "方法比较" : "文献综述",
        sourceSection: clean(source?.sourceSection, "来源段待核", 80),
      }];
    });
  } catch {
    return [];
  }
}

function normalizeEvidenceCandidateForReview(candidate: EvidenceCandidate): EvidenceCandidate {
  const rawText = clean(candidate.text, "", 640);
  const bestSentence = selectBestEvidenceSentence(rawText);
  const text = bestSentence || clean(rawText, "", 320);
  return {
    ...candidate,
    text,
    explanation: clean(candidate.explanation, candidate.type === "excerpt" ? "用户保存的原文摘录。" : "已保存的证据材料。", 220),
  };
}

function isEvidenceCandidateUsable(candidate: EvidenceCandidate) {
  const text = clean(candidate.text, "", 420);
  const explanation = clean(candidate.explanation, "", 260);
  if (text.length < 18) return false;
  if (!isReadableReviewEvidenceText(text)) return false;
  if (isGeneratedReviewEvidencePlaceholder(text)) return false;
  if (isReviewNoise(text) || looksLikeBrokenExtractionFragment(text)) return false;
  if (looksLikeEvidenceNoise(text)) return false;
  if (/^(候选观点|待确认观点|AI\s*建议|AI\s*核验任务)[：:]/i.test(text)) return false;
  if (!assessEvidenceSupportQuality({ originalText: text, explanation }).ok) return false;
  const signalScore = scoreAcademicSignal(text);
  if (signalScore <= 0 && !/(农业|农户|农村|乡村|数字|服务|收入|风险|绿色|韧性|生产率|技术|制度|政策|方法|理论)/.test(text)) return false;
  return true;
}

function selectBestEvidenceSentence(text: string) {
  const cleaned = clean(text, "", 900);
  if (!cleaned || isReviewNoise(cleaned) || looksLikeBrokenExtractionFragment(cleaned)) return "";
  const candidates = splitReviewSentences(cleaned)
    .map((item) => clean(item, "", 320))
    .filter((item) => item.length >= 18 && item.length <= 320)
    .filter((item) => !isReviewNoise(item) && !looksLikeBrokenExtractionFragment(item) && !looksLikeEvidenceNoise(item));
  if (!candidates.length) return cleaned.length <= 260 ? cleaned : "";
  return candidates.sort((left, right) => scoreAcademicSignal(right) - scoreAcademicSignal(left) || right.length - left.length)[0] || "";
}

function splitReviewSentences(text: string) {
  return clean(text, "", 1200)
    .replace(/([。！？!?])\s*/g, "$1\n")
    .replace(/([.;])\s+(?=[A-Z\u4e00-\u9fa5])/g, "$1\n")
    .split(/\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function scoreAcademicSignal(text: string) {
  const value = clean(text, "", 360);
  let score = 0;
  if (/(研究发现|结果表明|实证结果|研究表明|本文发现|本文认为|表明|显示|说明|发现|影响|促进|抑制|提高|降低|机制|路径|作用|效应|显著|不足|局限|未来|建议|reveals?|finds?|results?|shows?|suggests?|indicates?|effects?|impacts?|mechanisms?|limitations?|future)/i.test(value)) score += 4;
  if (/(理论|方法|数据|模型|变量|假设|样本|识别|稳健性|异质性|中介|调节|DID|固定效应|回归|panel|regression|model|method|data|variable|hypothesis)/i.test(value)) score += 2;
  if (/(农业|农户|农民|农村|乡村|数字|服务|收入|风险|绿色|韧性|生产率|技术|制度|政策)/.test(value)) score += 2;
  if (looksLikeReferenceFragment(value) || hasTooManyNumbers(value)) score -= 5;
  if (looksLikeBrokenExtractionFragment(value)) score -= 8;
  return score;
}

function looksLikeEvidenceNoise(text: string) {
  const value = clean(text, "", 420);
  if (/^\d{1,4}\*?\s*分别表示|括号中(?:的)?为(?:标准差|标准误)|统计水平上显著|显著性水平|标准误差|注：|注:/i.test(value)) return true;
  if (/(Foreign Direct Investment|外商直接投资|\bFDI\b)/i.test(value) && !/(农业|农户|农民|农村|乡村|农机|农产品|服务|数字|收入)/.test(value)) return true;
  if (/(作者简介|基金项目|收稿日期|责任编辑|参考文献|中国图书分类号|文献标识码|doi[:：]|https?:\/\/|www\.)/i.test(value)) return true;
  if (/^(表|图)\s*\d+|^Table\s+\d+/i.test(value) && value.length < 80) return true;
  if (/^[0-9.,;:()\s%*-]+$/.test(value)) return true;
  return false;
}

function uniqueEvidenceCandidates(candidates: EvidenceCandidate[]) {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.paperId}:${candidate.text.slice(0, 80)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildThemeClusters(cards: PaperCard[], researchTopic: string): ThemeCluster[] {
  const groups = new Map<string, PaperCard[]>();
  for (const card of cards) {
    const label = normalizeClusterLabel(card, researchTopic);
    groups.set(label, [...(groups.get(label) || []), card]);
  }

  return Array.from(groups.entries())
    .map(([label, papers], index) => {
      const evidenceCount = papers.reduce((sum, paper) => sum + paper.evidenceCount, 0);
      const theories = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.theory), "theory"), label, "theory", 3);
      const methods = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.method), "method"), label, "method", 4);
      const dataSources = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.data), "data"), label, "data", 4);
      const findings = unique(papers.map((paper) => normalizeFieldForReview(paper.finding, "finding")).filter(isUseful)).slice(0, 4);
      const gaps = unique([...papers.map((paper) => normalizeFieldForReview(paper.explicitGap, "gap")), ...papers.map((paper) => normalizeFieldForReview(paper.future, "future"))].filter(isUseful)).slice(0, 4);
      const score = Math.min(100, papers.length * 12 + evidenceCount * 5 + theories.length * 5 + methods.length * 4 + gaps.length * 4);
      return { id: `cluster-${index + 1}`, label, papers, theories, methods, dataSources, findings, gaps, evidenceCount, score };
    })
    .sort((a, b) => b.score - a.score || b.papers.length - a.papers.length);
}

function buildResearchGaps(clusters: ThemeCluster[], cards: PaperCard[], researchTopic: string) {
  const strongClusters = clusters.slice(0, 6);
  const gaps = strongClusters.flatMap((sourceCluster, index) => {
    const title = gapTitle(sourceCluster.label, researchTopic);
    const cluster = narrowThemeClusterForGap(sourceCluster, title);
    if (!cluster.papers.length) return [];
    const weakMethods = cluster.methods.length <= 1;
    const weakTheory = cluster.theories.length <= 1;
    const maturity = assessGapMaturity(cluster);
    const cssciGate = evaluateCssciReviewGate(cluster, maturity);
    const assessment = harmonizeGapAssessment(maturity, cssciGate);
    const finalGate: ReturnType<typeof evaluateCssciReviewGate> = {
      ...cssciGate,
      score: assessment.score,
      level: assessment.level as "ready" | "candidate" | "reading",
      verdict: `${assessment.label}（${assessment.score}/100）：${assessment.decision}`,
    };
    const evidenceLevel: "high" | "medium" | "low" = assessment.level === "ready" ? "high" : assessment.level === "candidate" ? "medium" : "low";
    const whyGap = [
      `${cluster.label}已有 ${cluster.papers.length} 篇文献进入本地库，但现有材料尚未形成清晰的机制比较、边界条件和可检验命题。`,
      weakTheory ? "理论解释线索偏薄，容易停留在政策或现象描述。" : `已有 ${cluster.theories.slice(0, 3).join("、")} 等理论线索，但它们之间的适用边界还没有被系统比较。`,
      weakMethods ? "方法路径较集中，缺少不同识别策略或数据口径之间的互证。" : `方法上已经出现 ${cluster.methods.slice(0, 3).join("、")}，可以进一步比较结论差异来自方法、数据还是研究对象。`,
      `判断依据：${maturity.reasons.join("；")}。`,
    ].filter(Boolean).join("");
    return [{
      id: `gap-${index + 1}`,
      title,
      cluster: cluster.label,
      whyGap,
      whyTopJournal:
        "CSSCI 中文综述不能只概括“已有研究发现了什么”，还要回答“为什么这些发现还不足以构成稳固共识”。这个切口适合把理论机制、数据识别、政策场景和中国经验放在同一框架里比较。",
      suggestedQuestion: buildResearchQuestion(cluster, researchTopic),
      feasibleDesign: buildFeasibleDesign(cluster, weakMethods, weakTheory),
      dataAndMethod: buildDataMethodSuggestion(cluster, cards),
      risk: buildGapRisk(maturity, finalGate),
      nextEvidence: buildNextEvidence(cluster),
      evidenceSummary: buildGapEvidenceSummary(cluster),
      writableParagraph: buildGapWritableParagraph(cluster, title, evidenceLevel),
      missingLiterature: buildMissingLiteratureList(cluster),
      counterEvidenceQueries: buildCounterEvidenceQueries(cluster, researchTopic),
      evidenceCandidates: findGapEvidenceCandidates(cluster, title),
      evidenceLevel,
      formalParagraphReady: false,
      verifiedSynthesisIds: [] as string[],
      pendingSynthesisIds: [] as string[],
      paragraphBoundary: "尚未绑定经过用户确认的跨文献判断，因此不能作为正式综述段落。",
      maturityScore: assessment.score,
      maturityLabel: assessment.label,
      maturityDecision: assessment.decision,
      maturityReasons: maturity.reasons,
      cssciReviewGate: finalGate,
      writability: `${finalGate.verdict}。${
        evidenceLevel === "high"
          ? "可作为综述段落主线，但正式写作前仍需核对原文页码和语境。"
          : evidenceLevel === "medium"
            ? "可作为综述段落候选，需要再补同主题证据或反例文献。"
            : "只适合作为选题线索，暂不建议写成确定结论。"
      }`,
      verificationAction: finalGate.upgradeActions[0] || maturity.nextAction,
      relatedPapers: cluster.papers.slice(0, 8).map((paper) => ({ id: paper.id, title: paper.title, year: paper.year, journal: paper.journal })),
    }];
  });

  return gaps.length ? gaps : [fallbackGap(cards, researchTopic)];
}

function applyCrossPaperBoundaryToGaps(gaps: ReturnType<typeof buildResearchGaps>, synthesis: CrossPaperSynthesis) {
  return gaps.map((gap) => {
    const confirmed = synthesis.confirmed.filter((item) => synthesisMatchesGap(item, gap));
    const pending = synthesis.pending.filter((item) => synthesisMatchesGap(item, gap));
    const formalParagraphReady = gap.evidenceLevel !== "low" && confirmed.length > 0;
    const verifiedSynthesisIds = confirmed.map((item) => item.id);
    const pendingSynthesisIds = pending.map((item) => item.id);
    const paragraphBoundary = formalParagraphReady
      ? `本段只使用 ${confirmed.length} 条已确认跨文献判断；覆盖 ${new Set(confirmed.flatMap((item) => item.evidence.map((source) => source.paperId))).size} 篇独立文献，仍需核对方法、样本与页码边界。`
      : pending.length
        ? `已匹配 ${pending.length} 条跨文献候选判断，但尚未由用户确认，系统不会把它们写成领域共识。`
        : "尚未匹配到经过用户确认的跨文献判断，当前只能作为补证与核验任务。";
    const writableParagraph = formalParagraphReady
      ? confirmed.map((item) => item.paragraph).filter(Boolean).join("\n\n")
      : buildGapVerificationTask(gap, pending, paragraphBoundary);

    return {
      ...gap,
      formalParagraphReady,
      verifiedSynthesisIds,
      pendingSynthesisIds,
      paragraphBoundary,
      writableParagraph,
      writability: formalParagraphReady
        ? `可以进入可编辑综述草稿：已绑定 ${confirmed.length} 条用户确认的跨文献判断。${paragraphBoundary}`
        : `暂不能作为正式综述段落。${paragraphBoundary}`,
      verificationAction: formalParagraphReady
        ? "打开已确认判断的原文来源，逐条核对页码、样本、方法和适用边界。"
        : pending[0]?.verificationHref
          ? `先打开“${pending[0].title}”核对判断、原文、来源和页码，确认后重新生成。`
          : gap.verificationAction,
    };
  });
}

function synthesisMatchesGap(
  item: CrossPaperSynthesis["confirmed"][number] | CrossPaperSynthesis["pending"][number],
  gap: ReturnType<typeof buildResearchGaps>[number],
) {
  const gapText = `${gap.cluster} ${gap.title} ${gap.suggestedQuestion}`;
  const synthesisText = `${item.topic} ${item.title} ${item.statement}`;
  if (gap.cluster && (synthesisText.includes(gap.cluster) || item.topic.includes(gap.cluster))) return true;
  return gapTitleSimilarity(gapText, synthesisText) >= 0.22;
}

function buildGapVerificationTask(
  gap: ReturnType<typeof buildResearchGaps>[number],
  pending: CrossPaperSynthesis["pending"],
  boundary: string,
) {
  const firstPending = pending[0];
  return [
    "暂不生成正式综述段落。当前主题簇有文献和证据线索，但尚未通过跨文献人工确认闸门。",
    `原因：${boundary}`,
    firstPending
      ? `核验任务 1：核对候选判断“${firstPending.title}”是否准确概括了 ${firstPending.paperCount} 篇文献，并检查每条原文与解释是否一致。`
      : `核验任务 1：从“${gap.cluster}”相关文献中选出至少 2 篇独立文献，把相近发现整理为同一条候选观点。`,
    "核验任务 2：为每篇支撑文献保留原文、页码、中文解释和研究情境；存在反例时一并加入。",
    `核验任务 3：确认跨文献判断后重新生成，再决定“${gap.title}”能否进入综述正文。`,
  ].join("\n");
}

function narrowThemeClusterForGap(cluster: ThemeCluster, gapTitleText: string): ThemeCluster {
  const papers = cluster.papers.filter((paper) =>
    supportPaperLooksRelatedToGap(paper.title, {
      cluster: cluster.label,
      title: gapTitleText,
    }),
  );
  if (!papers.length) return { ...cluster, papers: [], evidenceCount: 0, score: 0 };
  const evidenceCount = papers.reduce((sum, paper) => sum + paper.evidenceCount, 0);
  const theories = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.theory), "theory"), cluster.label, "theory", 3);
  const methods = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.method), "method"), cluster.label, "method", 4);
  const dataSources = filterReviewLabelsForCluster(canonicalReviewLabels(papers.map((paper) => paper.data), "data"), cluster.label, "data", 4);
  const findings = unique(papers.map((paper) => normalizeFieldForReview(paper.finding, "finding")).filter(isUseful)).slice(0, 4);
  const gaps = unique(
    [...papers.map((paper) => normalizeFieldForReview(paper.explicitGap, "gap")), ...papers.map((paper) => normalizeFieldForReview(paper.future, "future"))].filter(isUseful),
  ).slice(0, 4);
  const score = Math.min(100, papers.length * 12 + evidenceCount * 5 + theories.length * 5 + methods.length * 4 + gaps.length * 4);
  return { ...cluster, papers, theories, methods, dataSources, findings, gaps, evidenceCount, score };
}

function assessGapMaturity(cluster: ThemeCluster): GapMaturity {
  const paperCount = cluster.papers.length;
  const evidenceCount = cluster.evidenceCount;
  const theoryCount = cluster.theories.filter(isUseful).length;
  const methodCount = cluster.methods.filter(isUseful).length;
  const findingCount = cluster.findings.filter(isUseful).length;
  const explicitGapCount = cluster.gaps.filter(isUseful).length;
  const reviewedCount = cluster.papers.filter((paper) => paper.reviewed).length;
  const excellentCount = cluster.papers.filter((paper) => paper.excellent).length;
  const weakTextCount = cluster.papers.filter((paper) => paper.textQuality === "weak").length;
  const candidateEvidenceCount = cluster.papers.reduce((sum, paper) => sum + paper.evidenceCandidates.length, 0);
  const reviewedRatio = paperCount ? reviewedCount / paperCount : 0;

  let score =
    Math.min(24, paperCount * 4) +
    Math.min(30, evidenceCount * 3) +
    Math.min(14, theoryCount * 5) +
    Math.min(12, methodCount * 4) +
    Math.min(8, findingCount * 2) +
    Math.min(8, explicitGapCount * 3) +
    Math.min(8, reviewedCount * 2 + excellentCount * 2) +
    Math.min(6, candidateEvidenceCount);
  score -= Math.min(18, weakTextCount * 4);
  score = Math.max(8, Math.min(98, Math.round(score)));

  const reasons = [
    `${paperCount} 篇相关文献`,
    `${evidenceCount} 条可回溯证据线索`,
    theoryCount ? `${theoryCount} 条理论线索` : "理论线索不足",
    methodCount ? `${methodCount} 类方法线索` : "方法线索不足",
    findingCount ? `${findingCount} 条结论线索` : "结论线索不足",
    explicitGapCount ? `${explicitGapCount} 条空白/未来方向线索` : "缺少明确空白线索",
  ];
  if (weakTextCount) reasons.push(`${weakTextCount} 篇文献文本质量偏弱`);
  if (reviewedCount < Math.min(3, paperCount) || reviewedRatio < 0.25) {
    reasons.push(`人工确认不足：仅 ${reviewedCount}/${paperCount} 篇达到已复核状态`);
    score = Math.min(score, 68);
  }

  const hasWritingBase = paperCount >= 4 && evidenceCount >= 6 && theoryCount >= 1 && methodCount >= 1 && findingCount >= 2 && reviewedCount >= Math.min(3, paperCount) && reviewedRatio >= 0.25;
  const hasCandidateBase = paperCount >= 2 && evidenceCount >= 2 && reviewedCount >= 1 && (theoryCount >= 1 || methodCount >= 1 || findingCount >= 1);

  if (score >= 78 && hasWritingBase) {
    return {
      score,
      level: "high",
      label: "可写主线",
      decision: "可推进为综述主线",
      reasons,
      nextAction: `围绕“${cluster.label}”核对方法段、结果段和结论段，补 1-2 篇反例或边界条件文献后再写入正文。`,
    };
  }

  if (score >= 52 && hasCandidateBase) {
    return {
      score,
      level: "medium",
      label: "候选方向",
      decision: "可作为候选选题继续补证",
      reasons,
      nextAction: `先为“${cluster.label}”补齐原文摘录、理论依据和方法对比，再重新生成综述素材。`,
    };
  }

  return {
    score,
    level: "low",
    label: "阅读任务",
    decision: "暂不建议写成研究空白",
    reasons,
    nextAction: `先阅读并保存“${cluster.label}”相关文献的摘要、方法、结果和结论证据，再判断是否形成空白。`,
  };
}

function evaluateCssciReviewGate(cluster: ThemeCluster, maturity: GapMaturity) {
  const paperCount = cluster.papers.length;
  const evidenceCount = cluster.evidenceCount;
  const theoryCount = cluster.theories.filter(isUseful).length;
  const methodCount = cluster.methods.filter(isUseful).length;
  const dataCount = cluster.dataSources.filter(isUseful).length;
  const findingCount = cluster.findings.filter(isUseful).length;
  const explicitGapCount = cluster.gaps.filter(isUseful).length;
  const reviewedCount = cluster.papers.filter((paper) => paper.reviewed).length;
  const candidateEvidenceCount = cluster.papers.reduce((sum, paper) => sum + paper.evidenceCandidates.length, 0);
  const boundarySignalCount = cluster.gaps.filter((gap) => /(不足|局限|边界|异质|争议|不一致|未来|反例|情境|条件|不显著)/.test(gap)).length;

  const checks = [
    {
      name: "问题重要性",
      status: paperCount >= 3 || cluster.score >= 45 ? "pass" : "weak",
      finding: paperCount >= 3 ? `已有 ${paperCount} 篇相关文献，说明不是孤立材料。` : "相关文献偏少，暂时更像阅读线索。",
      fix: "至少补 3-5 篇同主题核心文献，再判断是否值得写。",
    },
    {
      name: "贡献清晰度",
      status: explicitGapCount >= 2 ? "pass" : explicitGapCount === 1 ? "weak" : "fail",
      finding: explicitGapCount >= 2 ? `已有 ${explicitGapCount} 条空白或未来方向线索。` : "还没有足够明确的空白线索。",
      fix: "把已有研究的不足拆成理论缺口、方法缺口、数据缺口或边界条件缺口。",
    },
    {
      name: "理论机制",
      status: theoryCount >= 2 ? "pass" : theoryCount === 1 ? "weak" : "fail",
      finding: theoryCount ? `已出现 ${cluster.theories.slice(0, 3).join("、")} 等理论线索。` : "理论机制不足，容易停留在政策描述。",
      fix: "回到理论基础或机制段，补“主体-机制-结果-边界条件”的解释链。",
    },
    {
      name: "数据与方法",
      status: methodCount >= 2 && dataCount >= 1 ? "pass" : methodCount >= 1 || dataCount >= 1 ? "weak" : "fail",
      finding: methodCount || dataCount ? `方法/数据线索：${[...cluster.methods.slice(0, 2), ...cluster.dataSources.slice(0, 2)].join("、") || "待核对"}。` : "方法和数据来源不足，无法支撑可投稿选题。",
      fix: "补样本、时期、变量、识别策略和可复用数据来源。",
    },
    {
      name: "证据厚度",
      status: evidenceCount >= 8 && candidateEvidenceCount >= 4 ? "pass" : evidenceCount >= 3 || candidateEvidenceCount >= 2 ? "weak" : "fail",
      finding: `已有 ${evidenceCount} 条可回溯证据线索，${candidateEvidenceCount} 条可定位候选；只有人工核对后才算正式证据。`,
      fix: "至少补摘要、方法、结果、结论四类原文摘录，重要判断要有两篇以上文献交叉支撑。",
    },
    {
      name: "反例与边界",
      status: boundarySignalCount >= 2 ? "pass" : explicitGapCount >= 1 || methodCount >= 2 ? "weak" : "fail",
      finding: boundarySignalCount >= 2 ? `已有 ${boundarySignalCount} 条局限、边界或未来方向线索。` : "反例、边界条件和相反结论线索不足。",
      fix: "继续查找不显著结论、异质性结论、边界条件文献和最新反例文献。",
    },
    {
      name: "人工复核",
      status: reviewedCount >= Math.min(4, paperCount) ? "pass" : reviewedCount >= 1 ? "weak" : "fail",
      finding: `已复核 ${reviewedCount}/${paperCount} 篇。`,
      fix: "先复核核心文献的题录、摘要、方法、结论和关键证据，再生成正式综述段落。",
    },
    {
      name: "CSSCI 可写性",
      status: maturity.level === "high" && findingCount >= 2 ? "pass" : maturity.level === "medium" || findingCount >= 1 ? "weak" : "fail",
      finding: findingCount ? `${maturity.decision}，已有 ${findingCount} 条结论线索可继续核验。` : `${maturity.decision}，但缺少稳定结论线索。`,
      fix: "只有当问题、理论、方法、证据和反例文献同时站得住，才写成正式空白判断。",
    },
  ] as Array<{ name: string; status: "pass" | "weak" | "fail"; finding: string; fix: string }>;

  const passCount = checks.filter((check) => check.status === "pass").length;
  const weakCount = checks.filter((check) => check.status === "weak").length;
  const failCount = checks.filter((check) => check.status === "fail").length;
  const rawScore = Math.max(12, Math.min(94, passCount * 12 + weakCount * 6 - failCount * 8 + Math.round(maturity.score * 0.3)));
  // A gap cannot be more mature than its weakest evidence layer. This keeps the
  // headline score and the detailed CSSCI gate from contradicting each other.
  const score = Math.min(rawScore, maturity.score);
  const level: "ready" | "candidate" | "reading" = failCount === 0 && passCount >= 6 ? "ready" : failCount <= 2 && passCount + weakCount >= 6 ? "candidate" : "reading";
  const fatalRisks = checks.filter((check) => check.status === "fail").map((check) => `${check.name}未过关：${check.finding}`).slice(0, 4);
  const upgradeActions = checks
    .filter((check) => check.status !== "pass")
    .map((check) => `${check.name}：${check.fix}`)
    .slice(0, 5);
  const verdict =
    level === "ready"
      ? `通过 CSSCI 初筛（${score}/100）：可作为综述主线，但仍要核对原文和反例文献`
      : level === "candidate"
        ? `暂为候选方向（${score}/100）：有研究价值，但需补齐：${checks.filter((check) => check.status !== "pass").map((check) => check.name).slice(0, 3).join("、")}`
        : `暂不宜写成空白（${score}/100）：先按阅读任务补证据、理论和方法`;

  return {
    score,
    level,
    verdict,
    checks,
    fatalRisks,
    upgradeActions,
  };
}

function buildGapRisk(maturity: GapMaturity, gate: ReturnType<typeof evaluateCssciReviewGate>) {
  const base =
    maturity.level === "low"
      ? "当前还只是阅读任务，不适合写成研究空白或结论。"
      : maturity.level === "medium"
        ? "可以作为候选方向，但还不能直接当作稳定学术空白。"
        : "已经具备综述主线雏形，但正式写作前仍需回原文核对页码、语境和引用格式。";
  const fatalRisks = gate.fatalRisks.map((item) => item.replace(/[。；;]+$/g, "")).filter(Boolean);
  const gateRisk = fatalRisks.length ? `审稿风险：${fatalRisks.join("；")}。` : "主要风险在于证据边界、反例文献和适用场景仍需人工核对。";
  return `${base}${gateRisk}`;
}

function buildWritingDirections(clusters: ThemeCluster[], cards: PaperCard[], gaps: ReturnType<typeof buildResearchGaps>, researchTopic: string) {
  const primary = clusters[0];
  const secondary = clusters[1];
  const directions = [
    {
      id: "direction-1",
      title: researchTopic ? `${researchTopic}的机制整合型综述` : `${primary?.label || "核心主题"}的机制整合型综述`,
      pitch: "把散落的文献从“主题罗列”改造成“问题-机制-证据-边界”的综述，重点解释不同研究为什么会得到相近或相反结论。",
      targetStyle: "CSSCI 中文综述型论文",
      coreMechanism: primary ? mechanismSentence(primary) : "先从高频主题中提炼核心机制。",
      empiricalPath: primary ? `围绕 ${primary.methods.join("、") || "现有方法"} 比较数据口径、识别策略和结论边界。` : "先补充方法和数据字段。",
      novelty: gaps[0]
        ? `潜在贡献在于围绕“${gaps[0].title}”系统比较机制、方法和边界条件，而不预设首创性。`
        : "潜在贡献在于从本地文献库中提炼可检验问题，并明确证据边界。",
      neededPapers: primary?.papers.slice(0, 6).map((paper) => paper.title) || cards.slice(0, 6).map((paper) => paper.title),
      warning: "适合先写综述或开题报告，不要在没有原文证据时直接生成正式论文正文。",
    },
    {
      id: "direction-2",
      title: secondary ? `${primary?.label || "核心主题"}与${secondary.label}的交叉切口` : "从单一主题走向交叉问题",
      pitch: "把两个高频主题连接起来，寻找既有研究没有同时解释的机制链条。",
      targetStyle: "可发展为经验研究选题",
      coreMechanism: secondary ? `比较 ${primary?.label || "核心主题"} 与 ${secondary.label} 在理论、方法和结论上的互补关系。` : "先在知识网络中补充第二个可支撑主题。",
      empiricalPath: "优先寻找可度量变量、政策冲击、面板数据或调查数据，避免只停留在概念讨论。",
      novelty: "交叉切口的价值在于提出新的解释框架，而不是给已有主题换一个标题。",
      neededPapers: [...(primary?.papers || []), ...(secondary?.papers || [])].slice(0, 8).map((paper) => paper.title),
      warning: "如果两个主题之间没有共同数据或机制桥梁，就先作为研究备忘，不急于立题。",
    },
    {
      id: "direction-3",
      title: "研究空白导向的可投稿选题清单",
      pitch: "从每个空白倒推研究问题、理论机制、数据与方法，把综述结果转化为论文选题。",
      targetStyle: "开题报告/论文选题",
      coreMechanism: gaps.slice(0, 3).map((gap) => gap.suggestedQuestion).join("；"),
      empiricalPath: gaps[0]?.dataAndMethod || "先补充同主题文献的方法和数据字段。",
      novelty: gaps[0]?.whyTopJournal || "以机制和边界条件提升综述深度。",
      neededPapers: cards.filter((paper) => paper.evidenceCount > 0).slice(0, 8).map((paper) => paper.title),
      warning: "这是选题建议，不是事实结论；需要继续查找反例文献和高质量英文文献。",
    },
  ];

  return directions;
}

function buildProposalBlueprint(
  gaps: ReturnType<typeof buildResearchGaps>,
  directions: ReturnType<typeof buildWritingDirections>,
  clusters: ThemeCluster[],
  cards: PaperCard[],
  researchTopic: string,
) {
  const methodPool = unique(clusters.flatMap((cluster) => cluster.methods)).filter(isUseful).slice(0, 5);
  const theoryPool = unique(clusters.flatMap((cluster) => cluster.theories)).filter(isUseful).slice(0, 5);
  const strongPapers = cards.filter((card) => card.score >= 82 && card.evidenceCount > 0).slice(0, 10);

  return gaps.slice(0, 3).map((gap, index) => {
    const direction = directions[index] || directions[0];
    const related = gap.relatedPapers?.slice(0, 5).map((paper) => `${paper.title}（${paper.year}）`) ?? [];
    return {
      id: `proposal-${index + 1}`,
      title: direction?.title || `${gap.title}的可投稿研究方案`,
      researchQuestion: gap.suggestedQuestion,
      theoreticalMechanism: theoryPool.length
        ? `可先以 ${theoryPool.join("、")} 为解释框架，围绕“${researchTopic || gap.cluster}”建立“理论机制-变量路径-边界条件”的分析链条。`
        : `理论机制仍需补强。建议先回到相关文献，查找作者如何解释“${gap.cluster}”与研究结果之间的关系。`,
      hypotheses: buildProposalHypotheses(gap, researchTopic, cards),
      dataAndMethod:
        gap.dataAndMethod ||
        (methodPool.length ? `可优先比较 ${methodPool.join("、")} 等方法的适配性，再根据数据可得性选择识别策略。` : "方法和数据尚不充分，需要补数据来源、样本范围和识别策略。"),
      contribution: direction?.novelty || `潜在贡献在于把“${gap.cluster}”从一般性现象描述推进到机制解释、证据边界和政策情境比较。`,
      evidenceBase: related.length
        ? `当前可回溯文献线索：${related.join("；")}。`
        : `当前强证据文献包括：${strongPapers.slice(0, 5).map((paper) => paper.title).join("；") || "待补充"}。`,
      risk: gap.risk || direction?.warning || "风险在于文献证据仍可能集中于单一场景，需要补反例文献、英文文献和方法文献。",
      nextStep: gap.verificationAction || "先补 10 篇核心文献、3 篇方法文献和至少 5 条原文证据，再判断是否立题。",
    };
  });
}

function buildProposalHypotheses(
  gap: ReturnType<typeof buildResearchGaps>[number],
  researchTopic: string,
  cards: PaperCard[],
) {
  const relatedIds = new Set((gap.relatedPapers || []).map((paper) => paper.id));
  const explicitHypotheses = unique(
    cards
      .filter((card) => relatedIds.has(card.id) && card.reviewed)
      .map((card) => normalizeFieldForReview(card.hypothesis, "hypothesis"))
      .filter(isUseful),
  ).slice(0, 3);

  const variables = unique(
    cards
      .filter((card) => relatedIds.has(card.id))
      .flatMap((card) => splitReviewTerms(card.variables))
      .filter((item) => item.length >= 2),
  ).slice(0, 4);
  return buildEvidenceBoundHypotheses({
    formalParagraphReady: gap.formalParagraphReady,
    scope: researchTopic || gap.cluster || gap.title,
    explicitHypotheses,
    variables,
  });
}

function buildReviewSections(
  clusters: ThemeCluster[],
  cards: PaperCard[],
  gaps: ReturnType<typeof buildResearchGaps>,
  researchTopic: string,
  crossPaperSynthesis: CrossPaperSynthesis,
) {
  const main = clusters[0];
  const allTheories = unique(clusters.flatMap((cluster) => cluster.theories)).slice(0, 3);
  const allMethods = unique(clusters.flatMap((cluster) => cluster.methods)).slice(0, 4);
  const allFindings = unique(cards.map((card) => card.finding).filter(isUseful)).slice(0, 8);
  return [
    {
      title: "问题谱系：这批文献共同在回答什么",
      purpose: "把文献从单篇摘要提升为共同研究问题。",
      paragraph: researchTopic
        ? `围绕“${researchTopic}”，当前文献主要集中在 ${clusters.slice(0, 4).map((cluster) => cluster.label).join("、")} 等方向。下一步应比较这些主题在理论解释、识别方法和结论边界上的联系，而不能仅凭文献数量形成领域判断。`
        : `当前文献主要集中在 ${clusters.slice(0, 4).map((cluster) => cluster.label).join("、")} 等方向。建议先选择一个最重要的主题作为综述主线，其余主题作为机制、情境或政策含义展开。`,
      evidence: main ? main.papers.slice(0, 4).map((paper) => `${paper.title}（${paper.year}）`) : [],
      gap: main ? `目前 ${main.label} 的文献数量较多，但仍需要区分“事实描述、机制解释、因果识别、政策启示”四类贡献。` : "文献主题尚未形成稳定聚类。",
      nextAction: "先把同主题文献按理论、方法和结论分成三组，而不是按上传顺序阅读。",
    },
    {
      title: "理论机制：哪些解释框架真正有用",
      purpose: "把理论从标签变成解释链条。",
      paragraph: allTheories.length
        ? `已有理论线索包括 ${allTheories.join("、")}。更好的写法不是逐个介绍理论，而是说明每个理论分别解释了研究对象的哪一段机制、哪些条件下会失效。`
        : "当前理论字段仍偏弱。综述里不要硬写理论名，应先回到原文查找作者使用的概念框架、机制解释和假设来源。",
      evidence: clusters.slice(0, 4).flatMap((cluster) => cluster.papers.slice(0, 1).map((paper) => `${cluster.label}：${paper.title}`)),
      gap: "理论空白通常不是“没人研究”，而是已有理论没有解释异质性、边界条件或新技术/新制度带来的机制变化。",
      nextAction: "在知识网络中把理论节点连到支撑文献和原文句，避免理论只停留在标签层面。",
    },
    {
      title: "方法与数据：哪些结论更可信",
      purpose: "从方法角度判断结论可靠性。",
      paragraph: allMethods.length
        ? `方法上已经出现 ${allMethods.join("、")}。综述应比较这些方法分别依赖什么识别假设、适合什么数据结构，以及为什么可能导致结论差异。`
        : "当前方法字段不足。要达到高水平综述，需要补齐数据来源、样本范围、识别策略和变量设定，否则只能停留在一般性摘要。",
      evidence: clusters.slice(0, 5).map((cluster) => `${cluster.label}：${cluster.methods.join("、") || "方法待补"}`),
      gap: "方法空白常常来自数据口径不一致、内生性处理不足、机制变量缺失或异质性讨论薄弱。",
      nextAction: "优先补充核心文献的方法段摘录，把它们放进方法对比表。",
    },
    {
      title: "结论与争议：哪些发现可以写，哪些只能候选",
      purpose: "区分可写结论、候选结论和待核验判断。",
      paragraph: buildFindingsSectionParagraph(clusters, cards, allFindings, crossPaperSynthesis),
      evidence: crossPaperSynthesis.confirmed.length
        ? crossPaperSynthesis.confirmed.flatMap((item) => item.evidence.slice(0, 3).map((source) => `${source.paperTitle}（${source.year}，${source.pageNumber ? `第 ${source.pageNumber} 页` : "页码待核"}）`)).slice(0, 8)
        : cards.filter((card) => card.evidenceCount > 0).slice(0, 6).map((card) => `${card.title}：${card.evidenceCount} 条可回溯证据线索`),
      gap: crossPaperSynthesis.confirmed.length
        ? crossPaperSynthesis.confirmed.map((item) => item.boundary).slice(0, 2).join("；")
        : "没有经过用户确认的跨文献判断时，单篇发现只能作为阅读任务，不适合写成领域共识。",
      nextAction: crossPaperSynthesis.nextAction,
    },
    {
      title: "研究空白与未来方向：从综述走向选题",
      purpose: "把阅读成果转成可写论文的问题意识。",
      paragraph: gaps.length
        ? `最值得推进的空白包括 ${gaps.slice(0, 3).map((gap) => gap.title).join("、")}。这些方向的共同价值在于从“已有研究讲过什么”转向“还有哪段机制没有被充分证明”。`
        : "当前还没有形成稳定空白。建议扩大文献库，并补充高质量英文文献、方法文献和反例文献。",
      evidence: gaps.slice(0, 4).map((gap) => `${gap.title}：${gap.relatedPapers.length} 篇相关文献`),
      gap: "真正可写的空白必须同时满足：理论上有缺口、数据上可验证、方法上能识别、政策或学术上有意义。",
      nextAction: "选择一个空白，继续补 10 篇核心文献和 3 篇方法/数据文献，再决定是否立题。",
    },
  ];
}

function buildFindingsSectionParagraph(
  clusters: ThemeCluster[],
  cards: PaperCard[],
  allFindings: string[],
  crossPaperSynthesis: CrossPaperSynthesis,
) {
  if (crossPaperSynthesis.confirmed.length) {
    return crossPaperSynthesis.confirmed
      .slice(0, 2)
      .map((item) => item.paragraph)
      .filter(Boolean)
      .join("\n\n");
  }
  if (crossPaperSynthesis.pending.length) {
    return `系统找到了 ${crossPaperSynthesis.pending.length} 条由两篇以上文献支撑的候选判断，但它们还没有经过用户确认，因此本节暂不生成“已有研究普遍认为”式正文。下一步应先核对判断、原文、来源和页码，再决定是否写入综述。`;
  }
  const evidenceBacked = cards.filter((card) => card.evidenceCount > 0).length;
  const reviewed = cards.filter((card) => card.reviewed).length;
  if (!allFindings.length) {
    return "当前可靠发现不足。系统不应该为了显得完整而编造结论，应先回原文保存结果段、结论段或关键表格说明。";
  }
  const topLabels = clusters.slice(0, 3).map((cluster) => cluster.label).filter(Boolean);
  const base = `当前库中已有 ${allFindings.length} 条结论线索，其中 ${evidenceBacked} 篇文献带有可回溯证据线索，${reviewed} 篇达到人工复核状态。`;
  const topicText = topLabels.length ? `这些发现主要分布在 ${topLabels.join("、")} 等主题上。` : "";
  const boundary = reviewed < Math.max(3, Math.round(cards.length * 0.2))
    ? "由于人工确认比例仍低，现阶段更适合把它们当作“候选共识”和“待验证争议”，不要直接写成领域定论。"
    : "其中一部分可以转化为综述判断，但仍应在正文中说明支撑文献数量、研究情境和证据边界。";
  return `${base}${topicText}${boundary}写作时应优先把发现整理成“共同结论—相反证据—适用边界”的结构，而不是逐条复述单篇文章。`;
}

function buildReadiness(
  cards: PaperCard[],
  clusters: ThemeCluster[],
  gaps: ReturnType<typeof buildResearchGaps>,
  verificationPlan: ReturnType<typeof buildCoreVerificationPlan>,
  crossPaperSynthesis: CrossPaperSynthesis,
) {
  const strongPapers = cards.filter((card) => card.score >= 82 && card.evidenceCount > 0).length;
  const usableClusters = clusters.filter((cluster) => cluster.papers.length >= 2 && cluster.evidenceCount > 0).length;
  const weakText = cards.filter((card) => card.textQuality === "weak").length;
  const reviewedPapers = cards.filter((card) => card.reviewed).length;
  const excellentPapers = cards.filter((card) => card.excellent).length;
  const reviewedRatio = cards.length ? reviewedPapers / cards.length : 0;
  const excellentRatio = cards.length ? excellentPapers / cards.length : 0;
  const evidenceBackedRatio = cards.length ? cards.filter((card) => card.evidenceCount > 0).length / cards.length : 0;
  const frameworkScore = Math.max(20, Math.min(98, strongPapers * 5 + usableClusters * 12 + gaps.length * 8 + Math.min(cards.length, 30) - weakText * 4));
  const usableGapRatio = gaps.length ? gaps.filter((gap) => gap.evidenceLevel === "high" || gap.evidenceLevel === "medium").length / gaps.length : 0;
  const coreReadyRatio = verificationPlan.targetCount ? verificationPlan.systemReadyCount / verificationPlan.targetCount : 0;
  const coreReviewedRatio = verificationPlan.targetCount ? verificationPlan.completedCount / verificationPlan.targetCount : 0;
  const crossPaperVerificationScore = Math.min(100, Math.round((crossPaperSynthesis.confirmedCount / 3) * 100));
  const systemSynthesisScore = Math.round(
    Math.max(
      12,
      Math.min(98, frameworkScore * 0.48 + evidenceBackedRatio * 18 + coreReadyRatio * 18 + usableGapRatio * 14),
    ),
  );
  const humanVerificationScore = Math.round(
    Math.max(
      0,
      Math.min(
        100,
        coreReviewedRatio * 55 + Math.min(reviewedPapers, 5) / 5 * 8 + excellentRatio * 7 + crossPaperVerificationScore * 0.3,
      ),
    ),
  );
  let verifiedWritingScore = Math.round(systemSynthesisScore * 0.42 + humanVerificationScore * 0.38 + crossPaperVerificationScore * 0.2);
  if (!crossPaperSynthesis.confirmedCount) verifiedWritingScore = Math.min(verifiedWritingScore, crossPaperSynthesis.pendingCount ? 52 : 45);
  else if (crossPaperSynthesis.confirmedCount < 2) verifiedWritingScore = Math.min(verifiedWritingScore, 72);
  if (verificationPlan.completedCount < Math.min(3, verificationPlan.targetCount)) verifiedWritingScore = Math.min(verifiedWritingScore, 68);
  else if (coreReviewedRatio < 0.5) verifiedWritingScore = Math.min(verifiedWritingScore, 82);
  else if (verificationPlan.completedCount < verificationPlan.requiredForDraft) verifiedWritingScore = Math.min(verifiedWritingScore, 90);
  verifiedWritingScore = Math.max(12, Math.min(98, verifiedWritingScore));
  const score = verifiedWritingScore;
  const canDraft = score >= 92 && verificationPlan.completedCount >= verificationPlan.requiredForDraft && crossPaperSynthesis.confirmedCount >= 3;
  const tone = canDraft ? "green" : score >= 55 ? "amber" : "red";
  const label =
    canDraft
      ? "可以写高质量综述初稿"
      : frameworkScore >= 82 && !crossPaperSynthesis.confirmedCount
        ? "框架已成，跨文献共识待确认"
        : frameworkScore >= 82
          ? "框架已成，核心文献待核验"
        : frameworkScore >= 58
          ? "可以搭框架，需补证据"
          : "先补基础信息和证据";
  const summary =
    canDraft
      ? `系统已形成 ${usableClusters} 个主题簇和 ${gaps.length} 个研究空白线索；${verificationPlan.completedCount}/${verificationPlan.targetCount} 篇核心文献已经人工核验，可以进入综述草稿阶段。`
      : frameworkScore >= 82
        ? `系统综合 ${systemSynthesisScore}/100，正文准备 ${verifiedWritingScore}/100。已确认 ${crossPaperSynthesis.confirmedCount} 条跨文献判断，另有 ${crossPaperSynthesis.pendingCount} 条待核验；核心文献完成 ${verificationPlan.completedCount}/${verificationPlan.targetCount} 篇核验。`
        : frameworkScore >= 58
        ? `已有主题基础，但证据、方法或理论字段仍不均衡，且人工确认不足。建议先用本结果选方向，再回到阅读页补证据。`
        : `当前材料更适合做阅读清单，不适合直接写综述。请先修复 OCR、元数据和关键内容卡片。`;
  return {
    score,
    frameworkScore,
    systemSynthesisScore,
    humanVerificationScore,
    crossPaperVerificationScore,
    confirmedCrossPaperCount: crossPaperSynthesis.confirmedCount,
    pendingCrossPaperCount: crossPaperSynthesis.pendingCount,
    verifiedParagraphCount: crossPaperSynthesis.verifiedParagraphCount,
    verifiedWritingScore,
    reviewedPapers,
    reviewedRatio,
    coreReviewedRatio,
    tone,
    label,
    summary,
    nextAction:
      canDraft
        ? "选择一个研究空白，复制综述草稿后按原文逐条核对。"
        : crossPaperSynthesis.pendingCount
          ? crossPaperSynthesis.nextAction
          : frameworkScore >= 82
            ? verificationPlan.nextAction
      : "先补证据、方法和理论，再重新生成。",
  };
}

function buildMentorDashboard(input: {
  cards: PaperCard[];
  clusters: ThemeCluster[];
  gaps: ReturnType<typeof buildResearchGaps>;
  directions: ReturnType<typeof buildWritingDirections>;
  readiness: ReturnType<typeof buildReadiness>;
  researchTopic: string;
}) {
  const evidenceBackedPapers = input.cards.filter((card) => card.evidenceCount > 0).length;
  const highQualityPapers = input.cards.filter((card) => card.score >= 82).length;
  const reviewedPapers = input.cards.filter((card) => card.reviewed).length;
  const highGaps = input.gaps.filter((gap) => gap.evidenceLevel === "high").length;
  const mediumGaps = input.gaps.filter((gap) => gap.evidenceLevel === "medium").length;
  const lowGaps = input.gaps.filter((gap) => gap.evidenceLevel === "low").length;
  const primaryGap = input.gaps.find((gap) => gap.evidenceLevel !== "low") || input.gaps[0];
  const primaryDirection = input.directions[0];
  const topic = input.researchTopic || input.clusters[0]?.label || primaryGap?.cluster || "当前研究方向";
  const canWriteDraft = input.readiness.score >= 90 && (highGaps > 0 || mediumGaps >= 2) && evidenceBackedPapers >= 3;
  const canChooseTopic = input.readiness.score >= 75 && input.gaps.length > 0;
  const verdictTone = canWriteDraft ? "green" : canChooseTopic ? "amber" : "red";
  const verdictLabel = canWriteDraft ? "可以进入高质量综述草稿" : canChooseTopic ? "可以选方向，但还不能直接写正文" : "先补文献和证据";
  const verdictSummary = canWriteDraft
    ? `围绕“${topic}”已经形成 ${input.clusters.length} 个主题簇、${evidenceBackedPapers} 篇带证据文献和 ${highGaps + mediumGaps} 个可继续推进的空白。现在最重要的不是继续堆摘要，而是把最强空白转成问题、机制、方法和证据链。`
    : canChooseTopic
      ? `系统已经能看出“${topic}”的若干候选切口，但证据厚度还不够。建议先把最强 1 个空白当成选题备忘，再回原文补摘录、补反例文献和方法文献。`
      : `当前材料更像阅读清单，还不足以支持稳健的研究判断。请先修复题录、OCR、摘要和关键字段，再生成空白与综述。`;

  return {
    verdict: {
      score: input.readiness.score,
      tone: verdictTone as Tone,
      label: verdictLabel,
      summary: verdictSummary,
      nextAction: canWriteDraft
        ? `优先推进“${primaryGap?.title || topic}”：先核对证据候选，再复制综述草稿进行人工改写。`
        : canChooseTopic
          ? `先围绕“${primaryGap?.title || topic}”补 3 条原文证据和 2 篇反例/边界文献。`
          : "先回到上传与确认页，修复低质量文献，再进入阅读页保存证据。",
    },
    cards: [
      {
        title: "现在能写什么",
        status: canWriteDraft ? "可写综述骨架" : canChooseTopic ? "只能写选题备忘" : "暂不建议写",
        tone: canWriteDraft ? "green" : canChooseTopic ? "amber" : "red",
        body: canWriteDraft
          ? `可以围绕“${primaryGap?.title || topic}”写一段问题谱系或机制综述，但正式正文必须回到原文核对页码。`
          : canChooseTopic
            ? `可以把“${primaryGap?.title || topic}”记为候选研究空白，先不写成确定结论。`
            : "当前还缺少可靠证据和结构化字段，先不要把系统输出当作综述材料。",
        action: canWriteDraft ? "看综述草稿" : canChooseTopic ? "看证据任务" : "先修复文献",
        anchor: canWriteDraft ? "#review-draft-panel" : canChooseTopic ? "#gap-evidence-workspace" : "/library",
      },
      {
        title: "最强研究切口",
        status: primaryGap?.evidenceLevel === "high" ? "证据较强" : primaryGap?.evidenceLevel === "medium" ? "证据中等" : "需补证据",
        tone: primaryGap?.evidenceLevel === "high" ? "green" : primaryGap?.evidenceLevel === "medium" ? "amber" : "red",
        body: primaryGap?.suggestedQuestion || "还没有形成稳定研究问题。",
        action: "看空白详情",
        anchor: "#review-gaps-directions",
      },
      {
        title: "最大短板",
        status: lowGaps > 0 ? `${lowGaps} 个低证据空白` : `${reviewedPapers}/${input.cards.length} 篇已精读`,
        tone: lowGaps > 0 || reviewedPapers < Math.ceil(input.cards.length * 0.5) ? "amber" : "green",
        body:
          lowGaps > 0
            ? "部分空白只有主题或字段线索，缺少原文证据。它们只能作为阅读任务，不能直接写成学术判断。"
            : "主要短板已经不是证据缺口，而是需要继续把理论、方法和数据边界写清楚。",
        action: "补证据",
        anchor: "#gap-evidence-workspace",
      },
      {
        title: "下一篇论文方向",
        status: primaryDirection?.targetStyle || "待形成",
        tone: primaryDirection ? "green" : "amber",
        body: primaryDirection?.pitch || "先选择一个主题簇，再补理论、方法和反例文献。",
        action: "看方案骨架",
        anchor: "#proposal-blueprint",
      },
    ],
    route: [
      `先选一个主切口：${primaryGap?.title || topic}。`,
      `回到阅读页为这个切口补原文证据：优先摘要、理论机制、方法、结果和结论段。`,
      "补相邻文献：至少包括理论文献、方法文献、反例或边界条件文献。",
      "再回综述页刷新结果，把可写段落、证据边界和方案骨架一起导出。",
    ],
    stats: {
      paperCount: input.cards.length,
      highQualityPapers,
      evidenceBackedPapers,
      reviewedPapers,
      highGaps,
      mediumGaps,
      lowGaps,
    },
  };
}

function buildThesis(clusters: ThemeCluster[], gaps: ReturnType<typeof buildResearchGaps>, researchTopic: string) {
  const main = clusters[0];
  return {
    title: researchTopic ? `${researchTopic}研究的综述框架与未来方向` : `${main?.label || "核心领域"}研究的综述框架与未来方向`,
    centralArgument: main
      ? `当前文献已经围绕“${main.label}”形成一定积累，但真正值得写的是机制、证据边界和研究场景之间的差异，而不是简单罗列结论。`
      : "当前文献尚未形成稳定主线，需要先选择一个核心主题。",
    contributionAngle: gaps[0]?.whyTopJournal || "从理论机制、方法识别和研究空白三个层面组织综述。",
    boundary: "本草稿只依据本地文献库生成，不新增不存在的引用；正式写作必须回到原文核对语境、页码和参考文献格式。",
  };
}

function buildDraft(
  thesis: ReturnType<typeof buildThesis>,
  sections: ReturnType<typeof buildReviewSections>,
  gaps: ReturnType<typeof buildResearchGaps>,
  directions: ReturnType<typeof buildWritingDirections>,
  cards: PaperCard[],
) {
  const writableGaps = gaps.filter((gap) => gap.formalParagraphReady);
  const candidateGaps = gaps.filter((gap) => !gap.formalParagraphReady && gap.evidenceLevel !== "low");
  const readingTasks = gaps.filter((gap) => !gap.formalParagraphReady && gap.evidenceLevel === "low");
  const sourceList = cards
    .slice(0, 12)
    .map((card, index) => `${index + 1}. ${card.title}（${card.year}，${card.journal}）`)
    .join("\n");
  const gapDraftBlock = (gap: ReturnType<typeof buildResearchGaps>[number], index: number) =>
    [
      `### ${index + 1}. ${gap.title}`,
      `成熟度：${gap.maturityLabel || evidenceLevelText(gap.evidenceLevel)}${typeof gap.maturityScore === "number" ? `（${gap.maturityScore}/100）` : ""}`,
      `能不能写：${gap.writability}`,
      `为什么是空白：${gap.whyGap}`,
      gap.writableParagraph ? `${gap.formalParagraphReady ? "已确认段落" : "核验任务"}：${gap.writableParagraph}` : "",
      gap.paragraphBoundary ? `成文边界：${gap.paragraphBoundary}` : "",
      `可转化问题：${gap.suggestedQuestion}`,
      `可行设计：${gap.feasibleDesign}`,
      `下一步：${gap.verificationAction}`,
      `风险：${gap.risk}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  const fullDraft = [
    `# ${thesis.title}`,
    "",
    "## 综述主张",
    thesis.centralArgument,
    "",
    "## 可写综述正文草稿",
    ...sections.map((section) => [`### ${section.title}`, section.paragraph, `证据边界：${section.gap}`, `下一步：${section.nextAction}`].join("\n\n")),
    "",
    "## 研究空白与选题方向",
    writableGaps.length ? "### 可写主线：可以优先进入综述段落" : "",
    ...writableGaps.slice(0, 3).map(gapDraftBlock),
    candidateGaps.length ? "### 候选方向：适合继续补证后再写" : "",
    ...candidateGaps.slice(0, 3).map(gapDraftBlock),
    readingTasks.length ? "### 补证任务：暂不写成正式研究空白" : "",
    ...readingTasks.slice(0, 3).map(gapDraftBlock),
    "",
    "## 可发展为论文的方向",
    ...directions.map((direction, index) => [`${index + 1}. ${direction.title}`, direction.pitch, `机制：${direction.coreMechanism}`, `路径：${direction.empiricalPath}`, `提醒：${direction.warning}`].join("\n")),
    "",
    "## 已使用的本地文献线索",
    sourceList || "暂无可列出的文献。",
    "",
    "复核边界：以上是综述素材和研究设计草稿，不是最终论文正文；不要在没有原文证据、页码和正式引用前直接提交。",
  ].join("\n");

  return {
    title: thesis.title,
    abstractLikeSummary: `${thesis.centralArgument} 本综述草稿建议围绕问题谱系、理论机制、方法证据、结论争议和未来方向展开。`,
    outline: sections.map((section) => section.title),
    fullDraft,
    sourceBoundary: thesis.boundary,
  };
}

function evidenceLevelText(level?: "high" | "medium" | "low") {
  if (level === "high") return "可写主线";
  if (level === "medium") return "候选方向";
  return "补证任务";
}

function buildQualityWarnings(cards: PaperCard[], clusters: ThemeCluster[]) {
  const warnings: string[] = [];
  const weakText = cards.filter((card) => card.textQuality === "weak");
  const noEvidence = cards.filter((card) => card.evidenceCount === 0);
  if (weakText.length) warnings.push(`${weakText.length} 篇文献正文质量偏弱，建议先 OCR 或补摘要，否则综述会偏粗。`);
  if (noEvidence.length) warnings.push(`${noEvidence.length} 篇文献没有摘录/证据链，相关结论只能作为候选。`);
  if (clusters.length < 2) warnings.push("主题簇不足，当前更像单主题阅读材料；建议补充相邻理论、方法和反例文献。");
  return warnings;
}

type ReviewSynthesisBundle = {
  id: string;
  label: string;
  evidence: EvidenceCandidate[];
};

type AiCrossPaperSuggestionResponse = {
  items?: Array<{
    bundleId?: string;
    title?: string;
    judgement?: string;
    comparison?: string;
    boundary?: string;
    evidence?: Array<{
      ref?: number;
      explanation?: string;
      role?: "support" | "boundary" | "counter" | "exclude";
      reason?: string;
      confidence?: number;
    }>;
  }>;
  reason?: string;
};

type AiEvidenceRoleSuggestionResponse = {
  items?: Array<{
    claimId?: string;
    evidence?: Array<{
      sourceId?: string;
      role?: "support" | "boundary" | "counter" | "exclude";
      reason?: string;
      confidence?: number;
    }>;
  }>;
  reason?: string;
};

type ReviewEvidenceRoleSource = {
  kind: "evidence" | "claim_link";
  databaseId: string;
  sourceId: string;
  paperId: string;
  paperTitle: string;
  originalText: string;
  explanation: string;
  marker: string;
  storageMarker: string;
};

async function ensureReviewEvidenceRoleSuggestions(input: { reviewClaims: ReviewClaim[] }) {
  const candidates = input.reviewClaims
    .filter((claim) => !hasExactTag(claim.tags, "用户确认"))
    .map((claim) => {
      const rawSources: ReviewEvidenceRoleSource[] = [
        ...(claim.evidences || []).map((source) => ({
          kind: "evidence" as const,
          databaseId: source.id,
          sourceId: `evidence:${source.id}`,
          paperId: source.paper.id,
          paperTitle: source.paper.title,
          originalText: source.originalText,
          explanation: source.explanationZh || "",
          marker: `${source.tags || ""}；${source.credibilityNote || ""}`,
          storageMarker: source.tags || "",
        })),
        ...(claim.evidenceLinks || []).map((source) => ({
          kind: "claim_link" as const,
          databaseId: source.id,
          sourceId: `claim_link:${source.id}`,
          paperId: source.paper.id,
          paperTitle: source.paper.title,
          originalText: source.originalText,
          explanation: source.chineseExplanation || "",
          marker: source.relevanceNote || "",
          storageMarker: source.relevanceNote || "",
        })),
      ];
      const uniqueSources = Array.from(
        rawSources.reduce((map, source) => {
          const key = `${source.paperId}:${clean(source.originalText, "", 260).toLowerCase()}`;
          if (!map.has(key)) map.set(key, source);
          return map;
        }, new Map<string, ReviewEvidenceRoleSource>()).values(),
      ).slice(0, 8);
      const paperCount = new Set(uniqueSources.map((source) => source.paperId)).size;
      const missingSources = uniqueSources.filter(
        (source) => extractAiEvidenceSuggestion(source.marker).decision === "unreviewed",
      );
      return paperCount >= 2 && uniqueSources.length >= 2 && missingSources.length
        ? { claim, sources: missingSources }
        : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 6);

  if (!candidates.length) return { updated: 0, note: "" };
  const real = await runAiJson<AiEvidenceRoleSuggestionResponse>({
    task: "review_evidence_role_suggestions",
    system: [
      "你是一名严格的中文社会科学证据审查员。",
      "只判断给出的原文在当前跨文献学术判断中承担什么作用，不得改写原文、补充事实或代替用户确认。",
      "support=原文直接报告与主判断一致的结果；boundary=只说明适用对象、样本、方法或情境边界；counter=报告相反或不一致结果；exclude=只是背景、方法说明或与判断无关。",
      "每条必须给出具体理由和 0-100 置信度。只输出合法 JSON。",
    ].join("\n"),
    prompt: [
      "请输出 JSON：",
      '{"items":[{"claimId":"观点编号","evidence":[{"sourceId":"证据编号","role":"support|boundary|counter|exclude","reason":"判断依据","confidence":85}]}],"reason":"无法判断时说明原因"}',
      "不得把所有证据机械标为支持；没有直接结果时应选择限定或排除。AI 预判只是复核起点，不会自动进入正式综述。",
      JSON.stringify(candidates.map(({ claim, sources }) => ({
        claimId: claim.id,
        title: claim.title,
        statement: claim.statement,
        explanation: claim.explanation,
        evidence: sources.map((source) => ({
          sourceId: source.sourceId,
          paperId: source.paperId,
          paperTitle: source.paperTitle,
          originalText: clean(source.originalText, "", 1200),
          currentExplanation: clean(source.explanation, "", 360),
        })),
      }))),
    ].join("\n\n"),
    maxTokens: 2600,
    temperature: 0.1,
  });
  if (!real.ok) {
    return { updated: 0, note: `证据作用预判暂未完成：${summarizeAiEnhancementFailure(real.error)}` };
  }

  const candidateById = new Map(candidates.map((item) => [item.claim.id, item]));
  const operations = [];
  for (const item of Array.isArray(real.data.items) ? real.data.items : []) {
    const candidate = candidateById.get(clean(item.claimId, "", 80));
    if (!candidate) continue;
    const sourceById = new Map(candidate.sources.map((source) => [source.sourceId, source]));
    for (const entry of Array.isArray(item.evidence) ? item.evidence : []) {
      const source = sourceById.get(clean(entry.sourceId, "", 100));
      const decision = normalizeEvidenceDecision(entry.role);
      const reason = clean(entry.reason, "", 220);
      const confidenceValue = Number(entry.confidence);
      if (!source || decision === "unreviewed" || reason.length < 8 || !Number.isFinite(confidenceValue)) continue;
      const marker = applyAiEvidenceSuggestionMarker(source.storageMarker, {
        decision,
        reason,
        confidence: Math.max(0, Math.min(100, Math.round(confidenceValue))),
      });
      operations.push(
        source.kind === "evidence"
          ? prisma.evidence.update({ where: { id: source.databaseId }, data: { tags: marker || null } })
          : prisma.evidenceLink.update({ where: { id: source.databaseId }, data: { relevanceNote: marker || null } }),
      );
    }
  }
  if (!operations.length) {
    const reason = clean(real.data.reason, "AI 没有返回可写入的证据作用预判。", 180);
    return { updated: 0, note: `证据作用预判暂未完成：${reason}` };
  }
  await prisma.$transaction(operations);
  return { updated: operations.length, note: `已为 ${operations.length} 条旧证据补充 AI 作用建议，等待逐条复核。` };
}

async function ensureReviewCrossPaperSuggestions(input: {
  userId: string;
  workspaceId: string | null;
  cards: PaperCard[];
  clusters: ThemeCluster[];
  researchTopic: string;
}) {
  const bundles = buildReviewSynthesisBundles(input.clusters);
  if (!bundles.length) {
    return {
      created: 0,
      updated: 0,
      note: "AI 未生成跨文献建议：当前没有找到至少两篇独立文献的可解释结果证据。请先在阅读页确认结果句或保存摘录。",
    };
  }

  const indexedEvidence = bundles.flatMap((bundle) => bundle.evidence.map((source) => ({ bundleId: bundle.id, source })));
  const refByCandidateId = new Map(indexedEvidence.map((entry, index) => [entry.source.id, index + 1]));
  const real = await runAiJson<AiCrossPaperSuggestionResponse>({
    task: "review_cross_paper_suggestions",
    system: [
      "你是一名严格的中文社会科学文献综述导师。",
      "只能比较用户给出的原文证据，不得补写未提供的文献、数字、因果关系或页码。",
      "输出的是等待用户核验的跨文献学术判断，不是领域共识，也不是论文定稿。",
      "每条判断必须引用至少两篇不同文献，先概括共同点或差异，再说明证据边界。",
      "如果一篇文献报告了结果、另一篇只说明研究设计，必须分开写成‘已有结果’和‘方向待核’，不得用‘不仅……还……’把它们包装成共同结论。",
      "原文没有报告效应方向时，不得推断显著、促进、抑制、提高或降低。",
      "不要复制原文；把原文证据、学术判断和中文解释分开。只输出合法 JSON。",
      "还要逐条预判每条证据的作用：support=直接支撑主判断，boundary=只限定样本、情境或方法边界，counter=报告相反或不一致结果，exclude=只是背景、方法描述或与当前判断无关。",
      "证据作用只是 AI 建议，必须给出具体理由和 0-100 的置信度，供用户复核。",
    ].join("\n"),
    prompt: [
      `研究方向：${input.researchTopic || "由所选文献决定"}`,
      "请输出 JSON：",
      '{"items":[{"bundleId":"主题簇编号","title":"不含候选/待确认字样的短标题","judgement":"30-180字的跨文献学术判断","comparison":"不同文献的共同点、差异或条件","boundary":"样本、方法、对象或证据不足边界","evidence":[{"ref":1,"explanation":"这条原文与主判断的具体关系","role":"support|boundary|counter|exclude","reason":"为什么判断为这一作用，必须指出原文中的结果、对象、方法或边界","confidence":86}]}],"reason":"无法形成时说明原因"}',
      "硬性要求：每个 item 的 evidence 至少包含两个来自不同 paperId 的 support；其余 ref 可以是 boundary、counter 或 exclude。explanation 和 reason 必须逐条具体解释，不能写成‘相关’‘可作为证据’等模板话。最多生成 4 条。",
      "证据层级要求：结果证据、方法/研究设计、背景描述必须区分。若只有研究设计而没有结果，judgement 要明确写‘结果方向待核’，不能形成方向性效应判断。",
      JSON.stringify(bundles.map((bundle) => ({
        bundleId: bundle.id,
        label: bundle.label,
        evidence: bundle.evidence.map((source) => ({
          ref: refByCandidateId.get(source.id),
          paperId: source.paperId,
          paperTitle: source.paperTitle,
          originalText: source.text,
          sourceSection: source.sourceSection || "位置待核",
        })),
      }))),
    ].join("\n\n"),
    maxTokens: 2600,
    temperature: 0.15,
  });

  if (!real.ok) {
    return {
      created: 0,
      updated: 0,
      note: `AI 未生成跨文献建议：${summarizeAiEnhancementFailure(real.error)}`,
    };
  }

  let created = 0;
  let updated = 0;
  const provider = `${real.provider}:${real.model}`;
  for (const item of Array.isArray(real.data.items) ? real.data.items.slice(0, 4) : []) {
    const bundle = bundles.find((entry) => entry.id === clean(item.bundleId, "", 80));
    if (!bundle) continue;
    const judgement = cleanAcademic(item.judgement, "", 220, "paragraph");
    if (!isUsableCrossPaperJudgement(judgement, bundle.evidence)) continue;
    const requestedRefs = new Map(
      (Array.isArray(item.evidence) ? item.evidence : [])
        .map((entry) => {
          const decision = normalizeEvidenceDecision(entry.role);
          const confidenceValue = Number(entry.confidence);
          return [
            Number(entry.ref || 0),
            {
              explanation: clean(entry.explanation, "", 260),
              decision,
              reason: clean(entry.reason || entry.explanation, "", 220),
              confidence: Number.isFinite(confidenceValue)
                ? Math.max(0, Math.min(100, Math.round(confidenceValue)))
                : null,
            },
          ] as const;
        })
        .filter(([ref, suggestion]) =>
          ref > 0 &&
          suggestion.decision !== "unreviewed" &&
          suggestion.explanation.length >= 12 &&
          suggestion.reason.length >= 8,
        ),
    );
    const supportedEvidence = bundle.evidence
      .map((source) => ({
        source,
        ref: refByCandidateId.get(source.id) || 0,
        suggestion: requestedRefs.get(refByCandidateId.get(source.id) || 0),
      }))
      .filter((entry): entry is typeof entry & { suggestion: NonNullable<typeof entry.suggestion> } =>
        Boolean(entry.suggestion) &&
        assessEvidenceSupportQuality({ originalText: entry.source.text, explanation: entry.suggestion?.explanation }).ok,
      );
    const aiSupportPaperIds = new Set(
      supportedEvidence
        .filter((entry) => entry.suggestion.decision === "support")
        .map((entry) => entry.source.paperId),
    );
    if (aiSupportPaperIds.size < 2) continue;

    const aiTitle = clean(item.title, `${bundle.label}的跨文献判断`, 90)
      .replace(/^(候选观点|待确认观点|候选判断|待判断)[：:]?\s*/, "");
    const title = aiTitle.includes(bundle.label) ? aiTitle : `${bundle.label}：${aiTitle}`;
    const comparison = cleanAcademic(item.comparison, "所选文献从不同研究对象或方法提供了相互参照的证据。", 360, "paragraph");
    const boundary = cleanAcademic(item.boundary, "当前只代表所选本地文献，样本、方法和页码仍需逐条核对。", 360, "paragraph");
    const tags = `综述自动生成,AI跨文献综合,逐条语义核验v2,逐条解释v3,待用户确认,需核页码,${provider}`;
    const existing = await prisma.claim.findFirst({
      where: { userId: input.userId, topic: bundle.label, tags: { contains: "综述自动生成" } },
      orderBy: { updatedAt: "desc" },
    });
    if (existing && hasExactTag(existing.tags, "用户确认")) continue;

    const evidenceLinks = supportedEvidence.map(({ source, suggestion }) => ({
      paperId: source.paperId,
      excerptId: source.id.startsWith("excerpt:") ? source.id.slice("excerpt:".length) : null,
      originalText: source.text,
      chineseExplanation: suggestion.explanation,
      paperPosition: source.writingUse || "文献综述",
      relevanceNote: applyAiEvidenceSuggestionMarker(
        `用于核验“${title}”；当前仍是 AI 待确认判断。`,
        suggestion,
      ),
    }));
    const evidences = supportedEvidence.map(({ source, suggestion }) => ({
      paperId: source.paperId,
      excerptId: source.id.startsWith("excerpt:") ? source.id.slice("excerpt:".length) : null,
      userId: input.userId,
      workspaceId: input.workspaceId,
      originalText: source.text,
      explanationZh: suggestion.explanation,
      pageNumber: source.pageNumber ?? null,
      writingUse: source.writingUse || "文献综述",
      credibilityNote: applyAiEvidenceSuggestionMarker(
        "由所选文献的可定位原文生成，需人工核对页码、研究对象和方法边界。",
        suggestion,
      ),
      tags: applyAiEvidenceSuggestionMarker(
        "综述自动生成,逐条语义核验v2,逐条解释v3,待用户确认,需核页码",
        suggestion,
      ),
      relationToTopic: judgement,
    }));

    if (existing) {
      await prisma.$transaction(async (tx) => {
        await tx.evidence.deleteMany({ where: { claimId: existing.id } });
        await tx.evidenceLink.deleteMany({ where: { claimId: existing.id } });
        await tx.claim.update({
          where: { id: existing.id },
          data: {
            title,
            statement: judgement,
            explanation: `${comparison}\n证据边界：${boundary}\n生成方式：${provider} 只比较所选文献中的原文证据。`,
            applicableSection: "文献综述",
            tags,
            evidenceLinks: { create: evidenceLinks },
            evidences: { create: evidences },
          },
        });
      });
      updated += 1;
    } else {
      await prisma.claim.create({
        data: {
          userId: input.userId,
          workspaceId: input.workspaceId,
          title,
          topic: bundle.label,
          statement: judgement,
          explanation: `${comparison}\n证据边界：${boundary}\n生成方式：${provider} 只比较所选文献中的原文证据。`,
          applicableSection: "文献综述",
          tags,
          evidenceLinks: { create: evidenceLinks },
          evidences: { create: evidences },
        },
      });
      created += 1;
    }
  }

  const reason = clean(real.data.reason, "", 220);
  return {
    created,
    updated,
    note: created || updated
      ? `AI 已基于所选文献生成 ${created + updated} 条跨文献候选判断；它们需要用户逐条核验后才会进入正式综述段落。`
      : `AI 没有形成可核验的跨文献建议：${reason || "返回内容未同时满足两篇独立文献、逐条解释和证据边界要求。"}`,
  };
}

function buildReviewSynthesisBundles(clusters: ThemeCluster[]): ReviewSynthesisBundle[] {
  return clusters
    .map((cluster, index) => {
      const byPaper = new Map<string, EvidenceCandidate>();
      for (const card of cluster.papers) {
        const source = [...card.evidenceCandidates].sort((left, right) => synthesisEvidenceScore(right) - synthesisEvidenceScore(left))[0];
        if (source) byPaper.set(card.id, source);
      }
      return {
        id: `cluster-${index + 1}`,
        label: cluster.label,
        evidence: Array.from(byPaper.values()).slice(0, 5),
      };
    })
    .filter((bundle) => new Set(bundle.evidence.map((source) => source.paperId)).size >= 2)
    .sort((left, right) => right.evidence.length - left.evidence.length)
    .slice(0, 3);
}

function synthesisEvidenceScore(candidate: EvidenceCandidate) {
  const source = `${candidate.id} ${candidate.sourceSection || ""} ${candidate.writingUse || ""}`;
  return (
    (/key_info:.*:mainFindings/.test(source) ? 70 : 0) +
    (/(结果|结论|摘要|findings?|results?|conclusion)/i.test(source) ? 35 : 0) +
    (candidate.pageNumber ? 8 : 0) +
    Math.min(20, scoreAcademicSignal(candidate.text))
  );
}

function isUsableCrossPaperJudgement(judgement: string, evidence: EvidenceCandidate[]) {
  if (judgement.length < 24 || judgement.length > 220) return false;
  if (!/[\u4e00-\u9fa5]/.test(judgement)) return false;
  if (/^(候选观点|待确认观点|根据文献|这些文献|相关研究)/.test(judgement)) return false;
  const normalized = normalizeCrossPaperText(judgement);
  if (normalized.length < 16) return false;
  return !evidence.some((source) => {
    const original = normalizeCrossPaperText(source.text);
    return original.includes(normalized) || normalized.includes(original.slice(0, Math.min(original.length, 80)));
  });
}

function normalizeCrossPaperText(value: string) {
  return clean(value, "", 520).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

async function enhanceWithRealAi(input: {
  localPackage: TopJournalPackage;
  cards: PaperCard[];
  clusters: ThemeCluster[];
  researchTopic: string;
  userId: string;
  workspaceId: string | null;
}) {
  const prompt = buildAiReviewPrompt(input);
  const real = await runAiJson<AiReviewResponse>({
    task: "top_journal_literature_review",
    system: [
      "你是一名严格的农业经济学与管理学期刊审稿人，也是一名帮助研究生做文献综述的导师。",
      "你的任务不是复制原文句子，而是基于用户给出的本地文献卡，做跨文献的学术判断。",
      "不要编造作者、年份、期刊、DOI、页码或不存在的文献。",
      "研究空白必须同时说明：为什么是空白、为什么有学术价值、如何验证、证据不足在哪里。",
      "综述草稿必须是中文学术表达，默认按 CSSCI 中文社科综述风格组织：问题谱系、理论机制、证据边界、研究空白、未来方向。",
      "只输出合法 JSON。",
    ].join("\n"),
    prompt,
    maxTokens: 6000,
    temperature: 0.25,
    trace: {
      userId: input.userId,
      workspaceId: input.workspaceId,
      inputItems: input.cards.length,
    },
  });

  if (!real.ok) {
    const userMessage = summarizeAiEnhancementFailure(real.error);
    const fallbackPackage: TopJournalPackage = {
      ...input.localPackage,
      meta: {
        ...input.localPackage.meta,
        fallbackReason: real.error,
      },
      qualityWarnings: [...input.localPackage.qualityWarnings, userMessage],
    };
    fallbackPackage.overallGate = buildUnifiedReviewGate(fallbackPackage);
    return fallbackPackage;
  }

  return mergeAiPackage(input.localPackage, real.data, `${real.provider}:${real.model}`, input.cards, input.clusters, input.researchTopic);
}

function summarizeAiEnhancementFailure(error: string) {
  if (/不是可解析 JSON|返回预览|truncat|截断/i.test(error)) {
    return "真实 AI 已返回内容但没有形成完整结构，当前先使用本地规则结果。建议减少选择文献数量或稍后重新生成。";
  }
  if (/timeout|fetch failed|ECONN|ENOTFOUND|network|Connect Timeout/i.test(error)) {
    return "真实 AI 连接超时，当前先使用本地规则结果。请到设置页测试模型连接后再重新生成。";
  }
  if (/401|unauthorized|api key|invalid|permission/i.test(error)) {
    return "真实 AI Key 或权限异常，当前先使用本地规则结果。请到设置页重新检查 API Key。";
  }
  return "真实 AI 增强未完成，当前先使用本地规则结果。建议到设置页测试 AI 连接后再重新生成。";
}

function buildAiReviewPrompt(input: { localPackage: TopJournalPackage; cards: PaperCard[]; clusters: ThemeCluster[]; researchTopic: string }) {
  const context = buildReviewAiContext(input);

  return [
    `研究方向：${input.researchTopic || "用户未填写，请从文献主题中提炼主线。"}`,
    "请基于下面的本地文献卡，生成一个短而稳的导师式 CSSCI 中文综述判断包。不要一次写长文，先给可操作判断。",
    "输出 JSON 字段：",
    "{",
    '  "thesis": {"title":"","centralArgument":"","contributionAngle":"","boundary":""},',
    '  "sections": [{"title":"","purpose":"","paragraph":"","evidence":[""],"gap":"","nextAction":""}],',
    '  "researchGaps": [{"title":"","whyGap":"","whyTopJournal":"","suggestedQuestion":"","feasibleDesign":"","dataAndMethod":"","risk":"","nextEvidence":[""],"evidenceSummary":"","writableParagraph":"","missingLiterature":[""],"counterEvidenceQueries":[""],"evidenceLevel":"high|medium|low","writability":"","verificationAction":""}],',
    '  "writingDirections": [{"title":"","pitch":"","targetStyle":"","coreMechanism":"","empiricalPath":"","novelty":"","neededPapers":[""],"warning":""}],',
    '  "reviewDraft": {"title":"","abstractLikeSummary":"","outline":[""],"fullDraft":"","sourceBoundary":""},',
    '  "qualityWarnings": [""]',
    "}",
    "要求：",
    "1. 研究空白不要写成泛泛口号，要像导师指出的中文社科选题切口。",
    "2. 先过审稿闸门：问题重要性、贡献清晰度、理论机制、数据方法、证据厚度、人工复核、CSSCI 可写性。没有过关就写成补证任务。",
    "3. 不要把 evidenceSnippets 或原文字段直接复制成 AI 判断；必须先概括成学术判断，再说明证据边界。",
    "4. 严格控制长度，保证 JSON 完整可解析：sections 最多 2 个，researchGaps 最多 3 个，writingDirections 最多 3 个。",
    "5. 每个 paragraph 不超过 110 字；每个 writableParagraph 不超过 150 字；fullDraft 不超过 320 字。",
    "6. fullDraft 只写一个精炼中文综述示范段，不写完整论文。",
    "7. 如果证据不足，请明确说证据不足，不要强行写成确定结论。",
    "8. evidence 和 neededPapers 只能直接复制下方文献卡中的题名，不要写作者-年份，不要编造文献。",
    "9. 每个数组字段最多 3 项。",
    "10. 本地规则初稿中的 cssciReviewGate.level 不是 ready，或 evidenceLevel 是 low 时：whyGap 必须写成候选判断；writableParagraph 必须以‘暂不建议写成综述段落’开头并列出核验任务，禁止润色成确定空白。",
    "11. 只有至少两篇不同文献的证据共同支持时，才能使用‘已有研究表明/证实/形成共识’；否则使用‘当前文献线索提示/仍需核验’。",
    "12. feasibleDesign 和 dataAndMethod 只能写成建议方案，不得暗示用户已经拥有并验证了某个数据集或识别策略。",
    "13. 不输出 Markdown 代码块，不输出 JSON 之外的任何解释。必须以 { 开始，以 } 结束。",
    "14. 每个研究空白必须能让研究生一眼看懂：whyGap 只写两句话，第一句是‘已有研究回答了什么’，第二句是‘尚未回答什么’；不得只写‘机制、证据与边界不足’。",
    "15. suggestedQuestion 必须包含明确研究对象、核心关系或机制、结果变量/现象，必要时包含情境边界；不能写成‘进一步研究某主题’。",
    "16. whyTopJournal 必须说明不回答该问题会造成哪一种理论误判、政策误判或外推风险，不能只说‘具有理论和现实意义’。",
    "17. feasibleDesign 必须对应 suggestedQuestion，说明比较对象、所需数据和识别思路；如果本地材料不足，改写为具体补证任务。",
    "",
    "语料边界：",
    JSON.stringify(context.corpus),
    "",
    "主题簇：",
    JSON.stringify(context.clusters),
    "",
    "文献卡：",
    JSON.stringify(context.cards),
    "",
    "本地规则初稿，可参考但不要机械复述：",
    JSON.stringify(context.localDraft),
  ].join("\n");
}

function mergeAiPackage(localPackage: TopJournalPackage, ai: AiReviewResponse, provider: string, cards: PaperCard[], clusters: ThemeCluster[], researchTopic: string): TopJournalPackage {
  const gaps = ensureReviewGapActionability(
    applyCrossPaperBoundaryToGaps(mergeAiGaps(localPackage.researchGaps, ai.researchGaps), localPackage.crossPaperSynthesis),
  );
  const directions = mergeAiDirections(localPackage.writingDirections, ai.writingDirections, cards);
  const reviewedCount = cards.filter((card) => card.reviewed).length;
  const coreReviewedCount = localPackage.verificationPlan.completedCount;
  const canUseAiNarrative =
    coreReviewedCount >= localPackage.verificationPlan.requiredForDraft && localPackage.crossPaperSynthesis.confirmedCount >= 2;
  const sections = mergeAiSections(localPackage.sections, ai.sections, cards, canUseAiNarrative);
  const proposalBlueprint = localPackage.proposalBlueprint;
  const mentorDashboard = buildMentorDashboard({ cards, clusters, gaps, directions, readiness: localPackage.readiness, researchTopic });
  const aiCentralArgument = stripReviewStatusPrefix(
    cleanAcademic(ai.thesis?.centralArgument, localPackage.thesis.centralArgument, 520, "paragraph"),
  );
  const corpusBoundary = buildReviewCorpusBoundary(cards.map((card) => card.title));
  const sourceBoundary = stripReviewBoundaryProgress(localPackage.thesis.boundary);
  const thesis = {
    ...localPackage.thesis,
    title: cleanAcademic(ai.thesis?.title, localPackage.thesis.title, 160, "title"),
    centralArgument: canUseAiNarrative
      ? aiCentralArgument
      : `候选主线（待核验）：${aiCentralArgument}`,
    contributionAngle: sanitizeReviewContributionClaim(
      cleanAcademic(ai.thesis?.contributionAngle, localPackage.thesis.contributionAngle, 420, "contribution"),
      localPackage.thesis.contributionAngle,
    ),
    boundary: canUseAiNarrative
      ? `${corpusBoundary}${sourceBoundary}`
      : `当前仅用于选题和综述框架：全库已复核 ${reviewedCount}/${cards.length} 篇，核心文献已核验 ${coreReviewedCount}/${localPackage.verificationPlan.targetCount} 篇。${corpusBoundary}${sourceBoundary}`,
  };
  const aiDraftText = sanitizeAiReviewDraft(ai.reviewDraft?.fullDraft);
  const aiSummaryText = sanitizeAiReviewDraft(ai.reviewDraft?.abstractLikeSummary);
  const aiCommentary = canUseAiNarrative ? buildAiCommentary(aiSummaryText, aiDraftText) : "";
  const structuredDraft = composeStructuredReviewDraft({
    thesis,
    sections,
    gaps,
    directions,
    proposalBlueprint,
    cards,
    crossPaperSynthesis: localPackage.crossPaperSynthesis,
    crossPaperAnalysis: localPackage.crossPaperAnalysis,
    aiDraftDigest: aiCommentary,
  });
  const reviewDraft = {
    ...localPackage.reviewDraft,
    title: cleanAcademic(ai.reviewDraft?.title, localPackage.reviewDraft.title, 160, "title"),
    abstractLikeSummary: canUseAiNarrative
      ? cleanAcademic(aiSummaryText, localPackage.reviewDraft.abstractLikeSummary, 520, "paragraph")
      : localPackage.reviewDraft.abstractLikeSummary,
    sourceBoundary: cleanAcademic(ai.reviewDraft?.sourceBoundary, localPackage.reviewDraft.sourceBoundary, 360, "paragraph"),
    fullDraft: structuredDraft,
    outline: Array.isArray(ai.reviewDraft?.outline) && ai.reviewDraft.outline.length ? ai.reviewDraft.outline.filter(Boolean).slice(0, 8) : localPackage.reviewDraft.outline,
  };

  const mergedPackage: TopJournalPackage = {
    ...localPackage,
    meta: {
      ...localPackage.meta,
      source: "local_library+real_ai",
      aiEnhanced: true,
      provider,
    },
    thesis,
    sections,
    researchGaps: gaps,
    writingDirections: directions,
    proposalBlueprint,
    mentorDashboard,
    reviewDraft,
    qualityWarnings: unique([...(localPackage.qualityWarnings || []), ...sanitizeAiQualityWarnings(ai.qualityWarnings)]).slice(0, 8),
  };
  enforcePackageEvidenceBoundary(mergedPackage, cards);
  mergedPackage.outputAudit = auditReviewOutput(mergedPackage, cards);
  mergedPackage.overallGate = buildUnifiedReviewGate(mergedPackage);
  return mergedPackage;
}

function sanitizeAiQualityWarnings(warnings?: string[]) {
  if (!Array.isArray(warnings)) return [];
  return warnings
    .map((warning) => clean(warning, "", 220))
    .filter(Boolean)
    .filter((warning) => !/\d+\s*\/\s*\d+/.test(warning))
    .filter((warning) => !/(已复核|篇核心文献|具体页码|DOI[:：]|第\s*\d+\s*页)/.test(warning))
    .filter((warning) => !/篇文献.{0,30}(?:研究主题不匹配|与当前研究主题不匹配|已排除|未用于本次)/.test(warning))
    .slice(0, 5);
}

function stripReviewStatusPrefix(value: string) {
  return clean(value, "当前材料尚未形成稳定主线。", 520)
    .replace(/^(?:候选主线|候选判断|待核验主线)(?:（待核验）)?\s*[：:]\s*/g, "")
    .trim();
}

function stripReviewBoundaryProgress(value: string) {
  return clean(value, "本草稿只依据本地文献库生成；正式写作前必须回到原文核对。", 520)
    .replace(/^当前仅用于选题和综述框架[：:]\s*已复核\s*\d+\s*\/\s*\d+\s*篇[。；;]?\s*/u, "")
    .trim();
}

function enforcePackageEvidenceBoundary(reviewPackage: TopJournalPackage, cards: PaperCard[]) {
  const reviewedCount = cards.filter((card) => card.reviewed).length;
  const enoughReviewed =
    reviewedCount >= Math.max(3, Math.ceil(cards.length * 0.3)) && reviewPackage.crossPaperSynthesis.confirmedCount >= 2;
  const fallbackReferences = cards
    .slice()
    .sort((left, right) => right.evidenceCount - left.evidenceCount || right.score - left.score)
    .slice(0, 5)
    .map((card) => `${card.title}（${card.year || "年份待核"}）`);
  for (const section of reviewPackage.sections) {
    section.evidence = sanitizeLocalReferenceList(section.evidence, cards, fallbackReferences, 8);
  }
  if (enoughReviewed) return;

  if (!reviewPackage.thesis.centralArgument.startsWith("候选主线（待核验）")) {
    reviewPackage.thesis.centralArgument = `候选主线（待核验）：${stripReviewStatusPrefix(reviewPackage.thesis.centralArgument)}`;
  }
  if (!reviewPackage.thesis.boundary.includes("已复核")) {
    reviewPackage.thesis.boundary = `当前仅用于选题和综述框架：已复核 ${reviewedCount}/${cards.length} 篇。${clean(reviewPackage.thesis.boundary, "正式写作前必须回到原文核对。", 260)}`;
  }
  if (!reviewPackage.reviewDraft.abstractLikeSummary.startsWith("候选综述摘要（不可直接投稿）")) {
    reviewPackage.reviewDraft.abstractLikeSummary = `候选综述摘要（不可直接投稿）：${clean(reviewPackage.reviewDraft.abstractLikeSummary, "当前材料可用于搭建问题框架，但还不能形成确定结论。", 420)}`;
  }
  for (const gap of reviewPackage.researchGaps) {
    if (gap.formalParagraphReady) continue;
    if (gap.evidenceLevel === "low" && !gap.whyGap.startsWith("候选判断")) {
      gap.whyGap = buildCandidateGapExplanation(
        `“${gap.title}”目前由主题聚类、关键字段和已有证据线索推导而来，但尚缺人工复核、反例文献和边界条件证据`,
        gap,
      );
    }
    if (!/^暂不(?:生成正式|建议写成(?:正式)?)综述段落/.test(gap.writableParagraph || "") || !/核验任务/.test(gap.writableParagraph || "")) {
      const cluster = gap.cluster || "当前主题";
      gap.writableParagraph = [
        "暂不生成正式综述段落。当前证据或跨文献人工确认不足，系统不会把候选方向包装成领域共识。",
        `核验任务 1：回到“${cluster}”相关文献的摘要、理论机制、方法和结论段，保存可定位原文。`,
        "核验任务 2：补充至少 2 篇结论相反、边界条件不同或方法不同的文献。",
        `核验任务 3：完成补证后重新生成，确认“${gap.title}”是否是真实缺口。`,
      ].join("\n");
    }
  }
}

function auditReviewOutput(reviewPackage: TopJournalPackage, cards: PaperCard[]): ReviewOutputAudit {
  const unverifiedGaps = reviewPackage.researchGaps.filter((gap) => !gap.formalParagraphReady);
  const boundaryViolations = unverifiedGaps.filter(
    (gap) => !/^暂不(?:生成正式|建议写成(?:正式)?)综述段落/.test(gap.writableParagraph || "") || !/核验任务/.test(gap.writableParagraph || ""),
  );
  const knownTitles = cards.map((card) => card.title).filter(Boolean);
  const sourceReferences = [
    ...reviewPackage.sections.flatMap((section) => section.evidence || []),
    ...reviewPackage.writingDirections.flatMap((direction) => direction.neededPapers || []),
    ...reviewPackage.crossPaperSynthesis.confirmed.flatMap((item) => item.evidence.map((source) => `${source.paperTitle}（${source.year}）`)),
  ];
  const invalidSources = sourceReferences.filter((reference) => !knownTitles.some((title) => reference.includes(title) || title.includes(reference.replace(/（[^）]*）/g, ""))));
  const textFields = [
    reviewPackage.thesis.centralArgument,
    reviewPackage.thesis.contributionAngle,
    ...reviewPackage.crossPaperSynthesis.confirmed.flatMap((item) => [item.statement, item.paragraph, item.boundary]),
    ...reviewPackage.sections.flatMap((section) => [section.paragraph, section.gap]),
    ...reviewPackage.researchGaps.flatMap((gap) => [gap.title, gap.whyGap, gap.suggestedQuestion, gap.evidenceSummary || "", gap.writableParagraph || ""]),
  ];
  const unreadable = textFields
    .filter(Boolean)
    .filter(
      (value) =>
        looksLikeBrokenExtractionFragment(value) ||
        /�|\u0000|evidenceSnippets|sourceBoundary|```|候选观点\s*候选观点|(?:\?\s*){6,}|(?:？\s*){6,}/i.test(value),
    );
  const unactionable = reviewPackage.researchGaps.filter(
    (gap) => !gap.suggestedQuestion || !/[？?]/.test(gap.suggestedQuestion) || !(gap.nextEvidence?.length || gap.verificationAction),
  );
  const reviewedCount = cards.filter((card) => card.reviewed).length;
  const reviewBoundaryOk = reviewedCount >= Math.max(3, Math.ceil(cards.length * 0.3)) || reviewPackage.thesis.centralArgument.startsWith("候选主线（待核验）");
  const verifiedSynthesisCount = reviewPackage.crossPaperSynthesis.confirmedCount;

  const checks: ReviewOutputAudit["checks"] = [
    {
      id: "evidence_boundary",
      label: "低证据不越权",
      status: boundaryViolations.length ? "fail" : "pass",
      detail: boundaryViolations.length ? `${boundaryViolations.length} 个低证据方向仍被写成可直接使用的段落。` : "低证据方向只输出候选判断和核验任务。",
    },
    {
      id: "local_sources",
      label: "来源来自本地文献库",
      status: invalidSources.length ? "fail" : "pass",
      detail: invalidSources.length ? `${invalidSources.length} 条文献引用无法回到当前文献库。` : "综述引用和补文献清单均可匹配到当前文献库。",
    },
    {
      id: "readability",
      label: "文本可读且无提取污染",
      status: unreadable.length ? "fail" : "pass",
      detail: unreadable.length ? `${unreadable.length} 个关键文本字段存在乱码、结构泄漏或残句。` : "关键判断、问题和段落未发现乱码或结构字段泄漏。",
    },
    {
      id: "actionability",
      label: "每个方向都有下一步",
      status: unactionable.length ? "warning" : "pass",
      detail: unactionable.length ? `${unactionable.length} 个方向缺少明确研究问题或补证动作。` : "每个研究方向都带研究问题和核验/补证动作。",
    },
    {
      id: "review_state",
      label: "人工复核与跨文献共识边界",
      status: !reviewBoundaryOk ? "fail" : verifiedSynthesisCount ? "pass" : "warning",
      detail: !reviewBoundaryOk
        ? "人工复核不足，但输出未标为候选判断。"
        : verifiedSynthesisCount
          ? `已复核 ${reviewedCount}/${cards.length} 篇，并形成 ${verifiedSynthesisCount} 条已确认跨文献判断。`
          : `已复核 ${reviewedCount}/${cards.length} 篇，但没有已确认的跨文献判断；正式综述段落仍处于锁定状态。`,
    },
  ];
  const penalties = checks.reduce((sum, check) => sum + (check.status === "fail" ? 22 : check.status === "warning" ? 8 : 0), 0);
  const score = Math.max(0, 100 - penalties);
  const copy = buildReviewAuditCopy(checks, reviewPackage.readiness.nextAction);
  return {
    score,
    level: copy.level as ReviewOutputAudit["level"],
    summary: copy.summary,
    nextAction: copy.nextAction,
    checks,
  };
}

function composeStructuredReviewDraft(input: {
  thesis: TopJournalPackage["thesis"];
  sections: TopJournalPackage["sections"];
  gaps: TopJournalPackage["researchGaps"];
  directions: TopJournalPackage["writingDirections"];
  proposalBlueprint: TopJournalPackage["proposalBlueprint"];
  cards: PaperCard[];
  crossPaperSynthesis: CrossPaperSynthesis;
  crossPaperAnalysis?: CrossPaperAnalysis;
  aiDraftDigest?: string;
}) {
  const usableCards = input.cards.filter((card) => card.evidenceCount > 0 || card.score >= 82);
  const sourceTitles = uniqueReviewPaperTitles(input.cards.map((card) => card.title), 16);
  const sourceList = sourceTitles
    .map((title, index) => {
      const card = input.cards.find((item) => normalizeReviewPaperTitle(item.title) === title);
      return `${index + 1}. ${title}（${card?.year || "年份待确认"}，${card?.journal || "期刊待确认"}）`;
    })
    .join("\n");
  const evidenceBackedCount = input.cards.filter((card) => card.evidenceCount > 0).length;
  const highQualityCount = input.cards.filter((card) => card.score >= 82).length;
  const reviewedCount = input.cards.filter((card) => card.reviewed).length;
  const primaryGap = input.gaps.find((gap) => gap.evidenceLevel === "high" || gap.evidenceLevel === "medium") || input.gaps[0];
  const prosePreview = buildVerifiedSynthesisDraft(input.crossPaperSynthesis);
  const submissionCandidate = buildSubmissionCandidate(input.crossPaperSynthesis);
  const writingRoute = buildCssciWritingRoute(input, primaryGap);
  const draftGaps = prioritizeReviewGapsForDraft(input.gaps);
  const evidenceGapCandidates = input.crossPaperAnalysis?.gaps?.slice(0, 4) ?? [];
  const disputeClusters = input.crossPaperAnalysis?.disputes?.slice(0, 4) ?? [];
  const boundaryClusters = input.crossPaperAnalysis?.boundaries?.slice(0, 4) ?? [];

  return [
    `# ${input.thesis.title}`,
    "",
    "## 使用边界",
    "这是一份可编辑的综述素材包，不是可以直接提交的论文正文。它只根据本地文献、已确认字段、证据链和知识网络生成；正式写作前必须回到原文核对页码、语境和引用格式。",
    `当前材料基础：共 ${input.cards.length} 篇文献，其中 ${highQualityCount} 篇通过基础结构检查，${evidenceBackedCount} 篇已有证据线索，${reviewedCount} 篇经过人工精读确认；另有 ${input.crossPaperSynthesis.confirmedCount} 条已确认、${input.crossPaperSynthesis.pendingCount} 条待确认的跨文献判断。`,
    "",
    "## 自动预写作候选（需核验）",
    `${submissionCandidate.label} · ${submissionCandidate.score}/100。${submissionCandidate.summary}`,
    submissionCandidate.paragraphs.length
      ? submissionCandidate.paragraphs.map((item, index) => [
          `### 候选段落 ${index + 1}. ${item.title}`,
          "",
          `可读候选正文（待核验）：${item.draft || item.paragraph}`,
          "",
          `- ${item.parts?.judgement || `AI 学术判断：${item.judgement}`}`,
          `- ${item.parts?.evidence || "交叉证据：待补"}`,
          `- ${item.parts?.boundary || "适用边界：仅覆盖当前本地文献"}`,
          `- 核验阻断：${item.blockers.join("；") || "暂无"}`,
        ].join("\n")).join("\n\n")
      : submissionCandidate.nextAction,
    `投稿前阻断：${submissionCandidate.blockers.join("；") || "暂无自动阻断，仍需导师或作者终审"}`,
    "",
    "## 一、已确认的跨文献判断",
    prosePreview,
    "",
    input.crossPaperSynthesis.confirmedCount
      ? "写作提醒：上面只收录经过用户确认、且至少由两篇独立文献支撑的段落雏形。正式写作仍需换成规范引用，并核对原文语境、页码、变量和方法。"
      : "当前没有已确认的跨文献判断，因此系统没有生成可复制的领域共识段落。先完成上方核验任务，再重新生成。",
    "",
    "## 二、研究争议、边界与空白候选",
    input.crossPaperAnalysis?.summary.statement || "当前尚未形成可审计的跨文献观点簇。",
    ...disputeClusters.map((cluster, index) => [
      `### 争议 ${index + 1}. ${cluster.title}`,
      `学术判断：${cluster.judgment}`,
      `分歧来自：${cluster.conflictAxes.join("、") || "待核对结论方向、样本和方法"}`,
      `证据边界：${cluster.evidenceBoundary}`,
      `核验入口：${cluster.verificationHref}`,
    ].join("\n")),
    ...boundaryClusters.map((cluster, index) => [
      `### 边界 ${index + 1}. ${cluster.title}`,
      `学术判断：${cluster.judgment}`,
      `证据边界：${cluster.evidenceBoundary}`,
      `核验入口：${cluster.verificationHref}`,
    ].join("\n")),
    ...evidenceGapCandidates.map((gap, index) => [
      `### 空白候选 ${index + 1}. ${gap.title}`,
      `为什么只是候选：${gap.whyCandidate}`,
      `可检验问题：${gap.suggestedQuestion}`,
      `潜在贡献路径：${gap.contributionRoute}`,
      `现有证据：${gap.evidenceBasis}`,
      `仍缺材料：${gap.missingEvidence.join("、") || "当前证据门禁已通过，仍需投稿前复核"}`,
      `核验入口：${gap.verificationHref}`,
    ].join("\n")),
    "",
    "## 三、写作路线",
    ...writingRoute.map((item, index) => `${index + 1}. ${item}`),
    "",
    "## 四、综述主张",
    input.thesis.centralArgument,
    "",
    `贡献角度：${input.thesis.contributionAngle}`,
    `边界提醒：${input.thesis.boundary}`,
    input.aiDraftDigest ? `\nAI 导师补充：${input.aiDraftDigest}` : "",
    "",
    "## 五、按 CSSCI 中文综述逻辑组织材料",
    ...input.sections.map((section, index) =>
      [
        `### ${index + 1}. ${section.title}`,
        `这一部分解决什么：${section.purpose}`,
        "",
        `可写段落骨架：${section.paragraph}`,
        "",
        section.evidence?.length ? `可回溯文献线索：${section.evidence.slice(0, 6).join("；")}` : "可回溯文献线索：待补原文证据。",
        `证据边界：${section.gap}`,
        `下一步：${section.nextAction}`,
      ].join("\n"),
    ),
    "",
    "## 六、最值得推进的研究空白",
    ...draftGaps.map((gap, index) => {
      const view = buildCompactReviewGapPresentation(gap);
      return [
        `### ${index + 1}. ${view.problem}`,
        `状态：${view.status}`,
        `${view.knownIsEvidenceBased ? "已有认识" : "当前材料"}：${view.known}`,
        `尚未回答：${view.unknown}`,
        `为什么值得研究：${view.significance}`,
        `如何验证：${view.verification}`,
        `证据边界：${view.evidence}`,
        `仍缺材料：${view.unresolved}`,
        view.design,
        view.paragraph ? `已核验段落：${view.paragraph}` : "",
        `下一步：${view.nextAction}`,
      ].filter(Boolean).join("\n\n");
    }),
    "",
    "## 七、可发展为论文的方向",
    ...input.directions.slice(0, 3).map((direction, index) =>
      [
        `${index + 1}. ${direction.title}`,
        `写作价值：${direction.pitch}`,
        `核心机制：${direction.coreMechanism}`,
        `经验路径：${direction.empiricalPath}`,
        `创新点：${direction.novelty}`,
        `需要优先核对的文献：${direction.neededPapers.slice(0, 6).join("；") || "待补充"}`,
        `风险提醒：${direction.warning}`,
      ].join("\n"),
    ),
    "",
    "## 八、可投稿研究方案骨架",
    ...input.proposalBlueprint.slice(0, 2).map((proposal, index) =>
      [
        `### ${index + 1}. ${proposal.title}`,
        `研究问题：${proposal.researchQuestion}`,
        `理论机制：${proposal.theoreticalMechanism}`,
        `假设方向：${proposal.hypotheses.join("；")}`,
        `数据与方法：${proposal.dataAndMethod}`,
        `可能贡献：${proposal.contribution}`,
        `证据基础：${proposal.evidenceBase}`,
        `主要风险：${proposal.risk}`,
        `下一步：${proposal.nextStep}`,
      ].join("\n\n"),
    ),
    "",
    "## 九、写作前核验清单",
    "- 每一个“已有研究表明”后面，至少要能回到一条原文证据，最好有两篇以上文献交叉支撑。",
    "- 每一个研究空白，都要同时说明理论缺口、方法缺口、数据缺口或边界条件，不能只写“研究较少”。",
    "- 每一个可投稿方向，都要继续补反例文献、方法文献和最新英文文献，避免只围绕本地已上传文献闭环。",
    "- 所有引用格式最终以 Zotero/GB/T 7714/APA 导出为准，本页面不生成虚假引用。",
    "",
    "## 已使用的本地文献线索",
    sourceList || "暂无可列出的文献。",
    usableCards.length
      ? `\n优先核验文献：${uniqueReviewPaperTitles(usableCards.map((card) => card.title), 8).join("；")}`
      : "\n优先核验文献：当前还没有足够稳的文献，请先补证据。",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function prioritizeReviewGapsForDraft(gaps: TopJournalPackage["researchGaps"]) {
  const rank = (gap: TopJournalPackage["researchGaps"][number]) =>
    (gap.formalParagraphReady ? 400 : 0) +
    (gap.evidenceLevel === "high" ? 300 : gap.evidenceLevel === "medium" ? 200 : 100) +
    Number(gap.maturityScore || 0);
  const ordered = [...gaps].sort((left, right) => rank(right) - rank(left));
  const grounded = ordered.filter((gap) => !/跨主题检索假设/.test(gap.cluster)).slice(0, 3);
  const searchHypothesis = ordered.find((gap) => /跨主题检索假设/.test(gap.cluster));
  return searchHypothesis ? [...grounded, searchHypothesis] : grounded;
}

function buildVerifiedSynthesisDraft(synthesis: CrossPaperSynthesis) {
  if (synthesis.confirmed.length) {
    return synthesis.confirmed
      .slice(0, 5)
      .map((item, index) => [
        `### ${index + 1}. ${item.title}`,
        item.paragraph,
        `证据边界：${item.boundary}`,
        `来源：${item.evidence.slice(0, 6).map((source) => `${source.paperTitle}（${source.year}${source.pageNumber ? `，第 ${source.pageNumber} 页` : "，页码待核"}）`).join("；")}`,
      ].join("\n\n"))
      .join("\n\n");
  }
  if (synthesis.pending.length) {
    return [
      "暂不生成正式综述段落：以下跨文献判断虽然已有两篇以上文献提供证据，但尚未经过用户确认。",
      ...synthesis.pending.slice(0, 6).map((item, index) => `${index + 1}. 待核验“${item.title}”：${item.paperCount} 篇文献、${item.evidenceCount} 条原文证据。${item.reasons.join("；") || "请核对判断与原文是否一致"}。`),
      `下一步：${synthesis.nextAction}`,
    ].join("\n\n");
  }
  return "暂不生成正式综述段落：当前没有由两篇以上独立文献支撑的稳定观点。请先在阅读页保存原文证据，再到证据链中合并相近观点。";
}

function supportPaperLooksRelatedToGap(
  title: string,
  gap: Pick<TopJournalPackage["researchGaps"][number], "cluster" | "title">,
) {
  return paperTitleFitsReviewGap(title, gap);
}

function buildCssciWritingRoute(input: { sections: TopJournalPackage["sections"]; gaps: TopJournalPackage["researchGaps"]; directions: TopJournalPackage["writingDirections"] }, primaryGap?: TopJournalPackage["researchGaps"][number]) {
  const firstSection = input.sections[0];
  const secondSection = input.sections[1];
  const direction = input.directions[0];
  const gate = primaryGap?.cssciReviewGate;
  return [
    firstSection ? `先用“${firstSection.title}”打开综述，不要从单篇文献摘要开始。` : "先写问题谱系，说明为什么这组文献共同指向同一个研究问题。",
    secondSection ? `第二段转入“${secondSection.title}”，把理论机制和方法证据分开写。` : "第二段比较理论机制和识别方法，避免只罗列作者观点。",
    primaryGap ? `第三段围绕“${primaryGap.title}”提出研究空白，并写清楚证据边界。` : "第三段只提出候选空白，不要把证据不足的方向写成确定结论。",
    gate?.upgradeActions?.length ? `补强优先级：${formatUpgradeActions(gate.upgradeActions, 2)}。` : "补强优先级：回到原文核对关键句、页码、变量和方法。",
    direction ? `如果要发展成论文选题，可沿着“${direction.title}”继续补数据、方法和反例文献。` : "如果要发展成论文选题，先补方法文献、反例文献和最新中英文核心文献。",
  ];
}

function formatUpgradeActions(actions: string[], max = 3) {
  const cleaned = actions
    .map((action) =>
      clean(action, "", 180)
        .replace(/[。；;]+$/g, "")
        .replace(/：\s*/g, "：")
        .trim(),
    )
    .filter(Boolean)
    .slice(0, max);
  return cleaned.join("；") || "回到原文核对关键句、页码、变量和方法";
}

function sanitizeAiReviewDraft(value?: string | null) {
  const text = normalizeFieldForReview(value, "paragraph");
  if (!text) return "";
  if (!/[\u4e00-\u9fa5]/.test(text)) return "";
  if (/^(候选观点|待确认观点|原文证据|证据句|AI\s*核验任务)[：:]/i.test(text)) return "";
  if (/evidenceSnippets|sourceBoundary|reviewDraft|```|^\s*[{[]/.test(text)) return "";
  if (looksLikeBrokenExtractionFragment(text) || isReviewNoise(text)) return "";
  return clean(text, "", 900);
}

function buildAiCommentary(aiSummaryText: string, aiDraftText: string) {
  const notes = [
    aiSummaryText ? `摘要式判断：${aiSummaryText}` : "",
    aiDraftText ? `可改写示范：${aiDraftText}` : "",
  ].filter(Boolean);
  if (!notes.length) return "";
  return notes.join(" ");
}

function mergeAiGaps(localGaps: TopJournalPackage["researchGaps"], aiGaps?: AiReviewResponse["researchGaps"]) {
  if (!Array.isArray(aiGaps) || !aiGaps.length) return localGaps;
  const usedLocalIds = new Set<string>();
  const matched: TopJournalPackage["researchGaps"] = [];
  const searchHypotheses: TopJournalPackage["researchGaps"] = [];
  for (const [index, gap] of aiGaps.slice(0, 8).entries()) {
    const match = findBestLocalGap(gap, localGaps);
    if (!match) {
      searchHypotheses.push(buildUnmatchedAiGap(gap, index));
      continue;
    }
    const local = match.local;
    if (usedLocalIds.has(local.id)) continue;
    usedLocalIds.add(local.id);
    // Evidence maturity is derived from local, traceable material. AI may refine
    // the wording, but it cannot silently upgrade or downgrade that state.
    const evidenceLevel = local.evidenceLevel;
    const passedEvidenceGate = local.cssciReviewGate?.level === "ready" && evidenceLevel !== "low";
    const aiWhyGap = cleanAcademic(gap.whyGap, local.whyGap, 720, "gap");
    matched.push({
      ...local,
      // The local title defines the evidence scope. AI may improve the
      // explanation, but must not silently turn it into a cross-domain claim.
      title: local.title,
      whyGap: passedEvidenceGate ? aiWhyGap : buildCandidateGapExplanation(aiWhyGap, local),
      whyTopJournal: cleanAcademic(gap.whyTopJournal, local.whyTopJournal, 520, "paragraph"),
      suggestedQuestion: cleanAcademic(gap.suggestedQuestion, local.suggestedQuestion, 260, "paragraph"),
      feasibleDesign: asUnverifiedDesignSuggestion(cleanAcademic(gap.feasibleDesign, local.feasibleDesign, 420, "paragraph")),
      dataAndMethod: asUnverifiedDesignSuggestion(cleanAcademic(gap.dataAndMethod, local.dataAndMethod, 360, "method")),
      risk: cleanAcademic(gap.risk, local.risk, 360, "limitation"),
      nextEvidence: Array.isArray(gap.nextEvidence) && gap.nextEvidence.length ? gap.nextEvidence.map((item) => clean(item, "", 160)).filter(Boolean).slice(0, 4) : local.nextEvidence,
      evidenceSummary: passedEvidenceGate ? cleanAcademic(gap.evidenceSummary, local.evidenceSummary, 520, "paragraph") : local.evidenceSummary,
      writableParagraph: passedEvidenceGate ? cleanAcademic(gap.writableParagraph, local.writableParagraph, 900, "paragraph") : local.writableParagraph,
      missingLiterature: Array.isArray(gap.missingLiterature) && gap.missingLiterature.length ? gap.missingLiterature.map((item) => clean(item, "", 120)).filter(Boolean).slice(0, 6) : local.missingLiterature,
      counterEvidenceQueries: Array.isArray(gap.counterEvidenceQueries) && gap.counterEvidenceQueries.length ? gap.counterEvidenceQueries.map((item) => clean(item, "", 120)).filter(Boolean).slice(0, 6) : local.counterEvidenceQueries,
      evidenceLevel,
      writability: passedEvidenceGate ? cleanAcademic(gap.writability, local.writability, 220, "paragraph") : local.writability,
      verificationAction: passedEvidenceGate ? cleanAcademic(gap.verificationAction, local.verificationAction, 220, "paragraph") : local.verificationAction,
    });
  }
  const untouchedLocal = localGaps.filter((local) => !usedLocalIds.has(local.id));
  return dedupeReviewGaps([...matched, ...untouchedLocal, ...searchHypotheses]).slice(0, 6);
}

function findBestLocalGap(gap: NonNullable<AiReviewResponse["researchGaps"]>[number], localGaps: TopJournalPackage["researchGaps"]) {
  const match = findReviewGapMatch(gap, localGaps, 0.3);
  const local = match ? localGaps[match.index] : undefined;
  return local ? { local, score: match.score } : null;
}

function buildUnmatchedAiGap(
  gap: NonNullable<AiReviewResponse["researchGaps"]>[number],
  index: number,
): TopJournalPackage["researchGaps"][number] {
  const title = cleanAcademic(gap.title, `跨主题研究假设 ${index + 1}`, 140, "title");
  const fallback = fallbackGap([], title);
  const suggestedQuestion = cleanAcademic(gap.suggestedQuestion, title, 260, "paragraph");
  return {
    ...fallback,
    id: `gap-ai-search-${index + 1}`,
    title: `AI 检索假设：${title}`,
    cluster: "跨主题检索假设",
    whyGap: `AI 提出了“${title}”，但当前本地主题簇没有找到能够同时覆盖这一问题的文献集合。它现在只是检索假设，不是已被文献库证明的研究空白。`,
    whyTopJournal: cleanAcademic(
      gap.whyTopJournal,
      "如果后续检索能找到跨主题文献、反例和边界条件，这一交叉问题可能发展为有价值的综述切口。",
      420,
      "paragraph",
    ),
    suggestedQuestion,
    feasibleDesign: asUnverifiedDesignSuggestion(cleanAcademic(gap.feasibleDesign, "先补齐跨主题文献，再比较理论机制和边界条件。", 360, "paragraph")),
    dataAndMethod: asUnverifiedDesignSuggestion(cleanAcademic(gap.dataAndMethod, "数据与方法待检索文献后决定。", 320, "method")),
    risk: "当前没有绑定任何本地文献或原文证据；若直接写入综述，会把 AI 假设误当成学界空白。",
    nextEvidence: unique([
      ...(Array.isArray(gap.nextEvidence) ? gap.nextEvidence : []),
      `检索“${suggestedQuestion}”相关的中英文文献。`,
      "至少找到 3 篇直接相关文献、1 篇反例或边界条件文献后再判断。",
    ]).map((item) => clean(item, "", 160)).filter(Boolean).slice(0, 4),
    evidenceSummary: "当前没有与该跨主题假设直接匹配的本地文献和证据线索，因此没有展示支撑文献。",
    writableParagraph: `暂不建议写成综述段落。核验任务：围绕“${suggestedQuestion}”补充直接相关文献、原文证据和反例，再重新生成。`,
    missingLiterature: unique([
      ...(Array.isArray(gap.missingLiterature) ? gap.missingLiterature : []),
      "跨主题直接研究",
      "结论相反或边界条件文献",
      "可复用数据与识别方法文献",
    ]).map((item) => clean(item, "", 120)).filter(Boolean).slice(0, 6),
    counterEvidenceQueries: unique([
      ...(Array.isArray(gap.counterEvidenceQueries) ? gap.counterEvidenceQueries : []),
      `${suggestedQuestion} 相反结论`,
      `${suggestedQuestion} 边界条件`,
    ]).map((item) => clean(item, "", 120)).filter(Boolean).slice(0, 6),
    evidenceCandidates: [],
    evidenceLevel: "low",
    maturityScore: 18,
    maturityLabel: "检索假设",
    maturityDecision: "先检索，不进入正式综述",
    cssciReviewGate: {
      ...fallback.cssciReviewGate,
      score: 18,
      level: "reading",
      verdict: "仅为 AI 检索假设（18/100）：尚无本地文献与原文证据支持",
    },
    writability: "不可直接写入综述；只有补齐直接相关文献和可回溯证据后才能重新判断。",
    verificationAction: `先检索并确认至少 3 篇直接讨论“${title}”的文献，再保存结果或结论段证据。`,
    relatedPapers: [],
  };
}

function asUnverifiedDesignSuggestion(value: string) {
  const cleaned = clean(value, "", 420).replace(/^建议方案（(?:需|未)验证）[:：]?\s*/, "");
  return `建议方案（未验证）：${cleaned || "待补数据来源、变量与识别策略后再设计。"}`;
}

function buildCandidateGapExplanation(aiWhyGap: string, local: TopJournalPackage["researchGaps"][number]) {
  const concise = clean(aiWhyGap, "", 360)
    .replace(/^候选判断(?:[（(][^）)]*[）)])?[:：]?\s*/, "")
    .replace(/^(现有研究|当前研究)(一致)?(表明|证明|证实)/, "当前文献线索提示")
    .replace(/(是|构成)(当前研究的)?(重要|关键)?空白/g, "可能构成待核验缺口")
    .replace(/[。；;，,]+$/g, "");
  return `候选判断（尚未过证据闸门）：${concise || local.title}。当前只能作为检索和精读问题，不能直接写成领域空白；请按下方核验任务补原文、反例与边界文献。`;
}

function dedupeReviewGaps(gaps: TopJournalPackage["researchGaps"]) {
  const rank = (level?: string | null) => (level === "high" ? 3 : level === "medium" ? 2 : 1);
  const ordered = [...gaps].sort((left, right) => rank(right.evidenceLevel) - rank(left.evidenceLevel));
  const result: TopJournalPackage["researchGaps"] = [];
  for (const gap of ordered) {
    const duplicate = result.some((existing) => {
      if (existing.cluster === gap.cluster && clean(existing.suggestedQuestion, "", 220) === clean(gap.suggestedQuestion, "", 220)) return true;
      return gapTitleSimilarity(existing.title, gap.title) >= 0.55 || gapTitleSimilarity(existing.suggestedQuestion, gap.suggestedQuestion) >= 0.72;
    });
    if (!duplicate) result.push(gap);
  }
  return result.sort((left, right) => rank(right.evidenceLevel) - rank(left.evidenceLevel));
}

function gapTitleSimilarity(left: string, right: string) {
  const stopwords = new Set(["研究", "机制", "影响", "如何", "通过", "及其", "对于", "是否", "什么", "哪些", "以及", "条件", "结构", "问题"]);
  const leftTokens = new Set(tokenizeForMatch(left).filter((item) => item.length >= 2 && !stopwords.has(item)));
  const rightTokens = new Set(tokenizeForMatch(right).filter((item) => item.length >= 2 && !stopwords.has(item)));
  if (!leftTokens.size || !rightTokens.size) return 0;
  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) overlap += 1;
  }
  return overlap / Math.min(leftTokens.size, rightTokens.size);
}

function mergeAiDirections(localDirections: TopJournalPackage["writingDirections"], aiDirections: AiReviewResponse["writingDirections"] | undefined, cards: PaperCard[]) {
  if (!Array.isArray(aiDirections) || !aiDirections.length) return localDirections;
  return aiDirections.slice(0, 5).map((direction, index) => {
    const local = localDirections[index] || localDirections[0];
    return {
      ...local,
      title: cleanAcademic(direction.title, local.title, 140, "title"),
      pitch: cleanAcademic(direction.pitch, local.pitch, 480, "paragraph"),
      targetStyle: cleanAcademic(direction.targetStyle, local.targetStyle, 120, "title"),
      coreMechanism: cleanAcademic(direction.coreMechanism, local.coreMechanism, 360, "paragraph"),
      empiricalPath: asUnverifiedDesignSuggestion(cleanAcademic(direction.empiricalPath, local.empiricalPath, 360, "method")),
      novelty: sanitizeReviewContributionClaim(
        cleanAcademic(direction.novelty, local.novelty, 360, "contribution"),
        local.novelty,
      ),
      neededPapers: sanitizeLocalReferenceList(direction.neededPapers, cards, local.neededPapers, 8),
      warning: cleanAcademic(direction.warning, local.warning, 260, "limitation"),
    };
  });
}

function mergeAiSections(localSections: TopJournalPackage["sections"], aiSections: AiReviewResponse["sections"] | undefined, cards: PaperCard[], allowNarrative: boolean) {
  if (!Array.isArray(aiSections) || !aiSections.length) return localSections;
  return localSections.map((local, index) => {
    const section = aiSections[index];
    if (!section) return local;
    return {
      ...local,
      title: cleanAcademic(section.title, local.title, 120, "title"),
      purpose: cleanAcademic(section.purpose, local.purpose, 180, "paragraph"),
      paragraph: allowNarrative ? cleanAcademic(section.paragraph, local.paragraph, 900, "paragraph") : local.paragraph,
      evidence: sanitizeLocalReferenceList(section.evidence, cards, local.evidence, 8),
      gap: allowNarrative ? cleanAcademic(section.gap, local.gap, 360, "gap") : local.gap,
      nextAction: allowNarrative ? cleanAcademic(section.nextAction, local.nextAction, 220, "paragraph") : local.nextAction,
    };
  });
}

function sanitizeLocalReferenceList(values: unknown, cards: PaperCard[], fallback: string[] = [], max = 8) {
  if (!Array.isArray(values) || !values.length) return dedupeLocalReferenceLabels(fallback, max);
  const valid = values
    .map((item) => clean(String(item || ""), "", 220))
    .map((item) => matchLocalPaperReference(item, cards))
    .filter(Boolean);
  const deduped = dedupeLocalReferenceLabels(valid, max);
  return deduped.length ? deduped : dedupeLocalReferenceLabels(fallback, max);
}

function dedupeLocalReferenceLabels(values: string[], max: number) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const title = value.replace(/（(?:(?:19|20)\d{2}|年份待核)）$/u, "");
    const key = normalizeReviewPaperTitle(title).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
    if (result.length >= max) break;
  }
  return result;
}

function matchLocalPaperReference(value: string, cards: PaperCard[]) {
  const text = clean(value, "", 220);
  if (!text) return "";
  const exact = cards.find((card) => text.includes(card.title) || card.title.includes(text));
  if (exact) return `${exact.title}（${exact.year || "年份待核"}）`;
  const titleMatched = cards
    .map((card) => ({ card, score: gapTitleSimilarity(text, card.title) }))
    .sort((left, right) => right.score - left.score)[0];
  if (titleMatched && titleMatched.score >= 0.45) return `${titleMatched.card.title}（${titleMatched.card.year || "年份待核"}）`;
  return "";
}

function normalizeClusterLabel(card: PaperCard, researchTopic: string) {
  return classifyReviewCluster(card, researchTopic);
}

function gapTitle(label: string, researchTopic: string) {
  return buildReviewGapTitle(label, researchTopic);
}

function buildResearchQuestion(cluster: ThemeCluster, researchTopic: string) {
  if (/农业社会化服务/.test(cluster.label)) return "农业社会化服务在什么组织条件、信任关系和交易成本结构下，才能真正提升小农户收益或生产效率？";
  if (/农民增收/.test(cluster.label)) return "数字化、服务化或基础设施改善是否只是提高平均收入，还是改善了农户收入稳定性、收入结构和向上流动机会？";
  if (/数字/.test(cluster.label)) return "数字技术通过信息获取、服务匹配、生产决策还是市场连接发挥作用？哪些农户或地区无法从中受益？";
  if (/技术推广|推广体系|extension/.test(cluster.label)) return "农业技术推广体系究竟通过何种激励、组织和信任机制影响农户技术采纳，而不是停留在推广供给数量上？";
  if (/生产率|效率|全要素|TFP/i.test(cluster.label)) return "农业生产率提升是来自技术进步、服务分工、要素配置改善，还是制度环境变化？这些机制能否被区分检验？";
  if (/绿色|韧性/.test(cluster.label)) return "气候变化和绿色转型如何影响农业适应能力、生产效率与农户福利，不同地区的边界条件是什么？";
  if (/风险|保险|不确定/.test(cluster.label)) return "风险冲击下，不同农户为何呈现不同的防御、投资和收入恢复能力，政策支持在哪些条件下有效？";
  return researchTopic ? `${researchTopic}在不同理论机制、数据口径和政策情境下为何产生差异化影响？` : `${cluster.label}领域中哪些机制已经被证明，哪些仍停留在政策性描述？`;
}

function buildFeasibleDesign(cluster: ThemeCluster, weakMethods: boolean, weakTheory: boolean) {
  const methodHint = weakMethods ? "先补充 DID、固定效应、PSM、空间计量或案例比较等方法文献，选择与你数据最匹配的识别路径。" : `可从 ${cluster.methods.slice(0, 3).join("、")} 中挑选最适合的识别策略做比较。`;
  const theoryHint = weakTheory ? "理论上先建立“行为主体-机制-结果”的链条，再决定变量。" : `理论上可比较 ${cluster.theories.slice(0, 3).join("、")} 的解释力。`;
  return `建议方案（未验证）：${theoryHint}${methodHint}`;
}

function buildDataMethodSuggestion(cluster: ThemeCluster, cards: PaperCard[]) {
  const data = cluster.dataSources.length ? cluster.dataSources.join("、") : unique(cards.map((card) => card.data).filter(isUseful)).slice(0, 4).join("、");
  const methods = cluster.methods.length ? cluster.methods.join("、") : "面板固定效应、DID、空间计量或调查数据分析";
  return `建议方案（未验证）：当前卡片中的数据线索为 ${data || "待补充"}；可优先比较 ${methods}，最终方案需结合真实数据可得性和识别条件决定。`;
}

function buildNextEvidence(cluster: ThemeCluster) {
  return [
    `为“${cluster.label}”保存 3 条结果段或结论段原文证据。`,
    "补齐每篇核心文献的数据来源、样本范围和方法字段。",
    "寻找 2 篇结论相反或边界条件不同的文献，用来写争议和空白。",
  ];
}

function buildGapEvidenceSummary(cluster: ThemeCluster) {
  const paperTitles = uniqueReviewPaperTitles(cluster.papers.map((paper) => paper.title), 5);
  const papers = paperTitles
    .map((title) => {
      const paper = cluster.papers.find((item) => normalizeReviewPaperTitle(item.title) === title);
      return `${title}（${paper?.year || "年份待确认"}）`;
    })
    .join("；");
  const methodText = cluster.methods.length ? `方法线索包括 ${cluster.methods.slice(0, 4).join("、")}。` : "方法线索仍需补充。";
  const theoryText = cluster.theories.length ? `理论线索包括 ${cluster.theories.slice(0, 4).join("、")}。` : "理论线索仍需补充。";
  return `当前有 ${cluster.papers.length} 篇相关文献、${cluster.evidenceCount} 条可回溯证据线索。代表文献：${papers || "待补"}。${theoryText}${methodText}`;
}

function buildGapWritableParagraph(cluster: ThemeCluster, gapTitleText: string, evidenceLevelOverride?: "high" | "medium" | "low") {
  const representativePapers = cluster.papers
    .slice(0, 4)
    .map((paper) => `${paper.authors && paper.authors !== "作者待确认" ? paper.authors.split(/[;；、,，]/)[0] : paper.title}（${paper.year}）`)
    .join("、");
  const findings = cluster.findings.filter(isUseful).slice(0, 3);
  const theories = cluster.theories.filter(isUseful).slice(0, 3);
  const methods = cluster.methods.filter(isUseful).slice(0, 3);
  const dataSources = cluster.dataSources.filter(isUseful).slice(0, 3);
  const gaps = cluster.gaps.filter(isUseful).slice(0, 2);
  const evidenceLevel =
    evidenceLevelOverride || (cluster.evidenceCount >= cluster.papers.length * 2 ? "high" : cluster.evidenceCount >= Math.max(2, cluster.papers.length) ? "medium" : "low");
  const paperCountText = `${cluster.papers.length} 篇相关文献`;
  const evidenceCountText = `${cluster.evidenceCount} 条可回溯证据`;
  const paperLead = representativePapers ? `以 ${representativePapers} 等文献为代表，` : "从当前本地文献看，";
  const progressSentence = buildClusterProgressSentence(cluster, findings);
  const theorySentence = theories.length
    ? `从理论解释看，相关研究涉及${theories.join("、")}等线索，下一步应比较这些理论分别解释了哪些机制、不能解释哪些边界情境。`
    : "从理论解释看，现有材料尚未形成稳定机制框架，容易停留在政策背景或现象描述层面。";
  const methodSentence = methods.length
    ? `从方法与数据看，现有研究多采用${methods.join("、")}，${dataSources.length ? `并使用${dataSources.join("、")}等数据来源` : "但数据来源和变量口径仍需补充"}，因此可以进一步比较结论差异来自识别策略、样本范围还是变量口径。`
    : "从方法与数据看，当前材料还没有充分呈现数据来源、识别策略和变量设定，难以判断结论差异来自事实差异还是方法差异。";
  const gapSentence = buildGapBoundarySentence(cluster, gapTitleText, gaps);

  if (evidenceLevel === "low") {
    const reviewedCount = cluster.papers.filter((paper) => paper.reviewed).length;
    const lowReason =
      cluster.evidenceCount >= 6
        ? `虽然已有 ${paperCountText} 和 ${evidenceCountText}，但只有 ${reviewedCount}/${cluster.papers.length} 篇达到复核状态，系统不能把未经核验的线索直接写成研究空白。`
        : `当前只有 ${paperCountText}、${evidenceCountText}，证据厚度不足，直接写入正文容易变成没有来源支撑的判断。`;
    return [
      `暂不建议写成综述段落。${lowReason}`,
      `核验任务 1：回到这些文献的摘要、理论机制、方法和结论段，各保存 1 条能支撑“${cluster.label}”的原文摘录。`,
      "核验任务 2：补充至少 2 篇结论相反、边界条件不同或方法不同的文献，用来判断这是不是一个真实空白。",
      `核验任务 3：完成补证后再生成综述段落，重点核对“${gapTitleText}”是否同时具备理论缺口、方法缺口和证据缺口。`,
    ].join("\n");
  }

  const evidenceBoundary =
    evidenceLevel === "high"
      ? `目前已有 ${paperCountText} 和 ${evidenceCountText}，可以作为综述主线，但仍需逐条核对页码和上下文。`
      : `目前已有 ${paperCountText} 和 ${evidenceCountText}，可作为候选段落，但还需要补充反例文献或不同方法证据。`;

  return `${paperLead}${progressSentence}${theorySentence}${methodSentence}${gapSentence}${evidenceBoundary}据此，综述可将该方向概括为一条“概念界定-机制解释-方法识别-边界条件”的问题链：先梳理已有研究如何界定${cluster.label}，再比较不同文献采用的理论与方法，最后回到“${gapTitleText}”提出可检验的后续研究问题。`;
}

function buildGapBoundarySentence(cluster: ThemeCluster, gapTitleText: string, gaps: string[]) {
  const explicitSignal = gaps.length ? `已有 ${gaps.length} 条不足或未来研究线索可供核验，` : "";
  if (/农业社会化服务/.test(cluster.label)) {
    return `${explicitSignal}但它们不宜直接作为结论照搬。更稳妥的归纳是：现有研究对服务供给、组织信任和契约治理的讨论仍较分散，尚未充分解释不同服务主体、不同地区和不同农户类型下的作用边界，这为“${gapTitleText}”提供了问题入口。`;
  }
  if (/数字/.test(cluster.label)) {
    return `${explicitSignal}但它们需要先回到原文核对。更稳妥的归纳是：现有研究对数字技术的赋能效果已有讨论，但对数据治理、场景适配、组织能力和数字鸿沟如何共同限制技术转化，仍缺少跨文献比较。`;
  }
  if (/农民增收|收入/.test(cluster.label)) {
    return `${explicitSignal}但仍需避免把单篇不足放大为领域空白。更稳妥的归纳是：现有研究对收入增长关注较多，对收入质量、稳定性、分配效应和脆弱农户的差异化受益解释仍不足。`;
  }
  if (/绿色|韧性|气候/.test(cluster.label)) {
    return `${explicitSignal}但仍需区分宏观效率结论和微观适应机制。更稳妥的归纳是：现有研究对绿色转型和韧性提升已有积累，但对气候冲击、资源约束和农户适应行为之间的机制链条仍需进一步比较。`;
  }
  return `${explicitSignal}但仍不能直接写成确定空白。更稳妥的归纳是：“${gapTitleText}”目前更像一条待验证问题链，需要继续补充原文证据、反例文献和方法比较。`;
}

function buildClusterProgressSentence(cluster: ThemeCluster, findings: string[]) {
  const base = findings.length
    ? `本地文献中已经清洗出 ${findings.length} 条结论线索，说明该主题具备进一步综合的材料基础。`
    : "当前库中尚缺少能够支撑综述判断的结果段或结论段证据。";
  if (/农业社会化服务/.test(cluster.label)) {
    return `${base}综合来看，已有研究主要把农业社会化服务理解为连接小农户与现代农业的组织机制：一方面通过专业化分工、服务可得性和交易成本下降影响农户行为，另一方面其效果又受信任关系、服务供给质量和地区制度环境约束。`;
  }
  if (/数字/.test(cluster.label)) {
    return `${base}综合来看，数字技术相关文献并不只是讨论技术本身，而是关注技术能否嵌入生产、经营、治理和服务体系；真正的争议集中在数据治理、场景适配、数字鸿沟和组织能力是否足以支撑技术转化。`;
  }
  if (/农民增收|收入/.test(cluster.label)) {
    return `${base}综合来看，农民增收研究正在从“收入是否增长”转向“收入结构、收入韧性和分配效应是否改善”；关键问题是不同政策、服务和数字化路径对不同农户群体的作用是否一致。`;
  }
  if (/绿色|韧性|气候/.test(cluster.label)) {
    return `${base}综合来看，绿色发展与气候韧性文献强调外部冲击、资源约束和适应能力之间的关系；后续综述需要区分宏观效率改善、微观行为调整和区域异质性三类证据。`;
  }
  if (/生产率|效率|全要素/.test(cluster.label)) {
    return `${base}综合来看，生产率与效率文献关注要素配置、技术进步和制度环境如何共同影响农业绩效；后续需要比较不同指标口径和识别策略带来的结论差异。`;
  }
  return `${base}综合来看，${cluster.label}已经形成一定研究积累，但还需要把单篇发现进一步整理为“问题—机制—证据—边界”的综述链条。`;
}

function buildMissingLiteratureList(cluster: ThemeCluster) {
  const list = ["同主题高被引综述或理论综述", "结论相反或不显著的反例文献", "能够解释异质性和边界条件的机制文献"];
  if (!cluster.methods.length) list.push("方法和识别策略文献");
  if (!cluster.dataSources.length) list.push("可复用数据来源或指标构建文献");
  if (cluster.papers.length < 5) list.push("近三年中英文核心期刊文献");
  return list.slice(0, 6);
}

function buildCounterEvidenceQueries(cluster: ThemeCluster, researchTopic: string) {
  const base = researchTopic || cluster.label;
  const method = cluster.methods[0] || "实证";
  return [
    `${base} 相反结论 不显著`,
    `${base} 异质性 边界条件`,
    `${base} ${method} 稳健性`,
    `${cluster.label} 机制检验 中介效应 调节效应`,
  ];
}

function findGapEvidenceCandidates(cluster: ThemeCluster, gapTitleText: string): EvidenceCandidate[] {
  const keywords = unique(
    [
      cluster.label,
      gapTitleText,
      ...cluster.theories,
      ...cluster.methods,
      ...cluster.dataSources,
      ...cluster.findings.slice(0, 3),
    ]
      .flatMap(tokenizeForMatch)
      .filter((item) => item.length >= 2),
  );
  const scored = cluster.papers
    .flatMap((paper) => paper.evidenceCandidates)
    .filter(isEvidenceCandidateUsable)
    .map((candidate) => ({
      ...candidate,
      score: scoreEvidenceCandidate(candidate, keywords),
    }))
    .filter((candidate) => (candidate.score || 0) > 0)
    .sort((left, right) => (right.score || 0) - (left.score || 0));
  return uniqueEvidenceCandidates(scored).slice(0, 8);
}

function scoreEvidenceCandidate(candidate: EvidenceCandidate, keywords: string[]) {
  const content = `${candidate.text} ${candidate.explanation} ${candidate.writingUse || ""} ${candidate.sourceSection || ""}`.toLowerCase();
  const title = candidate.paperTitle.toLowerCase();
  const keywordScore = keywords.reduce((sum, keyword) => sum + (content.includes(keyword.toLowerCase()) ? 2 : 0), 0);
  if (keywordScore <= 0) return 0;
  const titleScore = keywords.some((keyword) => title.includes(keyword.toLowerCase())) ? 1 : 0;
  const typeScore = candidate.type === "claim_link" ? 5 : candidate.type === "evidence" ? 4 : 2;
  const pageScore = candidate.pageNumber ? 1 : 0;
  return keywordScore + titleScore + typeScore + pageScore;
}

function tokenizeForMatch(value: string) {
  const text = clean(value, "", 260);
  if (!text) return [];
  const rough = text
    .replace(/[“”"'\[\]（）()《》、，。；;:：]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const chinesePhrases = Array.from(text.matchAll(/[\u4e00-\u9fa5]{2,12}/g)).map((match) => match[0]);
  const englishWords = Array.from(text.matchAll(/[a-zA-Z][a-zA-Z-]{2,}/g)).map((match) => match[0]);
  return unique([...rough, ...chinesePhrases, ...englishWords]).slice(0, 30);
}

function fallbackGap(cards: PaperCard[], researchTopic: string) {
  return {
    id: "gap-fallback",
    title: researchTopic ? `${researchTopic}的证据链仍需补强` : "当前文献库尚未形成稳定研究空白",
    cluster: "综合主题",
    whyGap: "当前文献数量或关键字段不足，系统只能判断材料尚未形成可写的高质量空白。",
    whyTopJournal: "CSSCI 中文综述需要可追溯证据、理论比较、方法比较和反例文献；当前需要先补齐这些基础。",
    suggestedQuestion: "哪些文献能共同支撑一个清晰机制？哪些结论只是单篇发现？",
    feasibleDesign: "先按主题选择 10 篇核心文献，补齐方法、数据、结论和原文证据。",
    dataAndMethod: "待补充。",
    risk: "如果直接写，会变成文献摘要堆砌。",
    nextEvidence: ["补关键字段。", "保存原文摘录。", "补相邻理论和方法文献。"],
    evidenceSummary: "当前还没有形成稳定的主题簇和证据链。",
    writableParagraph: "暂不建议写成综述段落。请先补齐文献字段、原文摘录和方法信息。",
    missingLiterature: ["同主题高被引综述", "方法文献", "反例或边界条件文献"],
    counterEvidenceQueries: ["同主题 相反结论", "同主题 异质性 边界条件", "同主题 方法比较"],
    evidenceCandidates: [],
    evidenceLevel: "low" as const,
    formalParagraphReady: false,
    verifiedSynthesisIds: [] as string[],
    pendingSynthesisIds: [] as string[],
    paragraphBoundary: "尚未绑定经过用户确认的跨文献判断，因此不能作为正式综述段落。",
    maturityScore: 8,
    maturityLabel: "阅读任务",
    maturityDecision: "暂不建议写成研究空白",
    maturityReasons: ["文献数量不足", "缺少原文证据", "缺少理论和方法对比", "缺少稳定空白线索"],
    cssciReviewGate: {
      score: 18,
      level: "reading" as const,
      verdict: "暂不宜写成空白（18/100）：先按阅读任务补证据、理论和方法",
      checks: [
        { name: "问题重要性", status: "weak" as const, finding: "相关文献偏少。", fix: "至少补 3-5 篇同主题核心文献。" },
        { name: "贡献清晰度", status: "fail" as const, finding: "还没有足够明确的空白线索。", fix: "拆分理论、方法、数据或边界条件缺口。" },
        { name: "证据厚度", status: "fail" as const, finding: "缺少原文摘录和证据链。", fix: "补摘要、方法、结果、结论四类原文证据。" },
      ],
      fatalRisks: ["贡献清晰度未过关：还没有足够明确的空白线索", "证据厚度未过关：缺少原文摘录和证据链"],
      upgradeActions: ["先补齐文献字段和原文摘录", "补理论、方法和反例文献", "重新生成 CSSCI 综述包"],
    },
    writability: "只适合作为阅读和补证据任务，不建议直接写入综述。",
    verificationAction: "先补齐元数据、摘要、方法、结论和至少 3 条原文摘录，再重新生成。",
    relatedPapers: cards.slice(0, 5).map((paper) => ({ id: paper.id, title: paper.title, year: paper.year, journal: paper.journal })),
  };
}

function mechanismSentence(cluster: ThemeCluster) {
  if (/农业社会化服务/.test(cluster.label)) return "核心机制可围绕交易成本下降、服务可得性提升、风险分担和小农户组织化展开。";
  if (/数字/.test(cluster.label)) return "核心机制可围绕信息成本、技术采纳、生产决策、市场连接和数字鸿沟展开。";
  if (/农民增收/.test(cluster.label)) return "核心机制可围绕要素配置、就业转移、经营收益、收入韧性和分配效应展开。";
  return `核心机制可围绕 ${cluster.theories.join("、") || cluster.label} 展开。`;
}

function parseKeyInfo(paper: ReviewPaper): Record<string, string> {
  let reviewableSuggestion: Record<string, string> | null = null;
  const corpus = buildPaperSourceCorpus(paper);
  for (const extraction of paper.keyInfoExtractions || []) {
    try {
      const parsed = JSON.parse(extraction.resultJson || "{}") as Record<string, unknown>;
      const values = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === "string")) as Record<string, string>;
      if (extraction.status === "confirmed") return reviewableSuggestedValues(parsed, values, corpus);
      if (!reviewableSuggestion && /^(pending|needs_review)$/i.test(extraction.status || "")) {
        reviewableSuggestion = reviewableSuggestedValues(parsed, values, corpus);
      }
    } catch {
      continue;
    }
  }
  return reviewableSuggestion || {};
}

function reviewableSuggestedValues(parsed: Record<string, unknown>, values: Record<string, string>, corpus: string) {
  const sources = parsed.sources && typeof parsed.sources === "object" && !Array.isArray(parsed.sources)
    ? parsed.sources as Record<string, { sourceText?: string; sourceSection?: string; evidenceConfidence?: number }>
    : {};
  const lowRiskFields = new Set(["researchTopic", "researchObject", "researchRegion", "relevanceToUser", "studyType"]);
  const candidates = { ...values };
  for (const field of ["mainFindings"]) {
    if (candidates[field]) continue;
    const sourceText = clean(sources[field]?.sourceText, "", 520);
    const inferred = inferReviewSuggestionFromSource(field, sourceText);
    if (inferred) candidates[field] = inferred;
  }
  return Object.fromEntries(Object.entries(candidates).filter(([field, value]) => {
    if (!normalizeFieldForReview(value, keyInfoFieldKind(field))) return false;
    if (lowRiskFields.has(field)) return true;
    const source = sources[field];
    const sourceText = clean(source?.sourceText, "", 520);
    if (!isAuthenticSourceEvidence(sourceText, corpus)) return false;
    if (!doesEvidenceSupportField(field, value, sourceText)) return false;
    const confidence = Number(source?.evidenceConfidence ?? 0);
    const sourceSection = String(source?.sourceSection || "");
    const directFindingSource = field === "mainFindings" && /(摘要|结果|结论)/.test(sourceSection) && /(研究发现|结果表明|结果显示|实证结果|本文发现)/.test(sourceText);
    return Boolean(sourceText) && !/待补证据|未定位|无法定位/.test(sourceSection) && (!confidence || confidence >= 0.45 || directFindingSource);
  }));
}

function inferReviewSuggestionFromSource(field: string, sourceText: string) {
  if (field !== "mainFindings" || !sourceText) return "";
  const match = sourceText.match(/(?:研究发现|结果表明|结果显示|实证结果|本文发现)[：:,，\s]*(.{18,260}?)(?:[。；;]|$)/);
  if (!match?.[1]) return "";
  return clean(`本文发现，${match[1]}`, "", 300);
}

function keyInfoFieldKind(field: string): ReviewFieldKind {
  const kinds: Record<string, ReviewFieldKind> = {
    researchTopic: "topic",
    theoreticalBases: "theory",
    researchMethods: "method",
    dataSources: "data",
    coreVariables: "variables",
    mainFindings: "finding",
    mainArguments: "paragraph",
    secondaryArguments: "paragraph",
    academicContribution: "contribution",
    innovations: "contribution",
    limitations: "limitation",
    researchGaps: "gap",
    futureDirections: "future",
  };
  return kinds[field] || "paragraph";
}

type ReviewFieldKind = "topic" | "theory" | "hypothesis" | "method" | "data" | "variables" | "finding" | "contribution" | "limitation" | "gap" | "future" | "paragraph" | "title";

function safeFirstUseful(values: Array<string | null | undefined>, kind: ReviewFieldKind) {
  return values.map((value) => normalizeFieldForReview(value, kind)).find(isUseful) || "待确认";
}

function isUseful(value?: string | null) {
  const text = clean(value, "", 360);
  return Boolean(text) && !pendingPattern.test(text) && !isReviewNoise(text) && !looksLikeBrokenExtractionFragment(text) && !/未定位可靠结论|AI 核验任务|建议先|需要补|待补证据/.test(text);
}

function normalizeFieldForReview(value: string | null | undefined, kind: ReviewFieldKind) {
  const max = kind === "paragraph" ? 900 : kind === "title" ? 120 : 360;
  const text = clean(value, "", max)
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .replace(/^(候选观点|可写观点|AI\s*概括|AI\s*判断|建议|结论|摘要|关键词|关键字)[：:]\s*/i, "")
    .replace(/^(核心机制|写作价值|经验路径|创新点|风险提醒|研究问题|可能贡献|数据与方法)[：:]\s*/u, "")
    .trim();
  if (!text || pendingPattern.test(text) || isReviewNoise(text)) return "";

  if (kind === "contribution" && /(致谢|感谢|funding|acknowledg|author contribution|作者贡献|基金项目)/i.test(text)) return "";
  if ((kind === "limitation" || kind === "gap" || kind === "future") && looksLikeReferenceFragment(text)) return "";
  if ((kind === "limitation" || kind === "gap" || kind === "future") && looksLikeUnsupportedListFragment(text)) return "";
  if ((kind === "finding" || kind === "contribution" || kind === "limitation" || kind === "gap" || kind === "future") && isLowInformationAcademicSentence(text)) return "";
  if ((kind === "finding" || kind === "contribution" || kind === "limitation") && /^[A-Za-z\s,.;:'"()%-]{20,}$/.test(text) && !/(find|result|show|suggest|indicat|conclud|limit|gap|future|contribut|effect|impact|mechanism|evidence)/i.test(text)) return "";
  if (kind === "hypothesis" && !isUsableReviewHypothesis(text)) return "";

  return text;
}

function cleanAcademic(value: string | null | undefined, fallback: string, max: number, kind: ReviewFieldKind = "paragraph") {
  const normalized = normalizeFieldForReview(value, kind);
  return normalized ? clean(normalized, fallback, max) : fallback;
}

function isReviewNoise(text: string) {
  const value = clean(text, "", 420);
  if (!value) return true;
  if (/^(DOI|http|https|www\.|CNKI|中国知网|中图分类号|文献标识码|收稿日期|作者简介|通讯作者|基金项目|项目编号|参考文献|References?)[：:\s]/i.test(value)) return true;
  if (/(邮箱|Email|E-mail|电话|邮编|基金资助|责任编辑|版权所有|下载次数|被引频次|文章来源|刊名|页码|卷号|期号)/i.test(value)) return true;
  if (looksLikeReferenceFragment(value)) return true;
  if (looksLikeBrokenExtractionFragment(value)) return true;
  if (hasTooManyNumbers(value)) return true;
  if (value.length < 2) return true;
  return false;
}

function looksLikeReferenceFragment(text: string) {
  const value = clean(text, "", 360);
  if (/^\[?\d{1,3}\]?\s*[A-Z][A-Za-z,-]+/.test(value)) return true;
  if (/^\(?\d{4}[a-z]?\)?[,，;；]/.test(value)) return true;
  if (/^\d{4}[a-z]?[\)）]?[，,;；]/.test(value)) return true;
  if (/\b(et al\.|doi\.org|Retrieved from|Available at|Press|Publisher)\b/i.test(value) && !/(研究|发现|表明|影响|机制|结果|结论|不足|未来|show|find|suggest|effect|impact)/i.test(value)) return true;
  return false;
}

function looksLikeUnsupportedListFragment(text: string) {
  const value = clean(text, "", 260);
  if (/^(一是|二是|三是|四是|首先|其次|再次|最后|此外|同时|另一方面|第[一二三四五六七八九十]+)[，,、]/.test(value) && value.length < 80) return true;
  if (/^(Finally|In addition|Moreover|Second|Third|First)\b/i.test(value) && value.length < 90) return true;
  return false;
}

function looksLikeBrokenExtractionFragment(text: string) {
  const value = clean(text, "", 420);
  if (!value) return true;
  if (/(在面,制定|政青岛市|革虽然|推”比例|各领与|合力训|与度不够|，\s*[A-Za-z]{1,2}\s*[，。])/.test(value)) return true;
  if (/[A-Za-z]{3,}[\u4e00-\u9fa5]{2,}|[\u4e00-\u9fa5]{2,}[A-Za-z]{3,}/.test(value) && !/(AI|DID|TFP|CSSCI|SSCI|CNKI|GB\/T|GB|APA|DOI|COVID|ICT|GPS|GIS|OLS|IV|SEM|DEA)/.test(value)) return true;
  if (/[\u4e00-\u9fa5]\s+[，。；：、]/.test(value)) return true;
  if (/(?:[a-zA-Z]\s){6,}[a-zA-Z]/.test(value)) return true;
  const weirdMarks = value.match(/[()[\]{}<>]/g)?.length || 0;
  if (value.length > 50 && weirdMarks / value.length > 0.08) return true;
  const punctuationRuns = value.match(/[，,。.;；:：]{2,}/g)?.length || 0;
  if (punctuationRuns >= 2) return true;
  return false;
}

function hasTooManyNumbers(text: string) {
  const value = clean(text, "", 240);
  const numberLike = value.match(/[0-9.%-]/g)?.length || 0;
  return value.length > 20 && numberLike / Math.max(value.length, 1) > 0.45;
}

function isLowInformationAcademicSentence(text: string) {
  const value = clean(text, "", 420);
  if (value.length < 8) return true;
  if (/^(本文|文章|本研究|研究|分析|探讨|讨论|介绍|阐述)[了的]*[。.]?$/.test(value)) return true;
  if (/^(Section|Chapter)\s+["“]?(Introduction|Literature review|Conclusion|Methods?)["”]?\s+/i.test(value)) return true;
  if (/^(Finally|In conclusion|This paper concludes)\b/i.test(value) && value.length < 80) return true;
  if (/^[,，;；。.()（）\sA-Za-z0-9-]+$/.test(value) && value.split(/\s+/).length <= 5) return true;
  return false;
}

function flatLabels(values: string[]) {
  return values
    .filter(isUseful)
    .flatMap((value) => value.split(/[;；、,，]/))
    .map((value) => clean(value, "", 40))
    .filter(isUseful);
}

type ReviewLabelKind = "method" | "data" | "theory" | "generic";

function canonicalReviewLabels(values: string[], kind: ReviewLabelKind = "generic") {
  const raw = unique(flatLabels(values).map(normalizeReviewLabel)).filter(isUseful);
  if (!raw.length) return [];

  const used = new Set<number>();
  const merged: string[] = [];
  const addGroup = (label: string, matcher: (value: string) => boolean) => {
    const matched = raw
      .map((value, index) => ({ value, index }))
      .filter(({ value }) => matcher(value));
    if (!matched.length) return;
    merged.push(label);
    matched.forEach(({ index }) => used.add(index));
  };

  if (kind === "method") {
    addGroup("问卷/调查研究", (value) => /(问卷|调查研究|问卷调查|survey)/i.test(value));
    addGroup("规范分析/政策分析", (value) => /(规范分析|政策分析|制度分析|政策文本分析)/.test(value));
    addGroup("系统综述/元分析", (value) => /(系统综述|元分析|meta)/i.test(value));
    addGroup("双重差分 DID", (value) => /(双重差分|DID)/i.test(value));
    addGroup("固定效应/面板模型", (value) => /(固定效应|面板模型|面板数据分析)/.test(value));
    addGroup("空间计量模型", (value) => /(空间计量|空间杜宾|SDM|SAR|SEM)/i.test(value));
    addGroup("工具变量法", (value) => /(工具变量|IV|内生性)/i.test(value));
    addGroup("案例研究/访谈", (value) => /(案例|访谈|田野|质性)/.test(value));
  }

  if (kind === "data") {
    addGroup("政策文本/文献资料", (value) => /(政策文本|文献资料|政策文件|文本资料|法律法规)/.test(value));
    addGroup("问卷/调查数据", (value) => /(问卷|调查数据|农户调查|survey)/i.test(value));
    addGroup("面板/统计数据", (value) => /(面板|统计数据|年鉴|统计年鉴|统计公报|宏观数据)/.test(value));
    addGroup("遥感/气象数据", (value) => /(遥感|气象|温度|降水|夜间灯光|NDVI)/i.test(value));
    addGroup("案例/访谈资料", (value) => /(案例|访谈|田野|质性资料)/.test(value));
  }

  return unique([
    ...merged,
    ...raw.filter((_, index) => !used.has(index)),
  ]).filter((value) => !isGenericReviewLabel(value));
}

function normalizeReviewLabel(value: string) {
  return clean(value, "", 50)
    .replace(/^数据来源[：:]?国家统计局官网$/u, "国家统计局统计数据")
    .replace(/问卷调查研究/g, "问卷/调查研究")
    .replace(/问卷调查/g, "问卷/调查研究")
    .replace(/调查问卷/g, "问卷/调查研究")
    .replace(/文献研究/g, "文献综述")
    .replace(/案例分析/g, "案例研究")
    .replace(/面板数据$/g, "面板/统计数据")
    .replace(/政策分析法/g, "政策分析")
    .replace(/规范研究/g, "规范分析")
    .trim();
}

function isGenericReviewLabel(value: string) {
  return /^(方法|研究方法|数据|数据来源|理论|理论基础|未识别|待补充|暂无|不适用)$/i.test(clean(value, "", 30));
}

function unique(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clean(value?: string | null, fallback = "", max = 240) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[\u0000-\u001f]/g, " ")
    .trim();
  return (text || fallback).slice(0, max);
}

function cleanJournal(value?: string | null) {
  const text = clean(value, "", 120);
  if (!text || /基金|项目|作者简介|通讯作者|编号/.test(text)) return "期刊待确认";
  return text;
}

function compactText(text: string, max: number) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, Math.round(max * 0.65))} ${cleaned.slice(-Math.round(max * 0.35))}`;
}

function placeholder(count: number) {
  return Array.from({ length: Math.min(count, 20) }, () => ({}));
}

function inferTopic(text: string) {
  if (/农业社会化服务/.test(text)) return "农业社会化服务";
  if (/农民增收|收入/.test(text)) return "农民增收";
  if (/数字农业|数字乡村|智慧农业|人工智能|AI/.test(text)) return "数字农业与智慧农业";
  if (/绿色|韧性|气候/.test(text)) return "农业绿色发展与韧性";
  return "";
}

function inferTheory(text: string) {
  const matches = [
    [/交易成本/, "交易成本理论"],
    [/空间溢出|知识溢出/, "空间/知识溢出理论"],
    [/社会资本/, "社会资本理论"],
    [/资源配置/, "资源配置理论"],
    [/产业集聚/, "产业集聚理论"],
  ];
  return matches.filter(([regex]) => (regex as RegExp).test(text)).map(([, label]) => label).join("；");
}

function inferMethod(text: string) {
  const matches = [
    [/双重差分|DID/i, "双重差分 DID"],
    [/固定效应/, "固定效应模型"],
    [/面板数据/, "面板数据分析"],
    [/空间计量/, "空间计量模型"],
    [/问卷|调查/, "问卷/调查研究"],
    [/案例/, "案例分析"],
    [/文献综述/, "文献研究"],
  ];
  return matches.filter(([regex]) => (regex as RegExp).test(text)).map(([, label]) => label).join("；");
}

function inferData(text: string) {
  const matches = [
    [/CFPS|中国家庭追踪调查/, "CFPS"],
    [/CHARLS|中国健康与养老追踪调查/, "CHARLS"],
    [/统计年鉴/, "统计年鉴"],
    [/面板数据/, "面板数据"],
    [/问卷|调查/, "问卷调查数据"],
  ];
  return matches.filter(([regex]) => (regex as RegExp).test(text)).map(([, label]) => label).join("；");
}

function inferVariables(text: string) {
  const matches = [
    [/收入/, "农户收入"],
    [/全要素生产率|TFP/i, "农业全要素生产率"],
    [/数字素养|数字化/, "数字素养/数字化水平"],
    [/社会化服务/, "农业社会化服务水平"],
    [/韧性/, "农业/农户韧性"],
  ];
  return matches.filter(([regex]) => (regex as RegExp).test(text)).map(([, label]) => label).join("；");
}

function inferFinding(text: string) {
  const match = text.match(/(?:研究发现|结果表明|结论|conclusion|findings)[：:，,\s]*(.{24,180})/i);
  return match ? clean(match[1], "", 180) : "";
}
