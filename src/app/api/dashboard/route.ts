import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { paperListSelect, serializePaper } from "@/lib/papers";
import { buildWorkbenchTasks } from "@/lib/workbench-tasks";
import { analyzeClaimTrust, analyzeKnowledgeNetwork, analyzePaperHealth, analyzeResearchWorkspace, QUALITY_EXCELLENT_SCORE, QUALITY_USABLE_SCORE, type PaperLike } from "@/lib/research-intelligence";

type DashboardPaperShape = {
  id: string;
  title: string;
  fileName: string | null;
  abstract: string | null;
  journal: string | null;
  year: number | null;
  doi: string | null;
  keywords: string | null;
  status: string;
  readingStatus: string | null;
  ocrStatus: string | null;
  researchTopic: string | null;
  researchMethod: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  mainFindings: string | null;
  authors: Array<{ author: { name: string } }>;
  excerpts: unknown[];
  keyInfoExtractions?: Array<{ resultJson: string; status: string }>;
  knowledgeNodes: unknown[];
  _count: { pageTexts: number; excerpts: number; evidenceLinks: number; evidences: number; knowledgeNodes: number };
};

export async function GET() {
  const userId = await getDefaultUserId();
  const [total, toRead, read, core, allPapers, recentPapers, recentNotes, recentExcerpts, recentNodes, allNodes, claims, rawSuggestions, taskResult] = await Promise.all([
    prisma.paper.count({ where: { userId } }),
    prisma.paper.count({ where: { userId, status: { not: "read" } } }),
    prisma.paper.count({ where: { userId, status: "read" } }),
    prisma.paper.count({ where: { userId, isCore: true } }),
    prisma.paper.findMany({ where: { userId }, select: paperListSelect, orderBy: { updatedAt: "desc" }, take: 120 }),
    prisma.paper.findMany({ where: { userId }, select: paperListSelect, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.note.findMany({
      where: { userId },
      include: { paper: { select: { id: true, title: true, journal: true, year: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.excerpt.findMany({
      where: { userId },
      include: { paper: { select: { id: true, title: true, journal: true, year: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.knowledgeNode.findMany({ where: { userId, confirmedByUser: true }, orderBy: { updatedAt: "desc" }, take: 5 }),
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
      take: 200,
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
            paper: { select: { title: true, doi: true, researchMethod: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 120,
    }),
    prisma.aiSuggestion.findMany({ where: { userId, status: "pending" }, orderBy: { createdAt: "desc" }, take: 20 }),
    buildWorkbenchTasks(userId, { limit: 8 }),
  ]);
  const suggestions = dedupeSuggestions(rawSuggestions).slice(0, 5);
  const paperAnalysis = allPapers.map(toDashboardPaperAnalysis);
  const paperHealth = paperAnalysis.map(analyzePaperHealth);
  const claimTrust = claims.map(analyzeClaimTrust);
  const evidenceMaterialCount = allPapers.reduce((sum, paper) => sum + Number(paper._count?.excerpts || 0) + Number(paper._count?.evidences || 0) + Number(paper._count?.evidenceLinks || 0), 0);
  const evidenceBackedPaperCount = allPapers.filter((paper) => Number(paper._count?.excerpts || 0) + Number(paper._count?.evidences || 0) + Number(paper._count?.evidenceLinks || 0) > 0).length;
  const pendingEvidenceSuggestionCount = suggestions.filter((item) => /claim|evidence|观点|证据/i.test(String(item.type || "") + String(item.content || ""))).length;
  const formalEvidenceScore = average(claimTrust.map((item) => item.score));
  const materialCoverageScore = allPapers.length ? Math.round((evidenceBackedPaperCount / allPapers.length) * 100) : 0;
  const reliableClaimCount = claimTrust.filter((item) => item.status === "reliable").length;
  const candidateClaimCount = claimTrust.filter((item) => item.status === "candidate").length;
  const evidenceWorkflowScore = claimTrust.length
    ? Math.min(
        reliableClaimCount ? 92 : 90,
        Math.max(
          formalEvidenceScore,
          Math.round(
            Math.min(materialCoverageScore, 96) * 0.36 +
              Math.min(evidenceMaterialCount, 120) * 0.16 +
              Math.min(candidateClaimCount, 8) * 6 +
              Math.min(reliableClaimCount, 4) * 12,
          ),
        ),
      )
    : Math.min(88, Math.round(materialCoverageScore * 0.76 + Math.min(evidenceMaterialCount, 30) * 0.8 + Math.min(pendingEvidenceSuggestionCount, 8) * 1.5));
  const network = analyzeKnowledgeNetwork(allNodes);
  const researchIntelligence = analyzeResearchWorkspace({
    papers: paperAnalysis,
    claims,
    nodes: allNodes,
  });
  const rawPaperHealthAverage = average(paperHealth.map((item) => item.score));
  const excellentPaperCount = paperHealth.filter((item) => item.score >= QUALITY_EXCELLENT_SCORE).length;
  const reviewedPaperCount = paperHealth.filter((item) => item.checks.some((check) => check.id === "reviewed" && check.ok)).length;
  const evidenceReadyPaperCount = paperHealth.filter((item) => item.canEnterEvidence).length;
  const libraryQualityScore = paperHealth.length
    ? Math.round(
        rawPaperHealthAverage * 0.45 +
          (excellentPaperCount / paperHealth.length) * 20 +
          (reviewedPaperCount / paperHealth.length) * 25 +
          (evidenceReadyPaperCount / paperHealth.length) * 10,
      )
    : 0;
  const commandCenter = {
    paperHealth: {
      average: libraryQualityScore,
      rawAverage: rawPaperHealthAverage,
      targetScore: QUALITY_EXCELLENT_SCORE,
      usableScore: QUALITY_USABLE_SCORE,
      ready: excellentPaperCount,
      usable: paperHealth.filter((item) => item.score >= QUALITY_USABLE_SCORE).length,
      needsPolish: paperHealth.filter((item) => item.score >= QUALITY_USABLE_SCORE && item.score < QUALITY_EXCELLENT_SCORE).length,
      needsRepair: paperHealth.filter((item) => item.score < QUALITY_EXCELLENT_SCORE).length,
      canEnterMatrix: paperHealth.filter((item) => item.canEnterMatrix).length,
    },
    evidence: {
      average: evidenceWorkflowScore,
      reliable: reliableClaimCount,
      candidate: candidateClaimCount,
      needsEvidence: claimTrust.filter((item) => item.status === "needs_evidence").length,
      materialCount: evidenceMaterialCount,
      backedPaperCount: evidenceBackedPaperCount,
      pendingSuggestionCount: pendingEvidenceSuggestionCount,
      formalAverage: formalEvidenceScore,
    },
    network,
    nextBestAction: buildNextBestAction({
      repairCount: paperHealth.filter((item) => item.score < QUALITY_EXCELLENT_SCORE).length,
      humanReviewBacklog: paperHealth.filter((item) => item.checks.some((check) => check.id === "reviewed" && !check.ok)).length,
      needsEvidence: claimTrust.filter((item) => item.status === "needs_evidence").length,
      reliableClaims: claimTrust.filter((item) => item.status === "reliable").length,
      networkScore: network.score,
      paperCount: allPapers.length,
    }),
  };

  return NextResponse.json({
    stats: { total, toRead, read, core },
    commandCenter,
    recentPapers: recentPapers.map(serializePaper),
    recentNotes,
    recentExcerpts,
    recentNodes,
    suggestions,
    researchIntelligence,
    tasks: taskResult.tasks,
    taskStats: taskResult.taskStats,
  });
}

function toDashboardPaperAnalysis(paper: DashboardPaperShape): PaperLike {
  const counts = paper._count;
  const keyInfoSuggestionFields = extractKeyInfoSuggestionFields(paper.keyInfoExtractions ?? []);
  return {
    ...paper,
    extractedText: counts.pageTexts > 0 || paper.ocrStatus !== "needs_ocr" ? "可读文本".repeat(200) : "",
    pdfText: null,
    authorNames: paper.authors.map((item) => item.author.name),
    evidenceLinks: countArray(counts.evidenceLinks),
    evidences: countArray(counts.evidences),
    excerpts: countArray(Math.max(counts.excerpts, paper.excerpts.length)),
    knowledgeNodes: countArray(Math.max(counts.knowledgeNodes, paper.knowledgeNodes.length)),
    hasKeyInfoSuggestion: keyInfoSuggestionFields.length >= 2,
    keyInfoSuggestionFields,
  };
}

function countArray(count: number) {
  return Array.from({ length: Math.min(count, 30) });
}

function dedupeSuggestions<T extends { type: string; paperId?: string | null; reason?: string | null; content: string }>(suggestions: T[]) {
  const seen = new Set<string>();
  return suggestions.filter((suggestion) => {
    const key = [suggestion.type, suggestion.paperId || "", suggestion.reason || suggestion.content.slice(0, 80)].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function average(values: number[]) {
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function extractKeyInfoSuggestionFields(extractions: Array<{ resultJson: string; status: string }>) {
  const fields = new Set<string>();
  for (const extraction of extractions) {
    const payload = parseJsonRecord(extraction.resultJson);
    const sourceRecord = parseRecord(payload.sources);
    for (const field of ["researchTopic", "researchMethods", "researchMethod", "mainFindings", "mainArguments", "theoreticalBases", "dataSources", "researchGaps", "futureDirections"]) {
      const source = parseRecord(sourceRecord[field]);
      const value = cleanSuggestionText(payload[field] ?? source.suggestion ?? source.value);
      if (value) fields.add(field);
    }
  }
  return Array.from(fields);
}

function parseJsonRecord(value: string) {
  try {
    return parseRecord(JSON.parse(value));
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

function buildNextBestAction(input: { repairCount: number; humanReviewBacklog: number; needsEvidence: number; reliableClaims: number; networkScore: number; paperCount: number }) {
  if (!input.paperCount) return "先上传 3-5 篇核心文献，系统会自动做体检、摘要、证据和知识网络候选。";
  if (input.humanReviewBacklog > 0 && input.humanReviewBacklog >= input.repairCount * 0.75) {
    return `已有 ${input.humanReviewBacklog} 篇完成自动解析但未人工确认。建议先挑核心文献进入阅读页，核对关键结论并标记已读。`;
  }
  if (input.repairCount > 0) return `先处理 ${input.repairCount} 篇未达精品的文献：可自动补的补元数据、摘要/OCR和关键字段；需要判断的进入阅读页核对。`;
  if (input.needsEvidence > 0) return `有 ${input.needsEvidence} 条观点缺原文证据，建议先去阅读页保存关键句。`;
  if (input.networkScore < 70) return "知识网络还偏散，建议确认高频主题、理论和方法节点，并补节点之间的关系。";
  if (input.reliableClaims > 0) return `已有 ${input.reliableClaims} 条可靠观点，可以进入综述工作台组装草稿。`;
  return "可以继续上传文献或生成文献矩阵，当前库已经具备基础综述条件。";
}
