export type Tone = "green" | "amber" | "red" | "neutral";

export const QUALITY_USABLE_SCORE = 82;
export const QUALITY_EXCELLENT_SCORE = 95;

import { isSuspiciousJournalForPaper } from "@/lib/metadata-quality";
import { inferPublicationKind } from "@/lib/text-quality";
import { stripAcademicTitleSubtitle } from "@/lib/paper-title-match.mjs";
import { hasCrossLanguageTitleSupport } from "@/lib/cross-language-title-match.mjs";
import {
  researchClusterReviewCap,
  researchEvidenceReviewCap,
  researchWorkspaceReviewCap,
  scoreResearchCluster,
} from "@/lib/research-cluster-quality.mjs";

export type QualityLevel = "excellent" | "usable" | "needs_polish" | "blocked";

export type PaperLike = {
  id?: string | null;
  title?: string | null;
  fileName?: string | null;
  storageKey?: string | null;
  abstract?: string | null;
  journal?: string | null;
  publisher?: string | null;
  year?: number | string | null;
  doi?: string | null;
  keywords?: string | null;
  status?: string | null;
  readingStatus?: string | null;
  ocrStatus?: string | null;
  pdfText?: string | null;
  extractedText?: string | null;
  researchTopic?: string | null;
  researchObject?: string | null;
  researchRegion?: string | null;
  dataSources?: string | null;
  researchMethod?: string | null;
  theoreticalBases?: string | null;
  coreVariables?: string | null;
  researchHypotheses?: string | null;
  mainArguments?: string | null;
  secondaryArguments?: string | null;
  mainFindings?: string | null;
  academicContribution?: string | null;
  researchGaps?: string | null;
  futureDirections?: string | null;
  innovations?: string | null;
  limitations?: string | null;
  quotableStatements?: string | null;
  relevanceToUser?: string | null;
  authors?: unknown[] | null;
  authorNames?: string[] | null;
  excerpts?: unknown[] | null;
  evidenceLinks?: unknown[] | null;
  evidences?: unknown[] | null;
  knowledgeNodes?: unknown[] | null;
  keyInfoReviewStatus?: string | null;
  keyInfoAssistedReviewCompleted?: boolean | null;
  hasKeyInfoSuggestion?: boolean | null;
  keyInfoSuggestionFields?: string[] | null;
  _count?: {
    pageTexts?: number | null;
    excerpts?: number | null;
    evidenceLinks?: number | null;
    evidences?: number | null;
    knowledgeNodes?: number | null;
  } | null;
};

export type PaperHealthCheck = {
  id: string;
  label: string;
  ok: boolean;
  tone: Tone;
  detail: string;
  action: string;
};

export type PaperHealthReport = {
  score: number;
  tone: Tone;
  label: string;
  summary: string;
  targetScore: number;
  usableScore: number;
  qualityLevel: QualityLevel;
  isUsable: boolean;
  isExcellent: boolean;
  checks: PaperHealthCheck[];
  polishChecks: PaperHealthCheck[];
  nextAction: string;
  canEnterMatrix: boolean;
  canEnterEvidence: boolean;
  canEnterKnowledgeNetwork: boolean;
};

export type ClaimLike = {
  title?: string | null;
  topic?: string | null;
  statement?: string | null;
  applicableSection?: string | null;
  evidenceLinks?: Array<{
    originalText?: string | null;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    paper?: PaperLike | null;
  }> | null;
};

export type ClaimTrustReport = {
  score: number;
  tone: Tone;
  label: string;
  status: "reliable" | "candidate" | "needs_evidence" | "disputed";
  supportCount: number;
  paperCount: number;
  methodCount: number;
  hasTraceableQuote: boolean;
  writingAdvice: string;
  reviewWarning: string;
};

export type KnowledgeNodeLike = {
  id?: string;
  title?: string | null;
  type?: string | null;
  status?: string | null;
  evidenceCount?: number | null;
  paperCount?: number | null;
  confirmedByUser?: boolean | null;
  outgoingEdges?: unknown[] | null;
  incomingEdges?: unknown[] | null;
  papers?: unknown[] | null;
  excerpts?: unknown[] | null;
};

export type KnowledgeNetworkReport = {
  score: number;
  tone: Tone;
  label: string;
  confirmedCount: number;
  highFrequencyCount: number;
  completedCount: number;
  weakCount: number;
  edgeCount: number;
  completionRatio: number;
  nextAction: string;
};

export type MatrixReadinessReport = {
  score: number;
  tone: Tone;
  reliableCount: number;
  candidateCount: number;
  missingEvidenceCount: number;
  lowTextCount: number;
  nextAction: string;
};

export type ResearchCoverageReport = {
  topicCount: number;
  theoryCount: number;
  methodCount: number;
  variableCount: number;
  evidenceBackedPaperCount: number;
  paperCount: number;
  score: number;
  tone: Tone;
  summary: string;
};

export type ResearchCluster = {
  id: string;
  label: string;
  type: "topic" | "theory" | "method" | "variable" | "gap";
  paperCount: number;
  evidenceCount: number;
  confirmedPaperCount: number;
  papers: Array<{ id?: string | null; title: string; year?: string | number | null; journal?: string | null }>;
  theories: string[];
  methods: string[];
  gaps: string[];
  strength: number;
  nextAction: string;
};

export type ResearchOpportunity = {
  id: string;
  title: string;
  topic: string;
  score: number;
  tone: Tone;
  gap: string;
  whyItMatters: string;
  suggestedQuestion: string;
  suggestedDesign: string;
  evidenceNeed: string;
  relatedPapers: Array<{ id?: string | null; title: string; year?: string | number | null }>;
  nextSteps: string[];
};

export type ResearchMentorChecklistItem = {
  title: string;
  score: number;
  tone: Tone;
  status: string;
  advice: string;
  nextAction: string;
};

export type ResearchWritingRoute = {
  title: string;
  type: "review" | "empirical" | "theory" | "data";
  score: number;
  tone: Tone;
  why: string;
  question: string;
  evidenceTask: string;
  nextAction: string;
};

export type ResearchWorkspaceReport = {
  score: number;
  tone: Tone;
  label: string;
  summary: string;
  coverage: ResearchCoverageReport;
  clusters: ResearchCluster[];
  opportunities: ResearchOpportunity[];
  writingPlan: Array<{ stage: string; goal: string; action: string; href: string; ready: boolean }>;
  mentorChecklist: ResearchMentorChecklistItem[];
  writingRoutes: ResearchWritingRoute[];
  nextAction: string;
};

export function analyzePaperHealth(paper: PaperLike): PaperHealthReport {
  const text = paper.extractedText || paper.pdfText || "";
  const authorCount = paper.authorNames?.length ?? (Array.isArray(paper.authors) ? paper.authors.length : 0);
  const evidenceCount = Math.max(
    (paper.evidenceLinks?.length ?? 0) + (paper.evidences?.length ?? 0),
    (paper._count?.evidenceLinks ?? 0) + (paper._count?.evidences ?? 0),
  );
  const excerptCount = Math.max(paper.excerpts?.length ?? 0, paper._count?.excerpts ?? 0);
  const knowledgeNodeCount = Math.max(paper.knowledgeNodes?.length ?? 0, paper._count?.knowledgeNodes ?? 0);
  const hasReadableText = paper.ocrStatus !== "needs_ocr" && (hasLongText(text, 600) || (paper._count?.pageTexts ?? 0) > 0);
  const sourceMismatch = hasTitleTextMismatch(paper);
  const hasPendingKeyInfo =
    Boolean(paper.hasKeyInfoSuggestion) ||
    (paper.keyInfoSuggestionFields ?? []).filter((field) => ["researchTopic", "researchMethods", "researchMethod", "mainFindings"].includes(field)).length >= 2;
  const hasConfirmedKeyInfo =
    !hasPendingKeyInfo && hasText(paper.researchTopic) && hasText(paper.researchMethod) && hasText(paper.mainFindings);
  const deepReadCount = [paper.academicContribution, paper.researchGaps, paper.futureDirections, paper.innovations, paper.limitations]
    .filter((value) => hasText(value)).length;
  const hasDeepReadJudgment = deepReadCount >= 2;
  const assistedReviewCompleted = Boolean(paper.keyInfoAssistedReviewCompleted);
  const humanReviewed = hasHumanReviewedPaper(paper);
  const publicationKind = inferPublicationKind({
    fileName: paper.fileName,
    title: paper.title,
    source: paper.publisher,
    text: text.slice(0, 4_000),
  });
  const journalRequired = publicationKind === "journal-article";
  const journalOk = !journalRequired || hasUsefulJournal(paper.journal, paper.title, paper.fileName);
  const checks: PaperHealthCheck[] = [
    check("title", "题名", hasUsefulTitle(paper.title, paper.fileName), "题名可靠，适合进入检索和引用。", "题名像文件名或占位符，需要确认。", "确认题名"),
    check("authors", "作者", authorCount > 0, "已有作者信息。", "作者缺失，会影响引用格式和证据来源。", "补作者"),
    check(
      "journal",
      journalRequired ? "期刊" : "文献来源",
      journalOk,
      journalRequired ? "已有可靠期刊信息。" : publicationKind === "dissertation" ? "已识别为学位论文，不要求填写期刊。" : "该文献类型不强制要求期刊。",
      "期刊缺失、错配或像表格/参考文献碎片，导出参考文献会不完整。",
      "补期刊",
    ),
    check("year", "年份", hasUsefulYear(paper.year), "已有可靠年份信息。", "年份缺失或不可信，会影响排序、引用和综述脉络。", "补年份"),
    check("abstract", "摘要", hasLongText(paper.abstract, 80), "摘要可用于快读和关键字段提取。", "摘要缺失或太短，AI 总结容易失真。", "补摘要"),
    check("sourceMatch", "题文匹配", !sourceMismatch, "题名、摘要和正文主题基本一致。", "题名与正文主题疑似错配，可能是 PDF 文件、题录或解析结果串文。", "核对题文"),
    check("text", "全文文本", hasReadableText, "全文文本可读，适合阅读和搜索。", "全文文本质量不足，建议 OCR 或人工补录摘要。", "处理 OCR"),
    check(
      "keyInfo",
      "关键内容",
      hasConfirmedKeyInfo,
      "主题、方法和结论已形成正式结构化字段。",
      hasPendingKeyInfo
        ? "正式字段旁还有新的 AI 精读建议或冲突待确认；处理后才进入正式矩阵。"
        : assistedReviewCompleted
          ? "已完成辅助审核；缺失字段没有通过原文定位和语义支撑门，因此没有被强行填入。"
          : "关键字段不完整，矩阵和知识网络会变弱。",
      hasPendingKeyInfo ? "确认精读建议" : assistedReviewCompleted ? "补原文证据或换用更合适文献" : "提取/确认字段",
    ),
    check(
      "deepRead",
      "深度精读",
      hasDeepReadJudgment,
      "贡献、空白、局限或未来方向中至少两项已有可靠判断。",
      assistedReviewCompleted
        ? "已审核贡献、空白、局限和未来方向；当前原文不足以稳定形成其中至少两项判断，不能把缺口写成确定结论。"
        : "基础结论已经可用，但贡献、研究空白、局限或未来方向仍缺少足够依据，不能称为完整精读。",
      assistedReviewCompleted ? "补充更强文献或可定位原文" : "补深度判断",
    ),
    check("evidence", "原文证据", evidenceCount > 0 || excerptCount > 0, "已有摘录或证据，可以追溯原文。", "还缺原文证据，结论只能作为候选。", "保存摘录/证据"),
    check("knowledge", "知识网络", knowledgeNodeCount > 0, "已关联知识节点。", "还没有进入知识网络。", "关联知识节点"),
    check("reviewed", "审核状态", humanReviewed, "本篇已完成用户确认或辅助审核；质量缺口会继续单独显示。", "本篇尚未完成用户确认或辅助审核。", "完成审核"),
  ];

  const rawScore = scorePaperHealthChecks(checks);
  const next = checks.find((item) => !item.ok);
  const polishChecks = checks.filter((item) => !item.ok);
  const onlyCitationGaps = polishChecks.length > 0 && polishChecks.every((item) => item.id === "journal" || item.id === "year");
  const score = onlyCitationGaps && rawScore >= 90 ? QUALITY_EXCELLENT_SCORE : rawScore;
  const tone = score >= QUALITY_EXCELLENT_SCORE ? "green" : score >= 55 ? "amber" : "red";
  const qualityLevel = paperQualityLevel(score);
  return {
    score,
    tone,
    label:
      qualityLevel === "excellent" && onlyCitationGaps
        ? "精品档，引用前补元数据"
        : qualityLevel === "excellent"
          ? "精品档，可进入综述素材库"
        : qualityLevel === "usable"
          ? "可用，但还未达精品档"
          : qualityLevel === "needs_polish"
            ? "可读但需要补强"
            : "需要先体检修复",
    summary:
      qualityLevel === "excellent" && onlyCitationGaps
        ? "这篇文献的阅读、精读、证据和知识网络已达精品档；只剩期刊或年份这类引用元数据缺口，正式导出参考文献前补齐即可。"
        : qualityLevel === "excellent"
          ? "这篇文献已同时具备可靠元数据、可读正文、关键字段、原文证据和知识网络关系。"
        : qualityLevel === "usable"
          ? `这篇文献已经可用，但距离 95 分精品档还差 ${polishChecks.length} 项，会影响引用、证据或知识网络质量。`
          : qualityLevel === "needs_polish"
            ? "这篇文献可以先阅读，但还不适合放心进入矩阵和综述素材库。"
            : "这篇文献还不能放心进入矩阵，请先处理红色或黄色项目。",
    targetScore: QUALITY_EXCELLENT_SCORE,
    usableScore: QUALITY_USABLE_SCORE,
    qualityLevel,
    isUsable: score >= QUALITY_USABLE_SCORE,
    isExcellent: score >= QUALITY_EXCELLENT_SCORE,
    checks,
    polishChecks,
    nextAction: buildPaperNextAction(next, onlyCitationGaps),
    canEnterMatrix: !sourceMismatch && score >= 65 && hasConfirmedKeyInfo,
    canEnterEvidence: evidenceCount > 0 || excerptCount > 0,
    canEnterKnowledgeNetwork: !sourceMismatch && (knowledgeNodeCount > 0 || hasText(paper.researchTopic) || hasPendingKeyInfo),
  };
}

export function analyzeClaimTrust(claim: ClaimLike): ClaimTrustReport {
  const links = claim.evidenceLinks ?? [];
  const supportCount = links.length;
  const paperIds = new Set(links.map((link) => link.paper?.title || link.paper?.doi).filter(Boolean));
  const paperCount = paperIds.size || supportCount;
  const methodCount = new Set(
    links.flatMap((link) => splitResearchTerms(link.paper?.researchMethod)),
  ).size;
  const hasTraceableQuote = links.some((link) => hasLongText(link.originalText, 18));
  const hasExplanation = links.some((link) => hasLongText(link.chineseExplanation, 12));
  let score = 12;
  score += Math.min(supportCount, 5) * 12;
  score += Math.min(paperCount, 4) * 8;
  score += Math.min(methodCount, 3) * 5;
  if (hasTraceableQuote) score += 14;
  if (hasExplanation) score += 8;
  if (claim.applicableSection) score += 4;
  score = clamp(score, 0, 100);

  const status: ClaimTrustReport["status"] = supportCount >= 3 && paperCount >= 3 ? "reliable" : supportCount > 0 ? "candidate" : "needs_evidence";
  const tone: Tone = status === "reliable" ? "green" : status === "candidate" ? "amber" : "red";
  return {
    score,
    tone,
    label: status === "reliable" ? "可靠观点" : status === "candidate" ? "候选观点" : "证据不足",
    status,
    supportCount,
    paperCount,
    methodCount,
    hasTraceableQuote,
    writingAdvice:
      status === "reliable"
        ? "可以作为综述段落主干，但仍需核对原文语境和页码。"
        : status === "candidate"
          ? "可以先写成候选综述素材，建议继续补到 3 篇以上文献交叉支撑。"
          : "不建议写入正文，请先从阅读页保存至少一条原文证据。",
    reviewWarning: hasTraceableQuote ? "有可追溯原文句，适合复核。" : "缺少可追溯原文句，不能当作确定结论。",
  };
}

export function analyzeKnowledgeNetwork(nodes: KnowledgeNodeLike[]): KnowledgeNetworkReport {
  const confirmed = nodes.filter((node) => node.confirmedByUser);
  const highFrequency = confirmed.filter((node) => (node.paperCount ?? 0) >= 3 || (node.evidenceCount ?? 0) >= 3);
  const completed = confirmed.filter((node) => (node.paperCount ?? 0) > 0 && (node.evidenceCount ?? 0) > 0 && node.status === "completed");
  const weak = confirmed.filter((node) => !(node.paperCount ?? 0) && !(node.evidenceCount ?? 0));
  const edgeCount = nodes.reduce((sum, node) => sum + (node.outgoingEdges?.length ?? 0) + (node.incomingEdges?.length ?? 0), 0);
  const completionRatio = confirmed.length ? completed.length / confirmed.length : 0;
  const rawScore = clamp(Math.round(confirmed.length * 4 + highFrequency.length * 5 + completed.length * 18 + Math.min(edgeCount, confirmed.length * 3) * 1.5 - weak.length * 8), 0, 100);
  const score =
    confirmed.length === 0
      ? 0
      : completed.length === 0
        ? Math.min(rawScore, highFrequency.length ? 86 : 74)
        : completionRatio < 0.15
          ? Math.min(rawScore, 90)
          : completionRatio < 0.35
            ? Math.min(rawScore, 94)
            : rawScore;
  const label =
    score >= QUALITY_EXCELLENT_SCORE
      ? "知识网络精品档"
      : completed.length === 0 && highFrequency.length > 0
        ? "骨架较强，待整理完成"
        : score >= 80
          ? "知识网络已成型"
          : score >= 45
            ? "网络雏形可用"
            : "仍是零散节点";
  return {
    score,
    tone: score >= QUALITY_EXCELLENT_SCORE ? "green" : score >= 45 ? "amber" : "red",
    label,
    confirmedCount: confirmed.length,
    highFrequencyCount: highFrequency.length,
    completedCount: completed.length,
    weakCount: weak.length,
    edgeCount,
    completionRatio,
    nextAction:
      completed.length === 0 && highFrequency.length > 0
        ? "先选 3-5 个高频节点，补齐支撑文献、原文摘录、我的理解和适用写作位置，完成后才算真正可写。"
        : weak.length > 0
        ? "优先给无证据节点补支撑文献和摘录。"
        : highFrequency.length > 0
          ? "把高频节点整理成理论、方法或主题综述段落。"
          : "继续确认 AI 候选节点，并用边关系连接主题、理论、方法和变量。",
  };
}

export function analyzeMatrixReadiness(rows: Array<Record<string, string | number | null | undefined>>): MatrixReadinessReport {
  const reliableCount = rows.filter(isTraceableMatrixRow).length;
  const candidateCount = rows.filter((row) => !isPending(row["AI建议结论"])).length;
  const missingEvidenceCount = rows.filter((row) => String(row["证据状态"] ?? "").includes("暂无")).length;
  const lowTextCount = rows.filter((row) => String(row["文本质量"] ?? "").includes("不足") || String(row["可靠程度"] ?? "").startsWith("低")).length;
  const total = Math.max(rows.length, 1);
  const reliableRatio = reliableCount / total;
  const reliableDepthScore = Math.min(reliableCount, 12) / 12 * 48;
  const reliableBreadthScore = Math.min(reliableCount / total, 0.4) / 0.4 * 16;
  const evidenceScore = (1 - missingEvidenceCount / total) * 22;
  const textScore = (1 - lowTextCount / total) * 10;
  const candidateReserveScore = Math.min(candidateCount, 10) / 10 * 4;
  const rawScore = reliableDepthScore + reliableBreadthScore + evidenceScore + textScore + candidateReserveScore;
  const ratioCap = reliableRatio >= 0.6 ? 100 : reliableRatio >= 0.45 ? 88 : reliableRatio >= 0.3 ? 78 : reliableRatio >= 0.18 ? 68 : 55;
  const score = clamp(Math.round(Math.min(rawScore, ratioCap)), 0, 100);
  const hasEnoughCoreMaterial = reliableCount >= 8 && reliableRatio >= 0.3;
  const hasUsableDraftMaterial = reliableCount >= 3;
  const majorEvidenceProblem = missingEvidenceCount > Math.max(4, Math.ceil(total * 0.12));
  const hasManyCandidates = candidateCount > reliableCount;
  return {
    score,
    tone: score >= QUALITY_EXCELLENT_SCORE && reliableRatio >= 0.45 && !majorEvidenceProblem ? "green" : score >= 55 || hasUsableDraftMaterial ? "amber" : "red",
    reliableCount,
    candidateCount,
    missingEvidenceCount,
    lowTextCount,
    nextAction:
      majorEvidenceProblem
        ? "先给黄色矩阵行补原文证据，再复制综述草稿。"
        : hasEnoughCoreMaterial
          ? `先用 ${reliableCount} 条可靠结论搭综述骨架；另有 ${candidateCount} 条候选只作为补证据任务，不要直接写入正文。`
        : hasManyCandidates
          ? `可靠结论占比仍偏低（${reliableCount}/${rows.length}）。先逐条核查黄色候选，确认后再生成正式综述。`
        : candidateCount > 0
          ? "逐条核查 AI 建议结论，确认后再写入正式综述。"
          : "矩阵可以进入综述草稿组装区。",
  };
}

function isTraceableMatrixRow(row: Record<string, string | number | null | undefined>) {
  const finding = String(row["主要结论"] ?? "");
  const reliability = String(row["可靠程度"] ?? "");
  const evidence = String(row["证据状态"] ?? "");
  const source = String(row["结论来源"] ?? "");
  const evidenceCount = Number((evidence.match(/\d+/) || [0])[0]);
  const hasTraceableEvidence = evidenceCount > 0 || (evidence.includes("摘录") && !/(暂无|待补|缺少)/.test(evidence));
  const hasResultSource = /结果|结论|已保存关键字段|来源句/.test(source);
  return (
    !isPending(finding) &&
    reliability.startsWith("较高") &&
    hasTraceableEvidence &&
    hasResultSource &&
    !/未定位可靠结论|AI 核验任务|不是正式结论/.test(finding)
  );
}

export function analyzeResearchWorkspace(input: { papers: PaperLike[]; claims?: ClaimLike[]; nodes?: KnowledgeNodeLike[] }): ResearchWorkspaceReport {
  const papers = input.papers ?? [];
  const claims = input.claims ?? [];
  const nodes = input.nodes ?? [];
  const paperHealth = papers.map(analyzePaperHealth);
  const activePapers = papers.filter((paper, index) => paperHealth[index]?.score >= 60 || hasText(paper.researchTopic || paper.abstract || paper.extractedText || paper.pdfText));
  const researchPapers = activePapers.length ? activePapers : papers;
  const activeHealth = papers
    .map((paper, index) => ({ paper, health: paperHealth[index] }))
    .filter((item) => researchPapers.includes(item.paper))
    .map((item) => item.health);
  const repairBacklogCount = Math.max(papers.length - researchPapers.length, 0);
  const claimTrust = claims.map(analyzeClaimTrust);
  const network = analyzeKnowledgeNetwork(nodes);
  const coverage = buildCoverageReport(researchPapers, activeHealth);
  const clusters = buildResearchClusters(researchPapers, nodes).slice(0, 10);
  const reviewedCount = paperHealth.filter((paper) => paper.checks.find((item) => item.id === "reviewed")?.ok).length;
  const excellentCount = paperHealth.filter((paper) => paper.isExcellent).length;
  const autoReadyCount = paperHealth.filter((paper) => paper.score >= QUALITY_USABLE_SCORE).length;
  const reviewedRatio = papers.length ? reviewedCount / papers.length : 0;
  const excellentRatio = papers.length ? excellentCount / papers.length : 0;
  const autoReadyRatio = papers.length ? autoReadyCount / papers.length : 0;
  const opportunityCap = Math.min(
    papers.length === 0 ? 48 : autoReadyRatio >= 0.85 ? 94 : 86,
    reviewedCount < 3 ? 72 : reviewedRatio < 0.1 ? 78 : reviewedRatio < 0.35 ? 88 : reviewedRatio < 0.7 ? 94 : 96,
  );
  const opportunities = buildResearchOpportunities(researchPapers, clusters, claimTrust)
    .map((item) => {
      const score = clamp(Math.min(item.score, opportunityCap), 0, 100);
      const cappedByReview = score < item.score;
      const tone: Tone = cappedByReview && opportunityCap < 90 ? "amber" : score >= 78 ? "green" : score >= 55 ? "amber" : "red";
      return {
        ...item,
        score,
        tone,
        evidenceNeed:
          cappedByReview
            ? `${item.evidenceNeed} 当前已有自动整理底盘，但核心文献仍需人工核对语境、页码和方法边界后，才能作为成熟选题推进。`
            : item.evidenceNeed,
      };
    })
    .slice(0, 8);

  const evidenceCoverageScore = coverage.paperCount ? Math.round((coverage.evidenceBackedPaperCount / coverage.paperCount) * 100) : 0;
  const evidenceScore = Math.max(claimTrust.length ? averageNumbers(claimTrust.map((claim) => claim.score)) : 0, evidenceCoverageScore);
  const paperScore = activeHealth.length ? averageNumbers(activeHealth.map((paper) => paper.score)) : 0;
  const opportunityScore = opportunities.length ? averageNumbers(opportunities.map((item) => item.score)) : 0;
  const weightedScore = (paperScore * 0.18 + coverage.score * 0.22 + evidenceScore * 0.18 + network.score * 0.18 + opportunityScore * 0.14) / 0.9;
  const rawScore = clamp(Math.round(weightedScore - Math.min(repairBacklogCount * 3, 9)), 0, 100);
  const reviewCap = researchWorkspaceReviewCap({ paperCount: papers.length, reviewedCount });
  const excellentCap = papers.length === 0 ? 48 : excellentRatio < 0.1 ? 84 : excellentRatio < 0.3 ? 90 : excellentRatio < 0.6 ? 94 : 100;
  const score = clamp(Math.min(rawScore, reviewCap, excellentCap), 0, 100);
  const tone: Tone = score >= QUALITY_EXCELLENT_SCORE ? "green" : score >= 62 ? "amber" : "red";
  const label = score >= QUALITY_EXCELLENT_SCORE ? "可支撑精品综述与选题判断" : score >= 90 ? "接近精品，但仍需人工精读确认" : score >= 75 ? "可支撑系统综述框架" : score >= 55 ? "可用但需要补证据/补确认" : "仍需先整理文献";
  const nextAction = buildWorkspaceNextAction({ papers, paperHealth, claimTrust, network, opportunities });
  const mentorChecklist = buildMentorChecklist({ coverage, claimTrust, network, opportunities, activeHealth, reviewedCount, excellentCount, autoReadyCount });
  const writingRoutes = buildWritingRoutes({ clusters, opportunities, coverage, network });

  return {
    score,
    tone,
    label,
    summary: buildWorkspaceSummary({ papers, coverage, clusters, opportunities, score, reviewedCount, excellentCount }),
    coverage,
    clusters,
    opportunities,
    writingPlan: buildWritingPlan({ papers, coverage, claimTrust, network, opportunities }),
    mentorChecklist,
    writingRoutes,
    nextAction,
  };
}

function check(id: string, label: string, ok: boolean, okDetail: string, badDetail: string, action: string): PaperHealthCheck {
  return { id, label, ok, tone: ok ? "green" : id === "title" || id === "text" ? "red" : "amber", detail: ok ? okDetail : badDetail, action };
}

function buildPaperNextAction(next?: PaperHealthCheck, onlyCitationGaps = false) {
  if (!next) return "已达到 95 分精品目标。下一步可以进入阅读页保存关键证据，或进入知识网络查看它支撑了哪些主题、理论和方法。";
  const routes: Record<string, string> = {
    title: "先到详情页确认题名。题名稳定后，系统才能正确生成引用、知识节点和矩阵标题。",
    authors: "先到详情页补作者。作者补齐后，证据链和参考文献来源才完整。",
    journal: "先补期刊。期刊是引用导出和文献等级判断的基础，正式写作前必须补齐。",
    year: "先补年份。年份会影响综述时间线、引用排序和研究脉络判断。",
    abstract: "先补摘要或重新提取摘要。摘要稳定后，再让 AI 精读会更像导师总结，而不是抓正文碎片。",
    sourceMatch: "先核对题名和 PDF 正文是否属于同一篇文章。若题录错配，后续 AI 精读、知识节点和矩阵都会跟着错。",
    text: "先处理 OCR 或重提全文。正文可读之后，再去阅读页选句、保存证据和建立知识节点。",
    keyInfo: "先确认精读建议。把研究方向、理论、方法、结论和空白确认后，再进入矩阵和知识网络。",
    deepRead: "先从文献综述、讨论和结论中核对贡献、研究空白、局限或未来方向；至少确认两项，才进入精品档。",
    evidence: "先去阅读页保存至少一条原文证据。没有证据的结论只能作为候选，不建议进入正式综述。",
    knowledge: "先把这篇文献关联到知识网络节点。关联后才能看到它支撑哪些主题、理论、方法和研究空白。",
    reviewed: "先进入阅读页完成精读或在详情页标记已读。自动解析可用于初筛，但精品档必须经过人工确认。",
  };
  if (onlyCitationGaps) {
    return `阅读和知识整理已达标；正式引用前${next.action}。${routes[next.id] ?? next.detail}`;
  }
  return routes[next.id] ?? `${next.action}：${next.detail}`;
}

function scorePaperHealthChecks(checks: PaperHealthCheck[]) {
  const weights: Record<string, number> = {
    title: 14,
    authors: 10,
    journal: 4,
    year: 4,
    abstract: 12,
    sourceMatch: 12,
    text: 18,
    keyInfo: 18,
    deepRead: 10,
    evidence: 14,
    knowledge: 6,
    reviewed: 6,
  };
  const total = checks.reduce((sum, item) => sum + (weights[item.id] ?? 8), 0);
  const passed = checks.reduce((sum, item) => sum + (item.ok ? weights[item.id] ?? 8 : 0), 0);
  return clamp(Math.round((passed / Math.max(total, 1)) * 100), 0, 100);
}

function paperQualityLevel(score: number): QualityLevel {
  if (score >= QUALITY_EXCELLENT_SCORE) return "excellent";
  if (score >= QUALITY_USABLE_SCORE) return "usable";
  if (score >= 55) return "needs_polish";
  return "blocked";
}

function hasHumanReviewedPaper(paper: PaperLike) {
  const status = normalizeValue(paper.status);
  const readingStatus = normalizeValue(paper.readingStatus);
  return /^(read|done|finished|completed|reviewed|已读|已完成|精读完成)$/i.test(status) || /^(read|done|finished|completed|reviewed|已读|已完成|精读完成)$/i.test(readingStatus);
}

function buildCoverageReport(papers: PaperLike[], healthReports: PaperHealthReport[]): ResearchCoverageReport {
  const topics = new Set(papers.flatMap((paper) => splitResearchTerms(paper.researchTopic || paper.keywords)).filter((item) => !isPending(item)));
  const theories = new Set(papers.flatMap((paper) => splitResearchTerms(paper.theoreticalBases)).filter((item) => !isPending(item)));
  const methods = new Set(papers.flatMap((paper) => splitResearchTerms(paper.researchMethod)).filter((item) => !isPending(item)));
  const variables = new Set(papers.flatMap((paper) => splitResearchTerms(paper.coreVariables)).filter((item) => !isPending(item)));
  const evidenceBackedPaperCount = papers.filter((paper) => (paper.excerpts?.length ?? 0) + (paper.evidenceLinks?.length ?? 0) + (paper.evidences?.length ?? 0) > 0).length;
  const paperCount = papers.length;
  const score = clamp(
    Math.round(
      Math.min(paperCount, 12) * 4 +
        Math.min(topics.size, 8) * 5 +
        Math.min(theories.size, 6) * 5 +
        Math.min(methods.size, 6) * 5 +
        Math.min(variables.size, 6) * 3 +
        (evidenceBackedPaperCount / Math.max(paperCount, 1)) * 18 +
        (healthReports.filter((item) => item.score >= QUALITY_USABLE_SCORE).length / Math.max(paperCount, 1)) * 14,
    ),
    0,
    100,
  );
  return {
    topicCount: topics.size,
    theoryCount: theories.size,
    methodCount: methods.size,
    variableCount: variables.size,
    evidenceBackedPaperCount,
    paperCount,
    score,
    tone: score >= QUALITY_EXCELLENT_SCORE ? "green" : score >= 55 ? "amber" : "red",
    summary: paperCount
      ? `已覆盖 ${topics.size} 个主题、${theories.size} 条理论线索、${methods.size} 类方法和 ${variables.size} 组变量，其中 ${evidenceBackedPaperCount} 篇已有原文证据。`
      : "还没有文献，无法形成研究覆盖图。",
  };
}

function buildResearchClusters(papers: PaperLike[], nodes: KnowledgeNodeLike[]): ResearchCluster[] {
  const buckets = new Map<string, ResearchCluster>();

  for (const paper of papers) {
    const keyInfoConfirmed = paper.keyInfoReviewStatus === "confirmed";
    const paperBrief = { id: paper.id, title: paperTitle(paper), year: paper.year, journal: normalizeValue(paper.journal) || null };
    const topicTerms = splitResearchTerms(paper.researchTopic || paper.keywords).slice(0, 3);
    const theoryTerms = splitResearchTerms(paper.theoreticalBases).slice(0, 4);
    const methodTerms = splitResearchTerms(paper.researchMethod).slice(0, 4);
    const variableTerms = splitResearchTerms(paper.coreVariables).slice(0, 4);
    const gapTerms = splitResearchGapTerms([paper.researchGaps, paper.limitations, paper.futureDirections].filter(Boolean).join("；")).slice(0, 3);

    for (const topic of topicTerms.length ? topicTerms : [inferClusterTopic(paper)]) {
      addClusterEvidence(buckets, topic, "topic", paperBrief, 0, keyInfoConfirmed, theoryTerms, methodTerms, gapTerms);
    }
    for (const theory of theoryTerms) addClusterEvidence(buckets, theory, "theory", paperBrief, 0, keyInfoConfirmed, theoryTerms, methodTerms, gapTerms);
    for (const method of methodTerms) addClusterEvidence(buckets, method, "method", paperBrief, 0, keyInfoConfirmed, theoryTerms, methodTerms, gapTerms);
    for (const variable of variableTerms) addClusterEvidence(buckets, variable, "variable", paperBrief, 0, keyInfoConfirmed, theoryTerms, methodTerms, gapTerms);
    for (const gap of gapTerms) addClusterEvidence(buckets, shortLabel(gap), "gap", paperBrief, 0, keyInfoConfirmed, theoryTerms, methodTerms, [gap]);
  }

  for (const node of nodes) {
    const label = normalizeValue(node.title);
    if (!label || isPending(label)) continue;
    const type = normalizeClusterType(node.type);
    const cluster = ensureCluster(buckets, label, type);
    cluster.paperCount = Math.max(cluster.paperCount, Number(node.paperCount ?? 0));
    cluster.evidenceCount = Math.max(cluster.evidenceCount, Number(node.evidenceCount ?? 0));
  }

  return Array.from(buckets.values())
    .map((cluster) => {
      const uniquePapers = uniqueBy(cluster.papers, (paper) => paper.id || paper.title);
      const uniqueTheories = uniqueList(cluster.theories).slice(0, 6);
      const uniqueMethods = uniqueList(cluster.methods).slice(0, 6);
      const uniqueGaps = uniqueList(cluster.gaps).filter(isUsefulResearchGap).slice(0, 4);
      const traceablePaperCount = uniquePapers.length;
      const paperCount = Math.max(cluster.paperCount, traceablePaperCount);
      const evidenceCount = cluster.evidenceCount;
      const strength = scoreResearchCluster({
        paperCount,
        evidenceCount,
        confirmedPaperCount: cluster.confirmedPaperCount,
        theoryCount: uniqueTheories.length,
        methodCount: uniqueMethods.length,
        traceablePaperCount,
      });
      return {
        ...cluster,
        papers: uniquePapers.slice(0, 6),
        theories: uniqueTheories,
        methods: uniqueMethods,
        gaps: uniqueGaps,
        paperCount,
        evidenceCount,
        strength,
        nextAction: buildClusterNextAction(cluster, paperCount, evidenceCount, cluster.confirmedPaperCount),
      };
    })
    .filter((cluster) => cluster.label.length >= 2 && !isPending(cluster.label) && isUsefulClusterLabel(cluster.label, cluster.type))
    .sort((a, b) => b.strength - a.strength || b.paperCount - a.paperCount);
}

function buildResearchOpportunities(papers: PaperLike[], clusters: ResearchCluster[], claimTrust: ClaimTrustReport[]): ResearchOpportunity[] {
  const opportunities: ResearchOpportunity[] = [];
  const weakEvidenceRatio = papers.length
    ? papers.filter((paper) => (paper.excerpts?.length ?? 0) + (paper.evidenceLinks?.length ?? 0) + (paper.evidences?.length ?? 0) === 0).length / papers.length
    : 1;
  const reliableClaimCount = claimTrust.filter((claim) => claim.status === "reliable").length;
  const globalMethods = clusters.filter((cluster) => cluster.type === "method").slice(0, 4).map((cluster) => cluster.label);
  const globalTheories = clusters.filter((cluster) => cluster.type === "theory").slice(0, 4).map((cluster) => cluster.label);
  const globalTopics = clusters.filter((cluster) => cluster.type === "topic").slice(0, 4).map((cluster) => cluster.label);

  for (const cluster of clusters.filter((item) => ["topic", "gap", "theory", "method"].includes(item.type))) {
    if ((cluster.paperCount < 2 && cluster.strength < 55) || (!cluster.papers.length && cluster.evidenceCount < 3)) continue;
    const gap = cluster.gaps[0] || inferGapFromCluster(cluster, weakEvidenceRatio);
    const methods = cluster.methods.length ? cluster.methods.join("、") : globalMethods.join("、") || "待补充方法";
    const theories = cluster.theories.length ? cluster.theories.join("、") : globalTheories.join("、") || "待补充理论";
    const topic = cluster.type === "topic" || cluster.type === "gap" ? cluster.label : globalTopics[0] || "当前研究主题";
    const evidenceNeed = cluster.evidenceCount >= 3 ? "已有初步证据，可继续补充反向或异质性证据。" : "证据偏少，建议先从相关文献中保存 3 条以上原文摘录。";
    const rawScore = clamp(
      Math.round(cluster.strength * 0.52 + Math.min(cluster.paperCount, 5) * 6 + Math.min(cluster.evidenceCount, 6) * 4 + Math.min(cluster.gaps.length, 3) * 8 + (reliableClaimCount ? 8 : 0) - weakEvidenceRatio * 8),
      0,
      100,
    );
    const traceablePaperCap = cluster.papers.length >= 3 ? 96 : cluster.papers.length >= 2 ? 88 : cluster.papers.length === 1 ? 78 : 62;
    const evidenceCap = cluster.evidenceCount >= 6 ? 100 : cluster.evidenceCount >= 3 ? 88 : cluster.evidenceCount >= 1 ? 76 : 58;
    const reviewCap = researchClusterReviewCap(cluster.confirmedPaperCount);
    const score = clamp(Math.min(rawScore, traceablePaperCap, evidenceCap, reviewCap), 0, 96);
    opportunities.push({
      id: `${cluster.type}-${normalizeLoose(cluster.label) || opportunities.length}`,
      title: makeOpportunityTitle(cluster),
      topic,
      score,
      tone: score >= 78 ? "green" : score >= 55 ? "amber" : "red",
      gap,
      whyItMatters: `当前文献已围绕“${cluster.label}”形成 ${cluster.paperCount} 篇候选线索，其中可直接回溯到列表的代表文献为 ${cluster.papers.length} 篇、节点专属原文证据为 ${cluster.evidenceCount} 条、已人工确认精读为 ${cluster.confirmedPaperCount} 篇。它适合继续核验，但不能仅凭自动字段数量当成成熟选题。`,
      suggestedQuestion: makeSuggestedQuestion(cluster, topic, theories, methods),
      suggestedDesign: `先做文献综述矩阵，比较${methods}、研究区域、数据来源和核心变量，再筛选可获得数据的实证设计。`,
      evidenceNeed,
      relatedPapers: cluster.papers.map((paper) => ({ id: paper.id, title: paper.title, year: paper.year })),
      nextSteps: [
        "补齐该主题下至少 5 篇代表文献的题名、作者、期刊、年份和摘要。",
        "为每篇文献保存 1-2 条能支撑主要观点的原文摘录。",
        "在知识网络中连接主题、理论、方法、变量、结论和研究空白。",
        "进入文献矩阵比较同题文献的理论差异、方法差异和结论差异。",
      ],
    });
  }

  if (!opportunities.length && papers.length) {
    const title = inferClusterTopic(papers[0]);
    opportunities.push({
      id: "starter-opportunity",
      title: `${title}：先形成综述切口`,
      topic: title,
      score: 48,
      tone: "amber",
      gap: "当前文献数量或结构化字段不足，暂时只能形成候选切口。",
      whyItMatters: "先把基础元数据、摘要、方法和结论补齐，才能进一步判断真实研究空白。",
      suggestedQuestion: `围绕“${title}”，已有文献主要回答了什么问题，还有哪些理论、数据或方法没有覆盖？`,
      suggestedDesign: "先做小型综述矩阵，再决定是否扩展为正式论文选题。",
      evidenceNeed: "至少补齐 3 篇文献的摘录和证据链。",
      relatedPapers: papers.slice(0, 3).map((paper) => ({ id: paper.id, title: paperTitle(paper), year: paper.year })),
      nextSteps: ["确认文献元数据。", "保存关键摘录。", "点亮主题和理论节点。", "生成文献矩阵。"],
    });
  }

  return opportunities.sort((a, b) => b.score - a.score);
}

function makeOpportunityTitle(cluster: ResearchCluster) {
  if (cluster.type === "method") return `${cluster.label}：方法比较与稳健性切口`;
  if (cluster.type === "theory") return `${cluster.label}：理论机制深化切口`;
  if (cluster.type === "gap") return `${cluster.label}：研究空白切口`;
  return `${cluster.label}：可发展研究切口`;
}

function makeSuggestedQuestion(cluster: ResearchCluster, topic: string, theories: string, methods: string) {
  if (cluster.type === "method") return `在“${topic}”相关研究中，采用${cluster.label}与其他方法时，结论差异来自数据、变量还是识别策略？`;
  if (cluster.type === "theory") return `${cluster.label}如何解释“${topic}”中的核心机制，并与${methods}形成可检验的研究设计？`;
  if (cluster.type === "gap") return `围绕“${topic}”，现有文献暴露的“${cluster.label}”是否可以转化为新的理论、数据或方法切口？`;
  return `在${cluster.label}情境下，${theories}如何通过${methods}解释或检验关键结果差异？`;
}

function buildWritingPlan(input: { papers: PaperLike[]; coverage: ResearchCoverageReport; claimTrust: ClaimTrustReport[]; network: KnowledgeNetworkReport; opportunities: ResearchOpportunity[] }) {
  const reliableClaims = input.claimTrust.filter((claim) => claim.status === "reliable").length;
  return [
    {
      stage: "1. 高效阅读",
      goal: "每篇文献先变成可读摘要、关键字段和原文摘录。",
      action: input.coverage.paperCount ? "打开文献库，优先修复体检低分文献。" : "先上传 3-5 篇核心 PDF。",
      href: "/library",
      ready: input.coverage.paperCount > 0,
    },
    {
      stage: "2. 观点证据",
      goal: "把主要观点绑定到原文语句和来源文献。",
      action: reliableClaims ? "整理可靠观点并复制综述素材。" : "先从阅读页保存关键句，生成证据链。",
      href: "/evidence",
      ready: reliableClaims > 0,
    },
    {
      stage: "3. 知识网络",
      goal: "让主题、理论、方法、变量、结论和空白连成网络。",
      action: input.network.score >= 70 ? "补充薄弱节点的摘录和写作用途。" : "确认高频主题、理论和方法节点。",
      href: "/knowledge",
      ready: input.network.score >= 70,
    },
    {
      stage: "4. 综述与选题",
      goal: "比较多篇文献，判断可写结论、研究空白和下一步题目。",
      action: input.opportunities.length ? "查看研究空白雷达，选择一个切口继续补证。" : "生成文献矩阵，先形成对比表。",
      href: "/review",
      ready: input.coverage.score >= 70,
    },
  ];
}

function buildMentorChecklist(input: {
  coverage: ResearchCoverageReport;
  claimTrust: ClaimTrustReport[];
  network: KnowledgeNetworkReport;
  opportunities: ResearchOpportunity[];
  activeHealth: PaperHealthReport[];
  reviewedCount: number;
  excellentCount: number;
  autoReadyCount: number;
}): ResearchMentorChecklistItem[] {
  const paperQualityScore = input.activeHealth.length ? averageNumbers(input.activeHealth.map((paper) => paper.score)) : 0;
  const reliableClaims = input.claimTrust.filter((claim) => claim.status === "reliable").length;
  const evidenceScore = input.coverage.paperCount ? Math.round((input.coverage.evidenceBackedPaperCount / input.coverage.paperCount) * 100) : 0;
  const evidenceReadinessScore = Math.min(
    clamp(Math.round(evidenceScore * 0.65 + Math.min(reliableClaims, 10) * 3.5), 0, 100),
    researchEvidenceReviewCap(input.reviewedCount),
  );
  const networkReadinessScore = Math.min(input.network.score, researchEvidenceReviewCap(input.reviewedCount) + 8);
  const reviewScore = input.coverage.paperCount ? Math.round((input.reviewedCount / input.coverage.paperCount) * 100) : 0;
  const autoReadyScore = input.coverage.paperCount ? Math.round((input.autoReadyCount / input.coverage.paperCount) * 100) : 0;
  const opportunityScore = input.opportunities.length ? averageNumbers(input.opportunities.map((item) => item.score)) : 0;
  const items: ResearchMentorChecklistItem[] = [
    {
      title: "文献底盘",
      score: clamp(Math.round(paperQualityScore * 0.72 + autoReadyScore * 0.2 + reviewScore * 0.08), 0, 100),
      tone: paperQualityScore >= 82 && autoReadyScore >= 80 ? "green" : paperQualityScore >= 65 ? "amber" : "red",
      status: `${input.excellentCount} 篇通过自动基础质量检查，${input.autoReadyCount} 篇自动可用，${input.reviewedCount} 篇人工精读`,
      advice: "先保证核心文献题名、作者、期刊、年份、摘要和全文可读，否则后面的空白判断会漂。",
      nextAction: autoReadyScore >= 85 ? "底盘可用；下一步只需抽查 5-10 篇核心文献的原文语境、页码和方法边界。" : "先修复低分文献的 OCR、摘要和元数据。",
    },
    {
      title: "证据链",
      score: evidenceReadinessScore,
      tone: evidenceReadinessScore >= 78 ? "green" : evidenceReadinessScore >= 50 ? "amber" : "red",
      status: `${input.coverage.evidenceBackedPaperCount}/${input.coverage.paperCount || 0} 篇带证据，${reliableClaims} 条可靠观点`,
      advice: "能写进综述的判断，必须能回到原文句和来源文献；没有证据的内容只适合当阅读任务。",
      nextAction:
        input.reviewedCount < 5
          ? `自动证据覆盖较高，但只有 ${input.reviewedCount} 篇完成人工精读；先确认 5-10 篇核心文献，再按观点合并。`
          : evidenceScore >= 60
            ? "把证据按观点合并，进入综述材料。"
            : "去阅读页为每个核心主题保存 3 条结果/结论段摘录。",
    },
    {
      title: "知识网络",
      score: networkReadinessScore,
      tone: networkReadinessScore >= 78 ? "green" : networkReadinessScore >= 50 ? "amber" : "red",
      status: input.network.label,
      advice: "知识网络要回答主题、理论、方法、变量、结论和空白之间的关系，而不是只堆标签。",
      nextAction:
        input.reviewedCount < 5
          ? `结构已经成形，但只有 ${input.reviewedCount} 篇完成人工精读；先核对代表文献，再进入正式综述。`
          : networkReadinessScore >= 80
            ? "进入综述页比较网络中的强节点。"
            : "先连接主题、理论、方法和证据节点。",
    },
    {
      title: "选题可发展性",
      score: opportunityScore,
      tone: opportunityScore >= 78 ? "green" : opportunityScore >= 55 ? "amber" : "red",
      status: input.opportunities.length ? `${input.opportunities.length} 个候选切口` : "尚未形成稳定切口",
      advice: "真正值得写的方向要同时有文献聚类、理论机制、方法路径和证据边界。",
      nextAction: input.opportunities[0] ? `优先推进“${input.opportunities[0].title}”。` : "先生成矩阵，补同主题文献和证据。",
    },
  ];
  return items;
}

function buildWritingRoutes(input: {
  clusters: ResearchCluster[];
  opportunities: ResearchOpportunity[];
  coverage: ResearchCoverageReport;
  network: KnowledgeNetworkReport;
}): ResearchWritingRoute[] {
  const topOpportunity = input.opportunities[0];
  const topTopic = input.clusters.find((cluster) => cluster.type === "topic") || input.clusters[0];
  const topTheory = input.clusters.find((cluster) => cluster.type === "theory");
  const topMethod = input.clusters.find((cluster) => cluster.type === "method");
  const topGap = input.clusters.find((cluster) => cluster.type === "gap");
  const evidenceRatio = input.coverage.paperCount ? input.coverage.evidenceBackedPaperCount / input.coverage.paperCount : 0;
  return [
    {
      title: topOpportunity?.title || `${topTopic?.label || "核心主题"}：先形成综述主线`,
      type: "review",
      score: clamp(Math.round((topOpportunity?.score || 45) * 0.7 + evidenceRatio * 30), 0, 100),
      tone: topOpportunity && topOpportunity.score >= 78 ? "green" : topOpportunity ? "amber" : "red",
      why: topOpportunity?.whyItMatters || "当前材料还没有稳定切口，先把同主题文献整理成问题、理论、方法和结论矩阵。",
      question: topOpportunity?.suggestedQuestion || `围绕“${topTopic?.label || "核心主题"}”，已有研究主要回答了什么，还缺哪些机制和边界？`,
      evidenceTask: topOpportunity?.evidenceNeed || "为核心主题补 3 篇代表文献和 3 条原文摘录。",
      nextAction: "进入文献矩阵，先比较理论、方法、结论和不足。",
    },
    {
      title: `${topTheory?.label || "理论机制"}：机制深化路线`,
      type: "theory",
      score: topTheory
        ? clamp(
            Math.min(
              topTheory.strength + Math.min(topTheory.evidenceCount, 6) * 3,
              topTheory.confirmedPaperCount >= 2 ? 94 : topTheory.confirmedPaperCount === 1 ? 82 : 72,
            ),
            0,
            96,
          )
        : 42,
      tone: topTheory && topTheory.evidenceCount >= 3 ? "green" : topTheory ? "amber" : "red",
      why: topTheory ? `已有 ${topTheory.paperCount} 篇候选文献涉及该理论，其中 ${topTheory.confirmedPaperCount} 篇完成精读确认；还需要说明它解释了哪段机制、在哪些情境下失效。` : "理论线还不够清楚，综述容易变成材料罗列。",
      question: topTheory ? `${topTheory.label}如何解释核心主题中的主体行为、资源配置或政策效果？` : "现有文献究竟用了什么理论解释研究对象？",
      evidenceTask: topTheory ? "为理论节点补代表文献、原文定义句和机制解释句。" : "先从核心文献的理论基础、研究假设和机制分析段保存摘录。",
      nextAction: "进入知识网络，连接理论节点与支撑文献。",
    },
    {
      title: `${topMethod?.label || "方法识别"}：方法比较路线`,
      type: "empirical",
      score: topMethod
        ? clamp(
            Math.min(
              topMethod.strength + Math.min(topMethod.paperCount, 5) * 3,
              topMethod.confirmedPaperCount >= 2 ? 94 : topMethod.confirmedPaperCount === 1 ? 82 : 72,
            ),
            0,
            96,
          )
        : 40,
      tone: topMethod && topMethod.paperCount >= 3 ? "green" : topMethod ? "amber" : "red",
      why: topMethod ? `已有 ${topMethod.paperCount} 篇候选文献使用或讨论该方法，其中 ${topMethod.confirmedPaperCount} 篇完成精读确认；可继续比较识别假设、数据口径和稳健性安排。` : "方法线不足会让选题停留在观点层面，难以发展为论文。",
      question: topMethod ? `采用${topMethod.label}与其他方法时，结论差异来自数据、变量还是识别策略？` : "哪些数据和方法能真正验证你的研究问题？",
      evidenceTask: "补方法段摘录、数据来源和变量定义，至少找 2 篇方法不同但主题相近的文献。",
      nextAction: "进入综述页方法对比表，筛选可复用的识别设计。",
    },
    {
      title: `${topGap?.label || "研究空白"}：选题验证路线`,
      type: "data",
      score: topGap
        ? clamp(
            Math.min(
              topGap.strength + Math.min(input.network.score, 80) * 0.15,
              topGap.confirmedPaperCount >= 2 ? 92 : topGap.confirmedPaperCount === 1 ? 80 : 68,
            ),
            0,
            96,
          )
        : 38,
      tone: topGap && topGap.evidenceCount >= 3 ? "green" : topGap ? "amber" : "red",
      why: topGap ? "该空白已经在知识网络中出现，但仍要确认它不是单篇文献的自述局限。" : "空白还没有稳定出现，不能强行拔高成选题。",
      question: topGap ? `“${topGap.label}”能否转化为可检验问题，而不仅是作者自述不足？` : "哪些不足被多篇文献反复提到，且你能找到数据处理？",
      evidenceTask: "补反例文献、边界条件文献和最新英文文献，核对这个空白是否仍然开放。",
      nextAction: "进入研究空白与顶刊式综述模块，生成可投稿方案骨架。",
    },
  ];
}

function buildWorkspaceNextAction(input: { papers: PaperLike[]; paperHealth: PaperHealthReport[]; claimTrust: ClaimTrustReport[]; network: KnowledgeNetworkReport; opportunities: ResearchOpportunity[] }) {
  if (!input.papers.length) return "先上传 3-5 篇同一研究方向的核心文献。";
  const broken = input.paperHealth.filter((paper) => paper.score < 70).length;
  if (broken >= Math.max(2, Math.ceil(input.papers.length * 0.25))) return `先修复 ${broken} 篇低分文献，尤其是题名、摘要、OCR 和期刊年份。`;
  const autoReady = input.paperHealth.filter((paper) => paper.score >= QUALITY_USABLE_SCORE).length;
  const autoReadyRatio = input.papers.length ? autoReady / input.papers.length : 0;
  const unreviewed = input.paperHealth.filter((paper) => !paper.checks.find((item) => item.id === "reviewed")?.ok).length;
  if (unreviewed >= Math.max(3, Math.ceil(input.papers.length * 0.35)) && autoReadyRatio < 0.85) return `已有 ${unreviewed} 篇文献完成自动解析但未人工精读确认。先挑 5-10 篇核心文献进入阅读页，确认结论、证据和知识节点后再发展选题。`;
  const needsEvidence = input.claimTrust.filter((claim) => claim.status === "needs_evidence").length;
  if (needsEvidence >= 3) return `有 ${needsEvidence} 条观点缺少原文证据，先去阅读页保存关键句。`;
  if (input.network.score < 70) return "知识网络还不够连贯，优先连接主题、理论、方法、变量和结论。";
  if (unreviewed >= Math.max(3, Math.ceil(input.papers.length * 0.35))) return `自动整理底盘已可用。下一步抽查 5-10 篇核心文献的页码、语境和方法边界，再把强节点发展成综述或选题。`;
  if (input.opportunities.length) return `优先推进“${input.opportunities[0].title}”，补足证据后可发展为综述或选题。`;
  return "可以进入文献矩阵，开始组装综述素材。";
}

function buildWorkspaceSummary(input: {
  papers: PaperLike[];
  coverage: ResearchCoverageReport;
  clusters: ResearchCluster[];
  opportunities: ResearchOpportunity[];
  score: number;
  reviewedCount: number;
  excellentCount: number;
}) {
  if (!input.papers.length) return "还没有文献，系统无法判断研究方向、理论脉络和空白。";
  const topCluster = input.clusters[0]?.label;
  const topOpportunity = input.opportunities[0]?.title;
  const reviewNote = `其中 ${input.excellentCount} 篇通过自动基础质量检查，${input.reviewedCount} 篇经过人工精读确认。`;
  const base = `${input.coverage.summary}${reviewNote}${topCluster ? ` 当前最集中的知识簇是“${topCluster}”。` : ""}`;
  if (input.score >= 90) return `${base} 已接近系统综述条件，但仍要先完成核心文献人工确认和证据核对。`;
  if (topOpportunity) return `${base} 建议先围绕“${topOpportunity}”补证据和矩阵比较。`;
  return `${base} 还需要补齐证据链和知识节点关系，才能稳定判断学术空白。`;
}

function addClusterEvidence(
  buckets: Map<string, ResearchCluster>,
  label: string,
  type: ResearchCluster["type"],
  paper: ResearchCluster["papers"][number],
  evidenceCount: number,
  keyInfoConfirmed: boolean,
  theories: string[],
  methods: string[],
  gaps: string[],
) {
  const normalized = shortLabel(label);
  if (!normalized || isPending(normalized)) return;
  const cluster = ensureCluster(buckets, normalized, type);
  cluster.papers.push(paper);
  cluster.paperCount += 1;
  cluster.evidenceCount += evidenceCount;
  cluster.confirmedPaperCount += keyInfoConfirmed ? 1 : 0;
  cluster.theories.push(...theories);
  cluster.methods.push(...methods);
  cluster.gaps.push(...gaps);
}

function ensureCluster(buckets: Map<string, ResearchCluster>, label: string, type: ResearchCluster["type"]) {
  const key = `${type}:${normalizeLoose(label) || label}`;
  const existing = buckets.get(key);
  if (existing) return existing;
  const cluster: ResearchCluster = {
    id: key,
    label,
    type,
    paperCount: 0,
    evidenceCount: 0,
    confirmedPaperCount: 0,
    papers: [],
    theories: [],
    methods: [],
    gaps: [],
    strength: 0,
    nextAction: "",
  };
  buckets.set(key, cluster);
  return cluster;
}

function buildClusterNextAction(cluster: ResearchCluster, paperCount: number, evidenceCount: number, confirmedPaperCount: number) {
  if (!cluster.papers.length) return "这个节点缺少可直接打开的支撑文献，请先把相关文献和摘录关联进来。";
  if (confirmedPaperCount <= 0) return "当前主要来自 AI 候选字段。先精读并确认 2 篇代表文献，再判断它是不是稳定知识簇。";
  if (evidenceCount <= 0) return "已有人工确认字段，但还缺节点专属原文摘录；先补原文证据。";
  if (paperCount < 3) return "继续寻找同主题文献，至少形成 3 篇以上交叉支撑。";
  if (!cluster.gaps.length) return "补充研究空白或未来方向，才能发展成选题切口。";
  return "可以进入综述矩阵，比较理论、方法、变量和结论差异。";
}

function inferGapFromCluster(cluster: ResearchCluster, weakEvidenceRatio: number) {
  if (weakEvidenceRatio > 0.45) return "现有材料缺少可追溯原文证据，暂难判断结论可靠性。";
  if (!cluster.methods.length) return "现有文献方法线索不足，可从方法比较角度寻找空白。";
  if (!cluster.theories.length) return "现有文献理论解释不足，可从理论机制角度寻找空白。";
  return "同主题文献已有积累，可进一步比较不同方法、区域、数据和变量导致的结论差异。";
}

function inferClusterTopic(paper: PaperLike) {
  const topic = splitResearchTerms(paper.researchTopic || paper.keywords)[0];
  if (topic) return topic;
  return shortLabel(paperTitle(paper).replace(/[：:——-].*$/, "").replace(/研究$/, "")) || "待命名主题";
}

function normalizeClusterType(type?: string | null): ResearchCluster["type"] {
  if (type === "theory") return "theory";
  if (type === "method" || type === "data") return "method";
  if (type === "variable") return "variable";
  if (type === "gap" || type === "debate") return "gap";
  return "topic";
}

function splitResearchTerms(value?: string | number | null) {
  return uniqueList(
    normalizeValue(value)
      .split(/[;；,，、\n/|]+/)
      .map((item) => shortLabel(item))
      .filter((item) => item.length >= 2 && !isPending(item) && isUsefulResearchTerm(item)),
  );
}

function splitResearchGapTerms(value?: string | number | null) {
  return splitResearchTerms(value).filter(isUsefulResearchGap);
}

function isUsefulClusterLabel(label: string, type: ResearchCluster["type"]) {
  if (!isUsefulResearchTerm(label)) return false;
  if (type === "gap") return isUsefulResearchGap(label);
  return true;
}

function isUsefulResearchTerm(value?: string | number | null) {
  const text = shortLabel(value);
  if (!text || isPending(text)) return false;
  if (/^(其中|为了|因此|同时|此外|首先|其次|最后|一方面|另一方面|当然|当前|近年来|随着|基于|通过|从而|但是|然而|以及|并且|包括|对于|关于)$/.test(text)) return false;
  if (/感谢|致谢|作者简介|基金项目|项目资助|通讯作者|收稿|修回|参考文献|关键词|摘要|中图分类号|文献标志码|DOI|http|www\.|图\s*\d|表\s*\d|Figure\s*\d|Table\s*\d/i.test(text)) return false;
  if (/可能是因为|旧记录|来源结构|逻辑框架|研究表明|结果表明|本文认为|本文发现|本文提出|本文采用|本文基于|本文旨在|本文选取|结论显示/.test(text)) return false;
  if (/^[A-Za-z]\s+[A-Za-z]\s+[A-Za-z]$/.test(text)) return false;
  if (/[A-Za-z]\s+[A-Za-z]\s+[A-Za-z]\s+[A-Za-z]/.test(text) && !/\b(theory|model|method|analysis|effect|spillover|governance|service|innovation|income|agriculture|rural|digital)\b/i.test(text)) return false;
  const compact = text.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (compact.length > 8 && digits / Math.max(compact.length, 1) > 0.25) return false;
  if (text.length > 36 && /[。！？!?]/.test(text)) return false;
  if (text.length > 42 && /[，,；;]/.test(text)) return false;
  return text.length >= 2 && text.length <= 80;
}

function isUsefulResearchGap(value?: string | number | null) {
  const text = shortLabel(value);
  if (!isUsefulResearchTerm(text)) return false;
  if (/^(不足|局限|空白|未来|建议|需要|问题|挑战|困境|瓶颈|制约|影响因素|研究不足)$/.test(text)) return false;
  if (/感谢|贡献|提供了重要贡献|问卷设计|数据收集|本文的问卷/.test(text)) return false;
  if (/虚拟变量|变量\s*[a-z]\w*\s*=\s*1|表示城市|年份\s*t|城市\s*i|第\s*\d+\s*列|模型设定|控制变量/.test(text)) return false;
  if (/已有文献对.{0,20}研究主要局限在区域/.test(text)) return false;
  if (/^(以|采用|基于).{0,60}(变量|模型|方法|体系|框架)$/.test(text)) return false;
  if (/^这迫切需要进一步研究和探索$|^需要进一步研究$|^仍需进一步研究$/.test(text)) return false;
  if (/^(低收入|传统|农民自身|科研院所|政府部门|数字技术|农业生产|农民|农业).{0,90}(约束|门槛|挑战|问题|能力不足|缺乏|尚未|不足|局限性|制约)/.test(text) && !/(现有研究|已有研究|既有研究|文献|理论|机制|方法|数据|变量|效应|影响|关系|路径|比较|检验|解释|识别|异质性|因果|长期|动态|门槛效应|非线性)/.test(text)) return false;
  const hasGapSignal = /不足|缺乏|缺少|有限|较少|尚未|有待|未来|进一步|局限|空白|异质性|机制|数据|方法|变量|识别|内生性|长期|动态|空间溢出|非线性|门槛效应|反事实|因果|未解决|需要补充|仍需|仍然缺|gap|future|limitation|underexplored|lack|shortage|remain/i.test(text);
  const hasResearchFraming = /(现有研究|已有研究|既有研究|文献|研究|理论|方法|数据|机制|变量|模型|样本|效应|影响|关系|路径|比较|检验|解释|识别|异质性|因果|长期|动态|空间|门槛|非线性)/.test(text);
  const hasResearchObject = /农民|农业|农村|数字|增收|服务|风险|收入|韧性|生态|城市|政策|治理|高铁|乡村/.test(text);
  return hasGapSignal && hasResearchFraming && hasResearchObject && text.length >= 8;
}

function shortLabel(value?: string | number | null) {
  return normalizeValue(value)
    .replace(/^AI\s*建议方向（需人工确认）：/i, "")
    .replace(/^待人工确认[:：]\s*/i, "")
    .replace(/^(研究主题|理论基础|研究方法|核心变量|研究空白)[:：]\s*/i, "")
    .replace(/^(可记录的研究空白是|后续可发展方向是|可发展方向是|研究空白是|未来方向是|局限性是|主要局限是)[:：]\s*/i, "")
    .replace(/^(当前正式值|AI\s*概括出的学术判断|中文解释|原文证据)[:：]\s*/i, "")
    .replace(/[。；;，,]\s*$/, "")
    .trim()
    .slice(0, 80);
}

function paperTitle(paper: PaperLike) {
  return normalizeValue(paper.title) || normalizeValue(paper.fileName?.replace(/\.pdf$/i, "")) || "未命名文献";
}

function uniqueList(values: string[]) {
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
}

function uniqueBy<T>(values: T[], keyFn: (value: T) => string | null | undefined) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = keyFn(value);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function averageNumbers(values: number[]) {
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function hasTitleTextMismatch(paper: PaperLike) {
  const title = normalizeValue(paper.title);
  const source = normalizeValue([paper.abstract, paper.keywords, paper.extractedText, paper.pdfText].filter(Boolean).join(" "));
  if (!hasUsefulTitle(title, paper.fileName) || source.length < 420) return false;
  if (normalizeLoose(source).includes(normalizeLoose(title).slice(0, 18))) return false;
  if (hasCrossLanguageTitleSupport(title, source)) return false;

  const titleTerms = titleMatchTerms(title);
  if (titleTerms.length < 2) return false;

  const sourceLoose = normalizeLoose(source);
  const matched = titleTerms.filter((term) => {
    const loose = normalizeLoose(term);
    if (!loose || loose.length < 2) return false;
    return sourceLoose.includes(loose);
  });

  if (titleTerms.length >= 5) return matched.length <= 1;
  if (titleTerms.length >= 3) return matched.length === 0;
  return matched.length === 0 && titleTerms.some((term) => normalizeLoose(term).length >= 5);
}

function titleMatchTerms(title: string) {
  const normalized = stripAcademicTitleSubtitle(title)
    .replace(/[“”"'‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const terms = new Set<string>();
  const knownTerms = [
    "农业社会化服务",
    "农业技术推广",
    "农民增收",
    "农民收入",
    "数字农业",
    "智慧农业",
    "数字乡村",
    "乡村振兴",
    "数字经济",
    "气候变化",
    "绿色全要素生产率",
    "农业绿色全要素生产率",
    "京津冀",
    "城市化强度",
    "生态韧性",
    "生态效率",
    "农业职业经理人",
    "农技推广",
    "高铁开通",
    "双重差分",
    "风险偏好",
  ];
  for (const term of knownTerms) {
    if (normalized.includes(term)) terms.add(term);
  }

  const chineseOnly = normalized.replace(/[^\u4e00-\u9fff]/g, "");
  for (const part of normalized.split(/[：:，,。；;、\s]+/)) {
    const value = part.replace(/^(基于|关于|我国|中国|一种|一个)/, "").replace(/(研究|分析|影响|机制|路径|视角|问题|探析|综述|实证|理论|对策|效应)$/g, "");
    if (/^[\u4e00-\u9fff]{2,12}$/.test(value) && !isGenericTitleTerm(value)) terms.add(value);
    if (/^[A-Za-z][A-Za-z-]{4,}$/.test(value) && !englishTitleStopWords.has(value.toLowerCase())) terms.add(value);
  }

  for (const match of normalized.matchAll(/[A-Za-z][A-Za-z-]{4,}/g)) {
    const word = match[0].toLowerCase();
    if (!englishTitleStopWords.has(word)) terms.add(match[0]);
  }

  if (chineseOnly.length >= 8) {
    for (let index = 0; index <= chineseOnly.length - 4; index += 2) {
      const gram = chineseOnly.slice(index, index + 4);
      if (!isGenericTitleTerm(gram)) terms.add(gram);
      if (terms.size >= 10) break;
    }
  }

  return Array.from(terms).filter((term) => normalizeLoose(term).length >= 2).slice(0, 12);
}

const englishTitleStopWords = new Set([
  "analysis",
  "based",
  "china",
  "effect",
  "effects",
  "empirical",
  "impact",
  "impacts",
  "mechanism",
  "policy",
  "research",
  "study",
  "using",
]);

function isGenericTitleTerm(value: string) {
  return /^(研究|分析|影响|机制|路径|问题|视角|基于|中国|我国|实证|理论|对策|效应|探析|综述|评价|测度|发展|水平|促进|提升)$/.test(value);
}

function hasUsefulTitle(title?: string | null, fileName?: string | null) {
  const text = normalizeValue(title);
  if (!text || text.length < 4) return false;
  const file = normalizeValue(fileName?.replace(/\.pdf$/i, ""));
  if (file && normalizeLoose(text) === normalizeLoose(file) && /proof|scan|download|fulltext|cnki|caj|sr\s*proof/i.test(file)) return false;
  return !/(未识别|未命名|unknown|untitled|sr\s*proof|proof\s*read|download|fulltext|scan)/i.test(text);
}

function hasText(value?: string | number | null) {
  return !isPending(value);
}

function hasUsefulJournal(value?: string | number | null, title?: string | null, fileName?: string | null) {
  const text = normalizeValue(value);
  if (!text) return false;
  if (isSuspiciousJournalForPaper({ title, journal: text, fileName })) return false;
  if (text.length > 90) return false;
  if (/^(and|or|the|a)\s+/i.test(text) && !/\b(Journal|Review|Observer|Economics|Policy|Development|Research|Forecasting|Social Change|Science|Management)\b/i.test(text)) return false;
  if (/表\s*\d|图\s*\d|政策|主要内容|参考文献|References|Bibliography|\[J\]|DOI|http|www\.|基金|项目|作者简介|通讯作者|研究方向|收稿|修回|Identifying the Partners/i.test(text)) return false;
  const compact = text.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.18) return false;
  if (/[。；;：:]/.test(text)) return false;
  if (/^(改革|学习与探索|中国农垦|中国农机装备|管理世界|光明日报|农民日报|世界农业)$/i.test(text)) return true;
  const chineseSignal = /学报|经济|管理|研究|观察|论坛|探索|改革|农垦|装备|科学|评论|资源|环境|政务|农业|农村|农林|世界农业|日报|报$/i.test(text);
  const englishSignal = /\b(Journal|Review|Observer|Economics|Economic|Policy|Development|Management|Research|Science|Agricultural|Sinica|Forecasting|Technological|Social Change|Food Policy|World Development|Land Use Policy|Systems Engineering)\b/i.test(text);
  return chineseSignal || englishSignal;
}

function hasUsefulYear(value?: string | number | null) {
  const year = Number(value);
  return Number.isFinite(year) && year >= 1900 && year <= new Date().getFullYear() + 1;
}

function hasLongText(value: string | number | null | undefined, min: number) {
  const text = normalizeValue(value);
  return text.length >= min && !isPending(text);
}

function normalizeValue(value?: string | number | null) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || /^(null|undefined|nan|未识别|待确认|unknown)$/i.test(text)) return "";
  return text;
}

function normalizeLoose(value?: string | null) {
  return String(value || "").toLowerCase().replace(/[\s_\-().（）【】[\]《》,，。;；:：]/g, "");
}

function isPending(value?: string | number | null) {
  const text = normalizeValue(value);
  if (!text) return true;
  if (/^(待确认|待复核|待人工确认|未识别|未定位|暂无|人工确认|不适用|unknown)([:：]|$)/i.test(text)) return true;
  if (/^(文本|信息|方法信息|理论基础|摘要|证据|字段|全文文本|数据来源|核心变量).{0,12}不足/.test(text)) return true;
  if (/^(需要复核|需要人工|先补|缺少).{0,40}(证据|结论|摘要|原文|字段|方法|理论)/.test(text)) return true;
  return false;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
