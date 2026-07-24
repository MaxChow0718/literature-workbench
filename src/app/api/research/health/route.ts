import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { analyzePaperHealth, analyzeResearchWorkspace, QUALITY_EXCELLENT_SCORE, QUALITY_USABLE_SCORE, type PaperHealthCheck, type PaperHealthReport, type PaperLike } from "@/lib/research-intelligence";
import { resolveKeyInfoHealthState } from "@/lib/key-info-health-state.mjs";

type HealthPaperSummary = {
  id: string;
  title: string;
  journal: string | null;
  year: number | null;
  updatedAt: Date | string | null;
  authorNames: string[];
};

type HealthPaperRecord = {
  id: string;
  title: string;
  fileName: string | null;
  abstract: string | null;
  extractedText: string | null;
  pdfText: string | null;
  journal: string | null;
  publisher: string | null;
  year: number | null;
  doi: string | null;
  keywords: string | null;
  status: string;
  readingStatus: string;
  ocrStatus: string;
  textExtractedAt: Date | null;
  researchTopic: string | null;
  researchObject: string | null;
  researchRegion: string | null;
  dataSources: string | null;
  researchMethod: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  researchHypotheses: string | null;
  mainArguments: string | null;
  secondaryArguments: string | null;
  mainFindings: string | null;
  academicContribution: string | null;
  researchGaps: string | null;
  futureDirections: string | null;
  innovations: string | null;
  limitations: string | null;
  quotableStatements: string | null;
  relevanceToUser: string | null;
  updatedAt: Date;
  authors: Array<{ author: { name: string } }>;
  keyInfoExtractions: Array<{ resultJson: string; status: string }>;
  _count: { pageTexts: number; excerpts: number; evidenceLinks: number; evidences: number; knowledgeNodes: number };
};

type HealthItem = {
  paper: HealthPaperSummary;
  health: PaperHealthReport;
  failedChecks: PaperHealthCheck[];
  primaryFailure: string;
};

const regressionLabels: Record<string, { label: string; description: string }> = {
  metadata: { label: "元数据可引用", description: "题名、作者、期刊、年份和摘要不会让引用或矩阵出错。" },
  readableText: { label: "可读文本可用", description: "正文足够完整，可以阅读、搜索和保存摘录。" },
  sourceMatch: { label: "题文匹配", description: "题名、摘要和正文主题没有明显错配，避免把另一篇文章整理进矩阵。" },
  keyInfo: { label: "关键字段完整", description: "研究主题、方法和主要结论已经形成结构化字段。" },
  evidence: { label: "证据可追溯", description: "至少有摘录或证据句可以回到原文核对。" },
  knowledge: { label: "知识网络已连接", description: "文献已经关联到主题、理论、方法或变量节点。" },
  matrix: { label: "综述矩阵可用", description: "文献已达到进入矩阵和综述素材的最低质量。" },
};

export async function GET() {
  const userId = await getDefaultUserId();
  const [papers, claims, nodes] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        fileName: true,
        abstract: true,
        extractedText: true,
        pdfText: true,
        journal: true,
        publisher: true,
        year: true,
        doi: true,
        keywords: true,
        status: true,
        readingStatus: true,
        ocrStatus: true,
        textExtractedAt: true,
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
        updatedAt: true,
        authors: {
          select: { author: { select: { name: true } } },
          orderBy: { order: "asc" },
        },
        keyInfoExtractions: {
          where: { status: { notIn: ["superseded", "rejected"] } },
          select: { resultJson: true, status: true },
          orderBy: { createdAt: "desc" },
          take: 3,
        },
        _count: {
          select: {
            excerpts: true,
            evidenceLinks: true,
            evidences: true,
            knowledgeNodes: true,
            pageTexts: true,
          },
        },
      },
      orderBy: [{ updatedAt: "desc" }],
      take: 300,
    }),
    prisma.claim.findMany({
      where: { userId },
      select: {
        title: true,
        topic: true,
        statement: true,
        applicableSection: true,
        evidenceLinks: {
          select: {
            originalText: true,
            chineseExplanation: true,
            paperPosition: true,
            paper: {
              select: {
                title: true,
                doi: true,
                researchMethod: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
    prisma.knowledgeNode.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        evidenceCount: true,
        paperCount: true,
        confirmedByUser: true,
        outgoingEdges: { select: { id: true } },
        incomingEdges: { select: { id: true } },
        papers: { select: { id: true } },
        excerpts: { select: { id: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 260,
    }),
  ]);

  const paperInputs = papers.map((paper) => toHealthPaper(paper));

  const items: HealthItem[] = paperInputs.map((paper) => {
    const health = analyzePaperHealth(paper.analysis);
    const failedChecks = health.checks.filter((check) => !check.ok);
    return {
      paper: paper.summary,
      health,
      failedChecks,
      primaryFailure: failedChecks[0]?.id ?? "ready",
    };
  });

  const sortedItems = [...items].sort((a, b) => {
    if (a.health.score !== b.health.score) return a.health.score - b.health.score;
    return String(b.paper.updatedAt ?? "").localeCompare(String(a.paper.updatedAt ?? ""));
  });
  const rawAverageScore = items.length ? Number((items.reduce((sum, item) => sum + item.health.score, 0) / items.length).toFixed(1)) : 0;
  const excellentCount = items.filter((item) => item.health.score >= QUALITY_EXCELLENT_SCORE).length;
  const reviewedCount = items.filter((item) => item.health.checks.find((check) => check.id === "reviewed")?.ok).length;
  const evidenceReadyCount = items.filter((item) => item.health.canEnterEvidence).length;
  const averageScore = items.length
    ? Math.round(
        rawAverageScore * 0.45 +
          (excellentCount / items.length) * 20 +
          (reviewedCount / items.length) * 25 +
          (evidenceReadyCount / items.length) * 10,
      )
    : 0;
  const failedCheckCounts = buildFailedCheckCounts(items);
  const regression = buildRegressionChecks(items);

  const workspaceReport = analyzeResearchWorkspace({
    papers: paperInputs.map((paper) => paper.analysis),
    claims,
    nodes,
  });

  return NextResponse.json({
    summary: {
      total: items.length,
      averageScore,
      rawAverageScore,
      targetScore: QUALITY_EXCELLENT_SCORE,
      usableScore: QUALITY_USABLE_SCORE,
      ready: excellentCount,
      usable: items.filter((item) => item.health.score >= QUALITY_USABLE_SCORE).length,
      excellent: excellentCount,
      needsPolish: items.filter((item) => item.health.score >= QUALITY_USABLE_SCORE && item.health.score < QUALITY_EXCELLENT_SCORE).length,
      needsRepair: items.filter((item) => item.health.score < QUALITY_EXCELLENT_SCORE).length,
      critical: items.filter((item) => item.health.score < 55).length,
      canEnterMatrix: items.filter((item) => item.health.canEnterMatrix).length,
      canEnterEvidence: items.filter((item) => item.health.canEnterEvidence).length,
      canEnterKnowledgeNetwork: items.filter((item) => item.health.canEnterKnowledgeNetwork).length,
      failedCheckCounts,
      regression,
      workspaceReport,
    },
    items: sortedItems,
  });
}

function toHealthPaper(paper: HealthPaperRecord) {
  const authorNames = paper.authors.map((item) => item.author.name).filter(Boolean);
  const relationCounts = paper._count;
  const keyInfoState = resolveKeyInfoHealthState(paper.keyInfoExtractions);
  const keyInfoSuggestionFields = extractKeyInfoSuggestionFields(keyInfoState.activeSuggestionResultJson);
  const assistedReview = extractAssistedReviewState(keyInfoState.confirmedResultJson);
  const analysis: PaperLike = {
    id: paper.id,
    title: paper.title,
    fileName: paper.fileName,
    abstract: paper.abstract,
    journal: paper.journal,
    publisher: paper.publisher,
    year: paper.year,
    doi: paper.doi,
    keywords: paper.keywords,
    status: paper.status,
    readingStatus: paper.readingStatus,
    ocrStatus: paper.ocrStatus,
    extractedText: paper.extractedText || textAvailabilitySignal(paper._count.pageTexts, paper.textExtractedAt, paper.ocrStatus),
    pdfText: paper.pdfText,
    researchTopic: paper.researchTopic,
    researchObject: paper.researchObject,
    researchRegion: paper.researchRegion,
    dataSources: paper.dataSources,
    researchMethod: paper.researchMethod,
    theoreticalBases: paper.theoreticalBases,
    coreVariables: paper.coreVariables,
    researchHypotheses: paper.researchHypotheses,
    mainArguments: paper.mainArguments,
    secondaryArguments: paper.secondaryArguments,
    mainFindings: paper.mainFindings,
    academicContribution: paper.academicContribution,
    researchGaps: paper.researchGaps,
    futureDirections: paper.futureDirections,
    innovations: paper.innovations,
    limitations: paper.limitations,
    quotableStatements: paper.quotableStatements,
    relevanceToUser: paper.relevanceToUser,
    authorNames,
    excerpts: countArray(relationCounts.excerpts),
    evidenceLinks: countArray(relationCounts.evidenceLinks),
    evidences: countArray(relationCounts.evidences),
    knowledgeNodes: countArray(relationCounts.knowledgeNodes),
    keyInfoReviewStatus: keyInfoState.reviewStatus,
    keyInfoAssistedReviewCompleted: assistedReview.completed,
    hasKeyInfoSuggestion: keyInfoSuggestionFields.length >= 2,
    keyInfoSuggestionFields,
  };

  return {
    analysis,
    summary: {
      id: paper.id,
      title: paper.title,
      journal: paper.journal,
      year: paper.year,
      updatedAt: paper.updatedAt,
      authorNames,
    },
  };
}

function extractAssistedReviewState(resultJson?: string | null) {
  if (!resultJson) return { completed: false };
  const payload = parseJsonRecord(resultJson);
  const groundingReview = parseRecord(payload.groundingReview);
  const assistedReview = parseRecord(groundingReview.assistedReview);
  return { completed: assistedReview.completed === true };
}

function extractKeyInfoSuggestionFields(resultJson?: string | null) {
  const fields = new Set<string>();
  if (!resultJson) return [];

  const payload = parseJsonRecord(resultJson);
  const sourceRecord = parseRecord(payload.sources);
  for (const field of ["researchTopic", "researchMethods", "mainFindings", "mainArguments", "theoreticalBases", "dataSources", "researchGaps", "futureDirections"]) {
    const source = parseRecord(sourceRecord[field]);
    const value = cleanSuggestionText(payload[field] ?? source.suggestion ?? source.value);
    if (value) fields.add(field);
  }
  return Array.from(fields);
}

function parseJsonRecord(value: string) {
  try {
    const parsed = JSON.parse(value);
    return parseRecord(parsed);
  } catch {
    return {};
  }
}

function parseRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function cleanSuggestionText(value: unknown) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (/^(未识别|待确认|暂无|不适用|null|undefined)$/i.test(text)) return "";
  if (/暂缺|没有找到足够稳定|没有生成建议|需要补证据|待复核/.test(text)) return "";
  if (text.length < 2) return "";
  return text;
}

function textAvailabilitySignal(pageTextCount: number, textExtractedAt?: Date | null, ocrStatus?: string | null) {
  if (ocrStatus !== "needs_ocr" && (pageTextCount > 0 || textExtractedAt)) return "可读文本".repeat(200);
  return "";
}

function countArray(count: number) {
  return Array.from({ length: Math.min(count, 30) });
}

function buildFailedCheckCounts(items: HealthItem[]) {
  const counts: Record<string, { label: string; count: number; action: string }> = {};
  for (const item of items) {
    for (const check of item.failedChecks) {
      counts[check.id] ??= { label: check.label, count: 0, action: check.action };
      counts[check.id].count += 1;
    }
  }
  return Object.entries(counts)
    .map(([id, value]) => ({ id, ...value }))
    .sort((a, b) => b.count - a.count);
}

function buildRegressionChecks(items: HealthItem[]) {
  const total = items.length;
  const passRate = (count: number) => (total ? Math.round((count / total) * 100) : 0);
  const countCheck = (id: string) => items.filter((item) => item.health.checks.find((check) => check.id === id)?.ok).length;
  const metadataPass = items.filter((item) => ["title", "authors", "journal", "year", "abstract", "sourceMatch"].every((id) => item.health.checks.find((check) => check.id === id)?.ok)).length;
  const values = [
    { id: "metadata", passed: metadataPass },
    { id: "readableText", passed: countCheck("text") },
    { id: "sourceMatch", passed: countCheck("sourceMatch") },
    { id: "keyInfo", passed: countCheck("keyInfo") },
    { id: "evidence", passed: countCheck("evidence") },
    { id: "knowledge", passed: countCheck("knowledge") },
    { id: "matrix", passed: items.filter((item) => item.health.canEnterMatrix).length },
  ];

  return values.map((item) => ({
    ...item,
    ...regressionLabels[item.id],
    total,
    passRate: passRate(item.passed),
    ok: total > 0 && passRate(item.passed) >= QUALITY_EXCELLENT_SCORE,
  }));
}
