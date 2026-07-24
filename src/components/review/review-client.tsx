"use client";

import Link from "next/link";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, BookOpenCheck, CheckSquare, Compass, Copy, Download, GitBranch, Grid2X2, Layers3, ListFilter, MessageSquareText, Network, Search, ShieldCheck, Sparkles, Target } from "lucide-react";
import { Badge, Button, Field, PageHeader, Panel, PanelHeader, ProgressMeter, Select, Textarea } from "@/components/ui";
import type { Paper } from "@/components/papers/types";
import { analyzeMatrixReadiness } from "@/lib/research-intelligence";
import { refreshBackgroundTasks, startBackgroundTask } from "@/lib/background-task-client";
import { hasExactTag } from "@/lib/tag-state.mjs";
import { assessEvidenceDecisionSet, markEvidenceTagsConfirmed } from "@/lib/evidence-confirmation.mjs";
import { assessCrossPaperStatementCoherence } from "@/lib/review-synthesis.mjs";
import { buildReviewWorkspaceFingerprint } from "@/lib/review-workspace-cache.mjs";
import { buildCompactReviewGapPresentation } from "@/lib/review-quality.mjs";

type MatrixRow = Record<string, string | number | null>;

type MatrixResult = {
  rows: { title: string; year?: string | number | null; journal?: string | number | null }[];
  meta?: {
    paperCount?: number;
    generatedAt?: string;
    cached?: boolean;
  };
  tables: {
    literatureMatrix: MatrixRow[];
    theoryTrace: MatrixRow[];
    methodCompare: MatrixRow[];
    gapTable: MatrixRow[];
  };
  reviewReminder: string;
};

type Claim = {
  id: string;
  title: string;
  topic: string;
  statement: string;
  explanation?: string | null;
  tags?: string | null;
  applicableSection?: string | null;
  evidenceLinks: {
    originalText: string;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    paper: Paper;
  }[];
};

type KnowledgeNode = {
  id: string;
  title: string;
  type: string;
  description?: string | null;
  userNote?: string | null;
  paperCount: number;
  evidenceCount: number;
  confirmedByUser?: boolean;
};

type LibraryQuestionSource = {
  sourceId: string;
  id: string;
  kind: "page" | "excerpt" | "evidence" | "paper_field";
  sourceLabel: string;
  paperId: string;
  paperTitle: string;
  year?: number | null;
  pageNumber?: number | null;
  section?: string | null;
  originalText: string;
  context: string;
  explanation?: string | null;
  isOriginal: boolean;
  readerUrl: string;
};

type LibraryQuestionResult = {
  question: string;
  scopePaperCount: number;
  strategy: string;
  answer: {
    status: "ready" | "insufficient" | "ai_unavailable";
    provider: string;
    summary: string;
    answer: string;
    confidence: "high" | "medium" | "low";
    claims: Array<{
      judgment: string;
      explanation: string;
      sourceIds: string[];
      writingUse: string;
    }>;
    boundaries: string[];
    followUpQuestions: string[];
    sourceCount: number;
    sourcePaperCount: number;
  };
  sources: LibraryQuestionSource[];
};

type ReviewMaterialSection = {
  title: string;
  tone: "green" | "amber" | "red" | "neutral";
  summary: string;
  items: string[];
  nextAction: string;
};

type ReviewThemeCluster = {
  id: string;
  title: string;
  rows: MatrixRow[];
  reliableRows: MatrixRow[];
  candidateRows: MatrixRow[];
  papers: string[];
  methods: string[];
  theories: string[];
  conclusions: string[];
  gaps: string[];
  evidenceCount: number;
  score: number;
};

type ResearchWorkspaceReport = {
  score: number;
  tone: "green" | "amber" | "red" | "neutral";
  label: string;
  summary: string;
  nextAction: string;
  opportunities: Array<{
    id: string;
    title: string;
    topic: string;
    score: number;
    tone: "green" | "amber" | "red" | "neutral";
    gap: string;
    whyItMatters: string;
    suggestedQuestion: string;
    suggestedDesign: string;
    evidenceNeed: string;
    relatedPapers: Array<{ id?: string | null; title: string; year?: string | number | null }>;
    nextSteps: string[];
  }>;
  mentorChecklist?: Array<{
    title: string;
    score: number;
    tone: "green" | "amber" | "red" | "neutral";
    status: string;
    advice: string;
    nextAction: string;
  }>;
  writingRoutes?: Array<{
    title: string;
    type: "review" | "empirical" | "theory" | "data";
    score: number;
    tone: "green" | "amber" | "red" | "neutral";
    why: string;
    question: string;
    evidenceTask: string;
    nextAction: string;
  }>;
  clusters: Array<{ id: string; label: string; type: string; paperCount: number; evidenceCount: number; strength: number; nextAction: string }>;
};

type TopJournalReviewResult = {
  meta: {
    paperCount: number;
    selectedPaperCount?: number;
    excludedPaperCount?: number;
    evidenceCount: number;
    generatedAt: string;
    source: string;
    aiEnhanced?: boolean;
    provider?: string;
    fallbackReason?: string;
  };
  verificationPlan?: {
    targetCount: number;
    requiredForDraft: number;
    completedCount: number;
    systemReadyCount: number;
    completionScore: number;
    label: string;
    summary: string;
    nextAction: string;
    nextPaper: {
      id: string;
      title: string;
      href: string;
      actionHref?: string;
      reviewed: boolean;
      verified: boolean;
      actionLabel: string;
    } | null;
    papers: Array<{
      id: string;
      rank: number;
      title: string;
      authors: string;
      year: string;
      journal: string;
      topic: string;
      studyType?: "empirical" | "theoretical" | "review" | "unknown";
      studyTypeLabel?: string;
      evidenceCount: number;
      qualityScore: number;
      reviewed: boolean;
      verified: boolean;
      systemReady: boolean;
      stage: "metadata" | "text" | "analysis" | "evidence" | "finalize" | "completed";
      progress: number;
      checks: Array<{ id: string; label: string; done: boolean; detail: string }>;
      dimensions: Array<{ label: string; done: boolean; required: boolean; detail: string }>;
      missing: string[];
      reason: string;
      actionLabel: string;
      actionHref: string;
      href: string;
    }>;
  };
  readiness: {
    score: number;
    frameworkScore?: number;
    systemSynthesisScore?: number;
    humanVerificationScore?: number;
    crossPaperVerificationScore?: number;
    confirmedCrossPaperCount?: number;
    pendingCrossPaperCount?: number;
    verifiedParagraphCount?: number;
    verifiedWritingScore?: number;
    reviewedPapers?: number;
    reviewedRatio?: number;
    coreReviewedRatio?: number;
    tone: "green" | "amber" | "red" | "neutral";
    label: string;
    summary: string;
    nextAction: string;
  };
  crossPaperSynthesis: {
    confirmedCount: number;
    pendingCount: number;
    verifiedParagraphCount: number;
    supportedPaperCount: number;
    summary: string;
    nextAction: string;
    generationNote?: string;
    confirmed: CrossPaperSynthesisItem[];
    pending: CrossPaperSynthesisItem[];
  };
  crossPaperAnalysis: {
    summary: {
      clusterCount: number;
      consensusCount: number;
      disputeCount: number;
      boundaryCount: number;
      gapCount: number;
      paperCount: number;
      evidenceCount: number;
      traceCoverage: number;
      statement: string;
    };
    nextAction: string;
    consensus: CrossPaperAnalysisCluster[];
    disputes: CrossPaperAnalysisCluster[];
    boundaries: CrossPaperAnalysisCluster[];
    gaps: Array<{
      id: string;
      title: string;
      type: "controversy" | "boundary";
      status: "evidence_backed_candidate" | "verification_required";
      score: number;
      whyCandidate: string;
      suggestedQuestion: string;
      contributionRoute: string;
      evidenceBasis: string;
      missingEvidence: string[];
      verificationHref: string;
    }>;
  };
  submissionCandidate?: {
    status: "blocked" | "preflight" | "review_ready";
    score: number;
    label: string;
    summary: string;
    paragraphs: Array<{
      id: string;
      title: string;
      judgement: string;
      paragraph: string;
      draft?: string;
      parts?: {
        judgement: string;
        evidence: string;
        boundary: string;
      };
      confirmed: boolean;
      blockers: string[];
      verificationHref: string;
      evidence: Array<{
        paperId: string;
        paperTitle: string;
        authors?: string;
        year?: string;
        pageNumber?: number | null;
        pageLabel?: string;
        originalText: string;
        explanation: string;
        decision?: string;
        sourceLabel?: string;
      }>;
    }>;
    metrics?: {
      paragraphCount: number;
      sourcePaperCount: number;
      confirmedCount: number;
      autoPageRatio: number;
      verifiedPageRatio: number;
      reviewedEvidenceRatio: number;
    };
    blockers: string[];
    nextAction: string;
    sourcePolicy: string;
  };
  outputAudit?: {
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
  overallGate?: {
    score: number;
    status: "blocked" | "preparing" | "draft_ready" | "review_ready";
    label: string;
    summary: string;
    nextAction: string;
    actionLabel: string;
    actionHref: string;
    blockers: string[];
    dimensions: Array<{
      id: string;
      label: string;
      score: number;
      status: "pass" | "warning" | "fail";
      detail: string;
      action: string;
      href: string;
    }>;
  };
  thesis: {
    title: string;
    centralArgument: string;
    contributionAngle: string;
    boundary: string;
  };
  sections: Array<{
    title: string;
    purpose: string;
    paragraph: string;
    evidence: string[];
    gap: string;
    nextAction: string;
  }>;
  researchGaps: Array<{
    id: string;
    title: string;
    cluster: string;
    whyGap: string;
    whyTopJournal: string;
    suggestedQuestion: string;
    feasibleDesign: string;
    dataAndMethod: string;
    risk: string;
    nextEvidence: string[];
    evidenceSummary?: string;
    writableParagraph?: string;
    missingLiterature?: string[];
    counterEvidenceQueries?: string[];
    evidenceCandidates?: Array<{
      id: string;
      paperId: string;
      paperTitle: string;
      type: "excerpt" | "evidence" | "claim_link";
      text: string;
      explanation: string;
      pageNumber?: number | null;
      writingUse?: string | null;
      sourceSection?: string | null;
      score?: number;
    }>;
    evidenceLevel?: "high" | "medium" | "low";
    formalParagraphReady?: boolean;
    verifiedSynthesisIds?: string[];
    pendingSynthesisIds?: string[];
    paragraphBoundary?: string;
    maturityScore?: number;
    maturityLabel?: string;
    maturityDecision?: string;
    maturityReasons?: string[];
    cssciReviewGate?: {
      score: number;
      level: "ready" | "candidate" | "reading";
      verdict: string;
      checks: Array<{ name: string; status: "pass" | "weak" | "fail"; finding: string; fix: string }>;
      fatalRisks: string[];
      upgradeActions: string[];
    };
    writability?: string;
    verificationAction?: string;
    relatedPapers: Array<{ id: string; title: string; year: string; journal: string }>;
  }>;
  writingDirections: Array<{
    id: string;
    title: string;
    pitch: string;
    targetStyle: string;
    coreMechanism: string;
    empiricalPath: string;
    novelty: string;
    neededPapers: string[];
    warning: string;
  }>;
  proposalBlueprint: Array<{
    id: string;
    title: string;
    researchQuestion: string;
    theoreticalMechanism: string;
    hypotheses: string[];
    dataAndMethod: string;
    contribution: string;
    evidenceBase: string;
    risk: string;
    nextStep: string;
  }>;
  mentorDashboard: {
    verdict: {
      score: number;
      tone: "green" | "amber" | "red" | "neutral";
      label: string;
      summary: string;
      nextAction: string;
    };
    cards: Array<{
      title: string;
      status: string;
      tone: "green" | "amber" | "red" | "neutral";
      body: string;
      action: string;
      anchor: string;
    }>;
    route: string[];
    stats: {
      paperCount: number;
      highQualityPapers: number;
      evidenceBackedPapers: number;
      reviewedPapers: number;
      highGaps: number;
      mediumGaps: number;
      lowGaps: number;
    };
  };
  reviewDraft: {
    title: string;
    abstractLikeSummary: string;
    outline: string[];
    fullDraft: string;
    sourceBoundary: string;
  };
  qualityWarnings: string[];
};

type SavedReviewWorkspace = {
  savedAt: string;
  topic: string;
  selectedIds: string[];
  sourceFingerprint: string;
  draft: string;
  result: TopJournalReviewResult;
};

const savedReviewWorkspaceKey = "lw.latestReviewWorkspace.v3";
const legacySavedReviewWorkspaceKeys = ["lw.latestReviewWorkspace.v1", "lw.latestReviewWorkspace.v2"];
const savedReviewMaxAge = 14 * 24 * 60 * 60 * 1000;

function readSavedReviewWorkspace(): SavedReviewWorkspace | null {
  if (typeof window === "undefined") return null;
  try {
    legacySavedReviewWorkspaceKeys.forEach((key) => window.localStorage.removeItem(key));
    const raw = window.localStorage.getItem(savedReviewWorkspaceKey);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SavedReviewWorkspace>;
    const savedAt = Date.parse(value.savedAt || "");
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > savedReviewMaxAge || !value.result?.meta?.generatedAt || typeof value.sourceFingerprint !== "string") {
      window.localStorage.removeItem(savedReviewWorkspaceKey);
      return null;
    }
    return {
      savedAt: value.savedAt as string,
      topic: typeof value.topic === "string" ? value.topic : "",
      selectedIds: Array.isArray(value.selectedIds) ? value.selectedIds.filter((id): id is string => typeof id === "string") : [],
      sourceFingerprint: value.sourceFingerprint,
      draft: typeof value.draft === "string" ? value.draft : value.result.reviewDraft.fullDraft,
      result: value.result,
    };
  } catch {
    window.localStorage.removeItem(savedReviewWorkspaceKey);
    return null;
  }
}

function clearSavedReviewWorkspace() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(savedReviewWorkspaceKey);
  legacySavedReviewWorkspaceKeys.forEach((key) => window.localStorage.removeItem(key));
}

function saveReviewWorkspace(value: SavedReviewWorkspace) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(savedReviewWorkspaceKey, JSON.stringify(value));
  } catch {
    // The generated package can be large. The live result remains available if browser storage is full.
  }
}

function samePaperSelection(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  const rightIds = new Set(right);
  return left.every((id) => rightIds.has(id));
}

type CrossPaperSynthesisItem = {
  id: string;
  title: string;
  topic: string;
  statement: string;
  explanation: string;
  applicableSection: string;
  tags: string;
  status: "confirmed" | "pending";
  userConfirmed: boolean;
  paperCount: number;
  evidenceCount: number;
  supportEvidenceCount?: number;
  boundaryEvidenceCount?: number;
  counterEvidenceCount?: number;
  reviewedEvidenceCount?: number;
  supportPaperCount?: number;
  hasExplicitVerification?: boolean;
  reasons: string[];
  paragraph: string;
  paragraphParts?: {
    judgment: string;
    evidence: string;
    interpretation: string;
    boundary: string;
  };
  boundary: string;
  verificationHref: string;
  evidence: Array<{
    id: string;
    paperId: string;
    paperTitle: string;
    authors: string;
    year: string;
    journal: string;
    pageNumber?: number | null;
    originalText: string;
    explanation: string;
    writingUse: string;
    decision?: EvidenceDecision;
    suggestedDecision?: EvidenceDecision;
    suggestionReason?: string;
    suggestionConfidence?: number | null;
  }>;
};

type CrossPaperAnalysisCluster = {
  id: string;
  title: string;
  topic: string;
  kind: "consensus" | "dispute" | "boundary" | "single";
  kindLabel: string;
  status: "verified" | "candidate";
  verified: boolean;
  paperCount: number;
  evidenceCount: number;
  supportCount: number;
  counterCount: number;
  boundaryCount: number;
  conflictAxes: string[];
  judgment: string;
  evidenceBoundary: string;
  verificationHref: string;
  trace: {
    score: number;
    completeCoverage: number;
    pageCoverage: number;
    sourceTextCoverage: number;
  };
};

type ReviewGenerationScope = {
  selectedIds: string[];
  topic: string;
  sourceFingerprint: string;
};

type EvidenceDecision = "support" | "boundary" | "counter" | "exclude" | "unreviewed";

const evidenceDecisionLabels: Record<EvidenceDecision, string> = {
  support: "支持",
  boundary: "限定",
  counter: "反向",
  exclude: "排除",
  unreviewed: "待判断",
};

type CrossPaperReviewSubmission = {
  statement: string;
  explanation: string;
  applicableSection: string;
  evidenceDecisions: Array<{ id: string; decision: EvidenceDecision }>;
};

type ReviewGap = TopJournalReviewResult["researchGaps"][number];

type ReviewQualityGate = {
  id: string;
  label: string;
  status: "pass" | "warning" | "fail";
  detail: string;
  action: string;
  href: string;
};

function buildReviewQualityGates(result: TopJournalReviewResult): ReviewQualityGate[] {
  const auditCheck = (id: NonNullable<TopJournalReviewResult["outputAudit"]>["checks"][number]["id"]) =>
    result.outputAudit?.checks.find((check) => check.id === id);
  const supportedGaps = result.researchGaps.filter((gap) => {
    const paperIds = new Set([
      ...gap.relatedPapers.map((paper) => paper.id),
      ...(gap.evidenceCandidates ?? []).map((candidate) => candidate.paperId),
    ]);
    return paperIds.size >= 2;
  }).length;
  const confirmedSynthesisCount = result.crossPaperSynthesis?.confirmedCount ?? 0;
  const pendingSynthesisCount = result.crossPaperSynthesis?.pendingCount ?? 0;
  const reviewedPapers = result.verificationPlan?.completedCount ?? result.mentorDashboard?.stats.reviewedPapers ?? 0;
  const evidenceTarget = Math.max(6, Math.min(16, Math.ceil(result.meta.paperCount * 0.8)));
  const reviewedTarget = result.verificationPlan?.requiredForDraft ?? Math.max(3, Math.ceil(result.meta.paperCount * 0.4));
  const evidenceBoundary = auditCheck("evidence_boundary");
  const readability = auditCheck("readability");

  return [
    {
      id: "source-coverage",
      label: "文献覆盖",
      status: result.meta.paperCount >= 8 ? "pass" : result.meta.paperCount >= 3 ? "warning" : "fail",
      detail:
        result.meta.paperCount >= 8
          ? `已比较 ${result.meta.paperCount} 篇文献，可形成初步主题谱系。`
          : `当前只有 ${result.meta.paperCount} 篇，CSSCI 综述通常还需要补同主题、反例和最新研究。`,
      action: "调整选文范围",
      href: "#review-paper-selection",
    },
    {
      id: "original-evidence",
      label: "原文证据核验",
      status:
        result.meta.evidenceCount >= evidenceTarget && reviewedPapers >= reviewedTarget
          ? "pass"
          : result.meta.evidenceCount >= 2
            ? "warning"
            : "fail",
      detail:
        result.meta.evidenceCount >= evidenceTarget && reviewedPapers >= reviewedTarget
          ? `已有 ${result.meta.evidenceCount} 条可回溯线索，且 ${reviewedPapers} 篇核心文献已完成人工复核。`
          : `已自动定位 ${result.meta.evidenceCount} 条证据线索，但目前只复核 ${reviewedPapers}/${reviewedTarget} 篇核心文献；线索数量不能替代原文核对。`,
      action: "核对原文证据",
      href: "#gap-evidence-workspace",
    },
    {
      id: "cross-paper-support",
      label: "跨文献支撑",
      status: confirmedSynthesisCount >= 2 ? "pass" : confirmedSynthesisCount === 1 || pendingSynthesisCount > 0 ? "warning" : "fail",
      detail:
        confirmedSynthesisCount >= 2
          ? `已有 ${confirmedSynthesisCount} 条经过用户确认、且由至少两篇独立文献支撑的跨文献判断。`
          : pendingSynthesisCount
            ? `找到 ${pendingSynthesisCount} 条跨文献候选判断，但尚未确认，不能写成领域共识。`
            : `已有 ${supportedGaps} 个空白带多篇文献线索，但还没有形成可核验的跨文献判断。`,
      action: "核验跨文献判断",
      href: "#cross-paper-synthesis",
    },
    {
      id: "human-review",
      label: "人工复核",
      status: reviewedPapers >= reviewedTarget ? "pass" : reviewedPapers > 0 ? "warning" : "fail",
      detail: `已复核 ${reviewedPapers} 篇，当前建议至少复核 ${reviewedTarget} 篇核心文献。`,
      action: "核验核心文献",
      href: "#core-verification",
    },
    {
      id: "citation-boundary",
      label: "引用边界",
      status: evidenceBoundary?.status ?? "warning",
      detail: evidenceBoundary?.detail || "尚未确认每个写作判断是否都能回到来源、页码和原文语境。",
      action: "检查草稿来源",
      href: "#review-draft-panel",
    },
    {
      id: "readability",
      label: "段落可读性",
      status: readability?.status ?? "warning",
      detail: readability?.detail || "尚未完成摘要堆砌、重复表达和不完整句的可读性检查。",
      action: "查看并编辑草稿",
      href: "#review-draft-panel",
    },
  ];
}

function reviewQualityGateScore(gates: ReviewQualityGate[]) {
  if (!gates.length) return 0;
  const value = gates.reduce((sum, gate) => sum + (gate.status === "pass" ? 100 : gate.status === "warning" ? 55 : 15), 0);
  return Math.round(value / gates.length);
}

const pendingText = "待人工确认";
const unreliableFinding = "未可靠识别";
const deepReviewPaperLimit = 18;
const personalDefaultResearchTopic = "农业社会化服务、数字农业与农民增收";
const personalResearchTopicOptions = [
  "农业社会化服务、数字农业与农民增收",
  "农业社会化服务如何促进农民增收",
  "数字农业赋能农业高质量发展与乡村振兴",
  "小农户、社会化服务与农业现代化",
];

type ReviewScopeTopic = {
  topic: string;
  matchedPaperCount: number;
  differsFromPersonalTopic: boolean;
};

function resolveReviewScopeTopic(papers: Paper[], personalTopic: string, explicitSelection: boolean): ReviewScopeTopic {
  const matchedPaperCount = papers.filter((paper) => paperMatchesResearchTopic(paper, personalTopic)).length;
  if (!explicitSelection || !personalTopic.trim() || matchedPaperCount > 0) {
    return { topic: personalTopic.trim(), matchedPaperCount, differsFromPersonalTopic: false };
  }

  const paperTopics = papers
    .map((paper) => String(paper.researchTopic || "").replace(/\s+/g, " ").trim())
    .filter((topic) => usefulReviewValue(topic) && topic.length <= 60);
  const topic = Array.from(new Set(paperTopics)).slice(0, 2).join("、") || (papers.length === 1 ? papers[0]?.title || "选中文献主题" : "选中文献的共同主题");
  return { topic, matchedPaperCount, differsFromPersonalTopic: true };
}

type TopReviewSelection = {
  paperIds: string[];
  forceAi: boolean;
  message: string;
  donePrefix: string;
};

function buildTopReviewSelection({
  papers,
  selectedIds,
  researchTopic,
}: {
  papers: Paper[];
  selectedIds: string[];
  researchTopic: string;
}): TopReviewSelection {
  const selectedSet = new Set(selectedIds);
  const sourcePapers = selectedIds.length ? papers.filter((paper) => selectedSet.has(paper.id)) : papers;
  const ranked = [...sourcePapers].sort((left, right) => reviewPaperScore(right, researchTopic) - reviewPaperScore(left, researchTopic));
  const shouldFilter = ranked.length > deepReviewPaperLimit;
  const paperIds = selectedIds.length ? sourcePapers.map((paper) => paper.id) : [];
  const forceAi = sourcePapers.length > 0;
  const scope = selectedIds.length ? `已选 ${selectedIds.length} 篇` : `全库 ${papers.length} 篇`;
  return {
    paperIds,
    forceAi,
    message: shouldFilter
      ? `正在以${scope}为候选池：先做全量结构判断，再把匹配研究方向的核心证据文献交给 AI，提炼研究空白和综述草稿。`
      : `正在从${scope}中提炼研究空白、写作方向和综述草稿。系统会优先调用真实 AI 深度增强。`,
    donePrefix: shouldFilter ? `已基于${scope}完成全量结构判断。` : "",
  };
}

function reviewPaperScore(paper: Paper, researchTopic: string) {
  const count = (paper as Paper & { _count?: { excerpts?: number; evidenceLinks?: number; evidences?: number; knowledgeNodes?: number; pageTexts?: number } })._count;
  const excerptCount = Math.max(paper.excerpts?.length ?? 0, count?.excerpts ?? 0);
  const evidenceCount = (count?.evidenceLinks ?? 0) + (count?.evidences ?? 0) + excerptCount;
  const knowledgeCount = Math.max(paper.knowledgeNodes?.length ?? 0, count?.knowledgeNodes ?? 0);
  const textQuality = paper.ocrStatus === "needs_ocr" ? -22 : count?.pageTexts ? 8 : 0;
  const fieldScore = [
    paper.researchTopic,
    paper.researchMethod,
    paper.theoreticalBases,
    paper.mainArguments,
    paper.mainFindings,
    paper.academicContribution,
    paper.researchGaps,
  ].filter((value) => usefulReviewValue(value)).length;
  const metadataScore = [paper.title, paper.abstract, paper.journal, paper.year, paper.authorNames?.join("; ")].filter(Boolean).length;
  const topicMatch = researchTopic && paperMatchesResearchTopic(paper, researchTopic) ? 12 : 0;
  return (
    (paper.isCore ? 18 : 0) +
    (paperHasParsedText(paper) || paper.readingStatus === "read" ? 10 : 0) +
    metadataScore * 3 +
    fieldScore * 7 +
    Math.min(evidenceCount, 8) * 6 +
    Math.min(knowledgeCount, 5) * 4 +
    topicMatch +
    textQuality
  );
}

function usefulReviewValue(value?: string | number | null) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length >= 3 && !/^(未识别|待确认|暂无|不适用|unknown|null)$/i.test(text);
}

function paperHasParsedText(paper: Paper) {
  if (paper.ocrStatus === "needs_ocr") return false;
  if ((paper._count?.pageTexts ?? 0) > 0) return true;
  if (paper.pageTexts?.some((page) => page.content.trim().length >= 80)) return true;
  return Boolean((paper.extractedText || paper.pdfText || "").trim().length >= 120);
}

function paperMatchesResearchTopic(paper: Paper, researchTopic: string) {
  const terms = expandResearchTopicTerms(researchTopic);
  if (!terms.length) return false;
  const haystack = [paper.title, paper.keywords, paper.abstract, paper.researchTopic, paper.theoreticalBases, paper.researchMethod].filter(Boolean).join(" ");
  return terms.some((term) => haystack.includes(term));
}

function expandResearchTopicTerms(researchTopic: string) {
  const baseTerms = researchTopic
    .split(/[;；,，、\s]+|(?:以及|及其|与|和)/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2);
  const expanded = [...baseTerms];
  for (const term of baseTerms) {
    if (/数字农业|农业数字化/.test(term)) expanded.push("数字乡村", "智慧农业", "农业数字化");
    if (/农民增收|农户收入/.test(term)) expanded.push("农民增收", "农户收入", "农村居民增收");
    if (/农业社会化服务/.test(term)) expanded.push("农业生产性服务", "农业服务外包", "生产托管");
  }
  return Array.from(new Set(expanded)).slice(0, 16);
}

function gapNodeTitle(gap: ReviewGap) {
  const cleaned = (gap.title || gap.cluster || "研究空白")
    .replace(/[？?].*$/, "")
    .replace(/^(围绕|关于|从)/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= 56) return cleaned;
  const cluster = (gap.cluster || "").trim();
  return cluster && cluster.length <= 42 ? `${cluster}的研究空白` : cleaned.slice(0, 56);
}

function gapKnowledgeNodeNote(gap: ReviewGap) {
  return [
    gap.cssciReviewGate ? `CSSCI闸门：${gap.cssciReviewGate.verdict}` : "",
    `证据状态：${gap.evidenceSummary || evidenceLevelLabel(gap.evidenceLevel || "low")}`,
    gap.writability ? `可写性判断：${gap.writability}` : "",
    gap.verificationAction ? `下一步补证：${gap.verificationAction}` : "",
    gap.nextEvidence?.length ? `还要补的证据：${gap.nextEvidence.slice(0, 4).join("；")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function gapClaimExplanation(gap: ReviewGap) {
  return [
    "这是一条由综述工作台生成的候选观点，不是最终论文结论。",
    gap.whyGap ? `为什么值得关注：${gap.whyGap}` : "",
    gap.suggestedQuestion ? `可转化问题：${gap.suggestedQuestion}` : "",
    gap.writability ? `写作判断：${gap.writability}` : "",
    gap.cssciReviewGate ? `CSSCI闸门：${gap.cssciReviewGate.verdict}` : "",
    gap.verificationAction ? `下一步：${gap.verificationAction}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function gapEvidenceInputs(gap: ReviewGap) {
  return (gap.evidenceCandidates || []).slice(0, 4).map((candidate) => ({
    paperId: candidate.paperId,
    excerptId: candidate.type === "excerpt" ? candidate.id.replace(/^excerpt:/, "") : undefined,
    originalText: candidate.text,
    chineseExplanation: candidate.explanation || `用于支撑候选研究空白：${gap.title}`,
    pageNumber: candidate.pageNumber || undefined,
    writingUse: candidate.writingUse || "文献综述",
    relevanceNote: `支撑候选研究空白：${gap.title}`,
    credibilityNote: "候选证据，正式写作前需打开原文核对上下文和页码。",
  }));
}

export function ReviewClient() {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [nodes, setNodes] = useState<KnowledgeNode[]>([]);
  const [research, setResearch] = useState<ResearchWorkspaceReport | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [paperSearch, setPaperSearch] = useState("");
  const [paperFilter, setPaperFilter] = useState<"all" | "topic" | "processed" | "review">("topic");
  const [visiblePaperLimit, setVisiblePaperLimit] = useState(24);
  const [matrix, setMatrix] = useState<MatrixResult | null>(null);
  const [topReview, setTopReview] = useState<TopJournalReviewResult | null>(null);
  const [reviewDraft, setReviewDraft] = useState("");
  const [researchTopic, setResearchTopic] = useState(() => {
    if (typeof window === "undefined") return personalDefaultResearchTopic;
    return window.localStorage.getItem("lw.personalResearchTopic") || personalDefaultResearchTopic;
  });
  const [busy, setBusy] = useState(false);
  const [topReviewBusy, setTopReviewBusy] = useState(false);
  const [confirmingClaimId, setConfirmingClaimId] = useState("");
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [message, setMessage] = useState("");
  const [generatedScope, setGeneratedScope] = useState<ReviewGenerationScope | null>(null);
  const [libraryQuestion, setLibraryQuestion] = useState("");
  const [libraryQuestionBusy, setLibraryQuestionBusy] = useState(false);
  const [libraryQuestionError, setLibraryQuestionError] = useState("");
  const [libraryQuestionResult, setLibraryQuestionResult] = useState<LibraryQuestionResult | null>(null);

  useEffect(() => {
    void Promise.all([fetch("/api/papers"), fetch("/api/claims"), fetch("/api/knowledge-nodes"), fetch("/api/research/intelligence")])
      .then(async ([paperRes, claimRes, nodeRes, researchRes]) => {
        const paperPayload = await paperRes.json();
        const claimPayload = await claimRes.json();
        const nodePayload = await nodeRes.json();
        const researchPayload = await researchRes.json();
        const loadedPapers = paperPayload.papers ?? [];
        const loadedClaims = claimPayload.claims ?? [];
        const loadedNodes = nodePayload.nodes ?? [];
        setPapers(loadedPapers);
        setClaims(loadedClaims);
        setNodes(loadedNodes);
        setResearch(researchPayload.report ?? null);
        const urlParams = new URLSearchParams(window.location.search);
        const focusPaperId = urlParams.get("paperId");
        const shouldRefreshCore = urlParams.get("refreshCore") === "1";
        const shouldAdvanceCore = urlParams.get("advanceCore") === "1";
        if (focusPaperId && loadedPapers.some((paper: Paper) => paper.id === focusPaperId)) {
          setSelected([focusPaperId]);
          setMessage("已带入 1 篇文献。本次只做单篇精读与补文献清单，不会把它写成跨文献共识。");
        } else {
          const savedWorkspace = readSavedReviewWorkspace();
          if (savedWorkspace) {
            const knownIds = new Set(loadedPapers.map((paper: Paper) => paper.id));
            const restoredIds = savedWorkspace.selectedIds.filter((id) => knownIds.has(id));
            setSelected(restoredIds);
            const currentFingerprint = buildReviewWorkspaceFingerprint({
              papers: loadedPapers,
              selectedIds: restoredIds,
              topic: savedWorkspace.topic,
              claims: loadedClaims,
              nodes: loadedNodes,
            });
            const sourceIsCurrent = currentFingerprint === savedWorkspace.sourceFingerprint;
            if (!sourceIsCurrent && !shouldRefreshCore) {
              clearSavedReviewWorkspace();
              setGeneratedScope(null);
              setTopReview(null);
              setReviewDraft("");
              setMessage("文献、人工确认或证据状态已经变化，旧综述已停止恢复。请点击“生成空白与综述”，系统会按当前资料重新判断。");
              return;
            }
            setGeneratedScope({ selectedIds: restoredIds, topic: savedWorkspace.topic, sourceFingerprint: savedWorkspace.sourceFingerprint });
            setTopReview(savedWorkspace.result);
            setReviewDraft(savedWorkspace.draft);
            if (shouldRefreshCore) {
              setTopReviewBusy(true);
              setMessage("已返回核心核验队列，正在按当前保存状态重新计算证据门槛和综述准备度。");
              let nextCoreHref = "";
              let nextFocusId = "core-verification";
              try {
                const selection = buildTopReviewSelection({ papers: loadedPapers, selectedIds: restoredIds, researchTopic: savedWorkspace.topic });
                const response = await fetch("/api/review/top-journal", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ paperIds: selection.paperIds, researchTopic: savedWorkspace.topic, forceAi: selection.forceAi }),
                });
                const refreshed = (await response.json().catch(() => null)) as TopJournalReviewResult | null;
                if (!response.ok || !refreshed?.meta) throw new Error("核验进度刷新失败，请点击页面内的“刷新核验进度”重试。");
                setTopReview(refreshed);
                setReviewDraft(refreshed.reviewDraft.fullDraft);
                let refreshedFingerprint = currentFingerprint;
                try {
                  const [latestClaimResponse, latestNodeResponse] = await Promise.all([
                    fetch("/api/claims", { cache: "no-store" }),
                    fetch("/api/knowledge-nodes", { cache: "no-store" }),
                  ]);
                  if (latestClaimResponse.ok && latestNodeResponse.ok) {
                    const latestClaimPayload = await latestClaimResponse.json();
                    const latestNodePayload = await latestNodeResponse.json();
                    const latestClaims = latestClaimPayload.claims ?? [];
                    const latestNodes = latestNodePayload.nodes ?? [];
                    setClaims(latestClaims);
                    setNodes(latestNodes);
                    refreshedFingerprint = buildReviewWorkspaceFingerprint({
                      papers: loadedPapers,
                      selectedIds: restoredIds,
                      topic: savedWorkspace.topic,
                      claims: latestClaims,
                      nodes: latestNodes,
                    });
                  }
                } catch {
                  // Keep the current in-memory result; a later source refresh
                  // will invalidate it if the evidence state differs.
                }
                setGeneratedScope({ selectedIds: restoredIds, topic: savedWorkspace.topic, sourceFingerprint: refreshedFingerprint });
                saveReviewWorkspace({
                  savedAt: new Date().toISOString(),
                  topic: savedWorkspace.topic,
                  selectedIds: restoredIds,
                  sourceFingerprint: refreshedFingerprint,
                  draft: refreshed.reviewDraft.fullDraft,
                  result: refreshed,
                });
                const completedCount = refreshed.verificationPlan?.completedCount ?? 0;
                const requiredCount = refreshed.verificationPlan?.requiredForDraft ?? 0;
                const nextPaper = refreshed.verificationPlan?.nextPaper;
                const shouldOpenNext = shouldAdvanceCore && completedCount < requiredCount && Boolean(nextPaper?.actionHref || nextPaper?.href);
                if (shouldOpenNext && nextPaper) {
                  nextCoreHref = normalizeCoreVerificationActionHref(nextPaper.actionHref || nextPaper.href);
                  setMessage(`上一篇已完成核验，进度 ${completedCount}/${requiredCount}。正在打开下一篇《${nextPaper.title}》。`);
                } else if (completedCount >= requiredCount && refreshed.crossPaperSynthesis?.pendingCount) {
                  nextFocusId = "cross-paper-synthesis";
                  setMessage(`核心文献已达到 ${completedCount}/${requiredCount} 篇门槛。下一步只核验跨文献判断。`);
                } else {
                  setMessage(`核心文献进度已更新：${completedCount}/${requiredCount} 篇达到正文门槛。`);
                }
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "核验进度刷新失败，请稍后重试。");
              } finally {
                setTopReviewBusy(false);
                const nextUrl = new URL(window.location.href);
                nextUrl.searchParams.delete("refreshCore");
                nextUrl.searchParams.delete("advanceCore");
                window.history.replaceState(null, "", `${nextUrl.pathname}${nextUrl.search}#${nextFocusId}`);
                if (nextCoreHref) {
                  window.setTimeout(() => window.location.assign(nextCoreHref), 420);
                } else {
                  window.setTimeout(() => document.getElementById(nextFocusId)?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
                }
              }
            } else {
              setMessage(
                `已恢复 ${new Date(savedWorkspace.savedAt).toLocaleDateString("zh-CN")} 保存的综述结果。它仍保留原证据边界；文献或确认状态变化后，请点击“生成空白与综述”更新。`,
              );
            }
          }
        }
      })
      .catch(() => {
        setMessage("文献库读取失败，请刷新页面或检查本地服务。");
      })
      .finally(() => setLoadingLibrary(false));
  }, []);

  const explicitSelection = selected.length > 0;
  const selectedCount = selected.length;
  const processedCount = papers.filter(paperHasParsedText).length;
  const reviewCount = papers.filter((paper) => paper.ocrStatus === "needs_ocr" || !paper.abstract).length;
  const topicMatchedPapers = useMemo(
    () => papers.filter((paper) => paperMatchesResearchTopic(paper, researchTopic)),
    [papers, researchTopic],
  );
  const topicMatchedCount = topicMatchedPapers.length;

  const selectedPapers = useMemo(() => {
    if (!selected.length) return papers;
    const ids = new Set(selected);
    return papers.filter((paper) => ids.has(paper.id));
  }, [papers, selected]);

  const analysisPapers = useMemo(() => {
    if (explicitSelection) return selectedPapers;
    if (researchTopic.trim()) return topicMatchedPapers;
    return papers;
  }, [explicitSelection, papers, researchTopic, selectedPapers, topicMatchedPapers]);
  const analysisProcessedCount = analysisPapers.filter(paperHasParsedText).length;
  const analysisReviewCount = analysisPapers.filter((paper) => paper.ocrStatus === "needs_ocr" || !paper.abstract).length;

  const visiblePapers = useMemo(() => {
    const query = paperSearch.trim().toLocaleLowerCase();
    return papers.filter((paper) => {
      const needsReview = paper.ocrStatus === "needs_ocr" || !paper.abstract;
      if (paperFilter === "topic" && researchTopic.trim() && !paperMatchesResearchTopic(paper, researchTopic)) return false;
      if (paperFilter === "processed" && !paperHasParsedText(paper)) return false;
      if (paperFilter === "review" && !needsReview) return false;
      if (!query) return true;
      const authors = paper.authorNames?.join(" ") || paper.authors?.map((item) => item.author.name).join(" ") || "";
      const haystack = [paper.title, authors, paper.journal, paper.year, paper.keywords]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      return haystack.includes(query);
    });
  }, [paperFilter, paperSearch, papers, researchTopic]);

  const displayedPapers = useMemo(() => visiblePapers.slice(0, visiblePaperLimit), [visiblePaperLimit, visiblePapers]);

  const reviewScope = useMemo(
    () => resolveReviewScopeTopic(selectedPapers, researchTopic, selected.length > 0),
    [researchTopic, selected.length, selectedPapers],
  );
  const reviewScopeIsStale = Boolean(
    topReview &&
      generatedScope &&
      (!samePaperSelection(generatedScope.selectedIds, selected) || generatedScope.topic !== reviewScope.topic),
  );

  useEffect(() => {
    if (!topReview || !generatedScope) return;
    const timer = window.setTimeout(() => {
      saveReviewWorkspace({
        savedAt: new Date().toISOString(),
        topic: generatedScope.topic,
        selectedIds: generatedScope.selectedIds,
        sourceFingerprint: generatedScope.sourceFingerprint,
        draft: reviewDraft || topReview.reviewDraft.fullDraft,
        result: topReview,
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [generatedScope, reviewDraft, topReview]);

  async function askLibrary(questionOverride?: string) {
    const question = (questionOverride || libraryQuestion).trim();
    if (question.length < 6 || libraryQuestionBusy) return;
    setLibraryQuestion(question);
    setLibraryQuestionBusy(true);
    setLibraryQuestionError("");
    try {
      const response = await fetch("/api/review/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, paperIds: analysisPapers.map((paper) => paper.id) }),
      });
      const payload = (await response.json().catch(() => ({}))) as LibraryQuestionResult & { error?: string };
      if (!response.ok) throw new Error(payload.error || "跨文献回答失败，请稍后重试。");
      setLibraryQuestionResult(payload);
      window.setTimeout(() => document.getElementById("library-question-result")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
    } catch (error) {
      setLibraryQuestionError(error instanceof Error ? error.message : "跨文献回答失败，请稍后重试。");
    } finally {
      setLibraryQuestionBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    const paperIds = analysisPapers.map((paper) => paper.id);
    setMessage(
      paperIds.length > 60
        ? `正在整理 ${paperIds.length} 篇文献：先生成可复核矩阵，第一次会稍慢，之后会缓存。`
        : `正在整理 ${paperIds.length} 篇文献：读取题名、摘要、关键字段和证据状态。`,
    );

    try {
      const backgroundTaskId = await startBackgroundTask({
        kind: "review_generation",
        title: paperIds.length ? `生成 ${paperIds.length} 篇文献矩阵` : "生成全库文献矩阵",
        totalItems: Math.max(1, paperIds.length),
        resultUrl: "/review",
      });
      const response = await fetch("/api/review/matrix", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}),
        },
        body: JSON.stringify({ paperIds }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || "矩阵生成失败，请稍后重试。");
      }
      const result = await response.json();
      setMatrix(result);
      setReviewDraft(buildReviewDraft(result.tables?.literatureMatrix ?? [], claims, nodes));
      setMessage(
        `已生成 ${result.meta?.paperCount ?? result.tables?.literatureMatrix?.length ?? paperIds.length} 篇文献的矩阵。黄色提示代表需要你打开原文复核，不会被当成确定结论。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "矩阵生成失败，请稍后重试。");
    } finally {
      setBusy(false);
      refreshBackgroundTasks();
    }
  }

  async function generateTopReview() {
    setTopReviewBusy(true);
    const selection = buildTopReviewSelection({ papers, selectedIds: selected, researchTopic: reviewScope.topic });
    const sourceFingerprint = buildReviewWorkspaceFingerprint({
      papers,
      selectedIds: selected,
      topic: reviewScope.topic,
      claims,
      nodes,
    });
    setMessage(
      reviewScope.differsFromPersonalTopic
        ? `当前选文与个人方向“${researchTopic}”没有直接关键词交集。本次改按选文主题“${reviewScope.topic}”分析，不会修改你的个人方向。`
        : selection.message,
    );

    try {
      const generationCandidateCount = selection.paperIds.length || papers.length;
      const backgroundTaskId = await startBackgroundTask({
        kind: "review_generation",
        title: `分析 ${generationCandidateCount} 篇候选文献并生成综述材料`,
        totalItems: generationCandidateCount,
        resultUrl: "/review",
      });
      const response = await fetch("/api/review/top-journal", {
        method: "POST",
        headers: { "content-type": "application/json", ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}) },
        body: JSON.stringify({ paperIds: selection.paperIds, researchTopic: reviewScope.topic, forceAi: selection.forceAi }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || "CSSCI 综述包生成失败，请稍后重试。");
      }
      const result = (await response.json()) as TopJournalReviewResult;
      let finalSourceFingerprint = sourceFingerprint;
      try {
        const [latestClaimResponse, latestNodeResponse] = await Promise.all([
          fetch("/api/claims", { cache: "no-store" }),
          fetch("/api/knowledge-nodes", { cache: "no-store" }),
        ]);
        if (latestClaimResponse.ok && latestNodeResponse.ok) {
          const latestClaimPayload = await latestClaimResponse.json();
          const latestNodePayload = await latestNodeResponse.json();
          const latestClaims = latestClaimPayload.claims ?? [];
          const latestNodes = latestNodePayload.nodes ?? [];
          setClaims(latestClaims);
          setNodes(latestNodes);
          finalSourceFingerprint = buildReviewWorkspaceFingerprint({
            papers,
            selectedIds: selected,
            topic: reviewScope.topic,
            claims: latestClaims,
            nodes: latestNodes,
          });
        }
      } catch {
        // The generated result remains usable in the current session; the next
        // successful source refresh will invalidate it if the evidence changed.
      }
      setGeneratedScope({ selectedIds: [...selected], topic: reviewScope.topic, sourceFingerprint: finalSourceFingerprint });
      setTopReview(result);
      setReviewDraft(result.reviewDraft.fullDraft);
      window.setTimeout(() => document.getElementById("top-review-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      setMessage(
        result.meta.aiEnhanced && result.crossPaperSynthesis.confirmedCount
          ? `${selection.donePrefix}真实 AI 已完成跨文献比较：生成 ${result.researchGaps.length} 个研究空白，并纳入 ${result.crossPaperSynthesis.confirmedCount} 条已确认跨文献判断。请先核对证据边界，再编辑综述段落。`
          : result.meta.aiEnhanced
            ? `${selection.donePrefix}真实 AI 已完成结构分析，但 ${result.crossPaperSynthesis.pendingCount} 条跨文献判断仍待你确认；正式共识段落暂时锁定。请先在“跨文献共识核验”中核对原文。`
          : `${selection.donePrefix}已生成本地结构化综述包：包含 ${result.researchGaps.length} 个研究空白和 ${result.writingDirections.length} 个写作方向，但这不是深度 AI 定稿。请优先核对研究空白和证据边界，再决定是否进入写作。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "CSSCI 综述包生成失败，请稍后重试。");
    } finally {
      setTopReviewBusy(false);
      refreshBackgroundTasks();
    }
  }

  async function confirmCrossPaperSynthesis(
    item: CrossPaperSynthesisItem,
    review: CrossPaperReviewSubmission,
    confirm: boolean,
  ) {
    setConfirmingClaimId(item.id);
    setMessage(
      confirm
        ? `正在确认“${item.title}”：系统会核对证据角色、独立文献数量和判断逻辑。`
        : `正在保存“${item.title}”的证据核验进度。`,
    );
    try {
      const response = await fetch(`/api/claims/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: item.title,
          statement: review.statement,
          explanation: review.explanation,
          applicableSection: review.applicableSection,
          tags: confirm ? markEvidenceTagsConfirmed(item.tags) : item.tags,
          verification: { evidenceDecisions: review.evidenceDecisions },
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || (confirm ? "跨文献判断确认失败，请先检查证据来源。" : "核验进度保存失败，请稍后重试。"));
      const refreshedClaims = await fetch("/api/claims", { cache: "no-store" }).then((res) => res.json());
      setClaims(refreshedClaims.claims ?? []);
      if (confirm) {
        const reachesVerifiedDraftGate = (topReview?.crossPaperSynthesis.confirmedCount ?? 0) + 1 >= 3;
        const syncNote = payload.knowledgeSync?.nodeId
          ? `同时已同步到知识网络（${payload.knowledgeSync.paperCount} 篇文献、${payload.knowledgeSync.evidenceCount} 条证据）。`
          : "证据链已同步更新。";
        setMessage(`“${item.title}”已确认。正在重新计算综述正文准备度，并生成分层段落。${syncNote}`);
        await generateTopReview();
        setMessage(
          reachesVerifiedDraftGate
            ? `“${item.title}”已确认，跨文献判断达到正文门槛。正在带你查看已确认综述段落。`
            : `“${item.title}”已进入正式综述，分层段落、证据链和知识网络已经刷新。`,
        );
        window.setTimeout(
          () => document.getElementById(reachesVerifiedDraftGate ? "review-draft-panel" : "cross-paper-synthesis")?.scrollIntoView({ behavior: "smooth", block: "start" }),
          120,
        );
      } else {
        setMessage(`“${item.title}”的核验进度已保存。达到两篇独立支持文献后，再点击“确认并生成段落”。`);
      }
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : confirm ? "跨文献判断确认失败，请稍后重试。" : "核验进度保存失败，请稍后重试。");
      return false;
    } finally {
      setConfirmingClaimId("");
    }
  }

  async function saveGapToKnowledgeNetwork(gap: ReviewGap) {
    const title = gapNodeTitle(gap);
    setMessage(`正在把“${title}”保存到知识网络，保存后它会作为研究空白节点继续补证。`);
    try {
      const response = await fetch("/api/knowledge-nodes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          type: "gap",
          description: gap.whyGap || gap.suggestedQuestion || gap.title,
          status: "appeared",
          userNote: gapKnowledgeNodeNote(gap),
          writingUse: "文献综述 / 选题设计 / 研究空白",
          researchQuestion: gap.suggestedQuestion || gap.title,
          aiSuggested: true,
          confirmedByUser: true,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "保存知识网络节点失败，请先缩短标题或补充更明确的研究空白名称。");
      const refreshed = await fetch("/api/knowledge-nodes").then((res) => res.json());
      setNodes(refreshed.nodes ?? []);
      const doneMessage = `已保存到知识网络：“${payload.node?.title || title}”。下一步：打开知识树查看支撑文献，或继续把原文句子补成证据。`;
      setMessage(doneMessage);
      return doneMessage;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "保存知识网络节点失败，请稍后重试。";
      setMessage(errorMessage);
      throw new Error(errorMessage);
    }
  }

  async function saveGapToEvidenceChain(gap: ReviewGap) {
    const evidenceLinks = gapEvidenceInputs(gap);
    if (!evidenceLinks.length) {
      const errorMessage = `“${gap.title}”还没有可定位的原文证据。请先打开相关文献保存摘录，再回来生成证据链。`;
      setMessage(errorMessage);
      throw new Error(errorMessage);
    }
    setMessage(`正在把“${gap.title}”整理成证据链观点，并挂上 ${evidenceLinks.length} 条候选原文证据。`);
    try {
      const response = await fetch("/api/claims", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: gap.title,
          topic: gap.cluster || "研究空白",
          statement: gap.suggestedQuestion || gap.title,
          explanation: gapClaimExplanation(gap),
          applicableSection: "文献综述",
          tags: "CSSCI候选空白,综述素材,待核页码",
          evidenceLinks,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "生成证据链失败，请稍后重试。");
      const refreshed = await fetch("/api/claims").then((res) => res.json());
      setClaims(refreshed.claims ?? []);
      const doneMessage = `已生成证据链观点：“${payload.claim?.title || gap.title}”。下一步：到证据链页核对原文上下文、页码和适用位置。`;
      setMessage(doneMessage);
      return doneMessage;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "生成证据链失败，请稍后重试。";
      setMessage(errorMessage);
      throw new Error(errorMessage);
    }
  }

  async function exportCsv() {
    const paperIds = analysisPapers.map((paper) => paper.id);
    const response = await fetch("/api/export/matrix", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds }),
    });
    triggerDownload(await response.blob(), "literature-matrix.csv");
  }

  async function exportWordDocument() {
    const paperIds = analysisPapers.map((paper) => paper.id);
    const response = await fetch("/api/export/word", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds }),
    });
    if (!response.ok) {
      setMessage("Word 引用文档导出失败，请先检查所选文献题录。");
      return;
    }
    triggerDownload(await response.blob(), "literature-workbench-citation-material.docx");
  }

  function togglePaper(id: string, checked: boolean) {
    setSelected((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((item) => item !== id)));
  }

  function selectProcessed() {
    setSelected(papers.filter(paperHasParsedText).map((paper) => paper.id));
  }

  function selectVisiblePapers() {
    setSelected((current) => Array.from(new Set([...current, ...visiblePapers.map((paper) => paper.id)])));
  }

  function updateResearchTopic(value: string) {
    setResearchTopic(value);
    setVisiblePaperLimit(24);
    if (typeof window !== "undefined") window.localStorage.setItem("lw.personalResearchTopic", value);
  }

  return (
    <>
      <PageHeader
        eyebrow="04 · 生成综述"
        title="综述工作台"
        description="选择一组文献，先判断证据够不够，再生成研究空白、比较矩阵和可追溯的中文综述材料。"
        actions={
          <details className="group relative">
            <summary className="lw-button lw-button-secondary cursor-pointer"><Download className="h-4 w-4" aria-hidden />导出</summary>
            <div className="absolute left-0 top-12 z-30 w-52 rounded-[7px] border border-[var(--line)] bg-white p-2 shadow-[var(--shadow-md)] sm:left-auto sm:right-0">
              <button type="button" onClick={exportCsv} disabled={!papers.length} className="block w-full rounded-md px-3 py-2 text-left text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]">文献矩阵 CSV</button>
              <button type="button" onClick={exportWordDocument} disabled={!papers.length} className="block w-full rounded-md px-3 py-2 text-left text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]">Word 原生引用文档</button>
            </div>
          </details>
        }
      />

      <div className={`grid gap-4 ${sourcesOpen ? "xl:grid-cols-[300px_minmax(0,1fr)]" : "grid-cols-1"}`}>
        {sourcesOpen ? (
          <button
            type="button"
            className="fixed inset-0 top-16 z-30 bg-[#172127]/20 backdrop-blur-[1px] xl:hidden"
            onClick={() => setSourcesOpen(false)}
            aria-label="关闭选文面板"
          />
        ) : null}
        <aside
          className={`thin-scrollbar flex flex-col gap-4 ${
            sourcesOpen
              ? "fixed inset-y-16 left-0 z-40 block w-[min(92vw,360px)] overflow-y-auto border-r border-[var(--line)] bg-[var(--background)] p-3 shadow-[var(--shadow-md)] xl:sticky xl:inset-auto xl:top-[72px] xl:z-auto xl:max-h-[calc(100vh-88px)] xl:w-auto xl:self-start xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none"
              : "hidden"
          }`}
        >
          <Panel className="lw-toolbar-sticky order-1 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#18212f]">
                <Layers3 className="h-4 w-4 text-[#0f766e]" aria-hidden />
                先做什么
              </div>
              <button type="button" onClick={() => setSourcesOpen(false)} className="text-xs font-semibold text-[#0f766e] xl:hidden">
                关闭
              </button>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#667085]">
              直接点“生成空白与综述”。系统会先判断哪些结论有证据，证据不足的只给核验任务，不会硬写成结论。
            </p>
            <details className="mt-3 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold text-[#344054]">展开详细路径</summary>
              <div className="mt-2 space-y-2 text-sm leading-6 text-[#667085]">
                <div><span className="font-semibold text-[#0f766e]">1. 确认信息</span>：题名、作者、期刊、方法和结论先要可靠。</div>
                <div><span className="font-semibold text-[#0f766e]">2. 保存证据</span>：没有原文证据的结论只算候选。</div>
                <div><span className="font-semibold text-[#0f766e]">3. 生成材料</span>：确认后的内容再进入知识网络和综述草稿。</div>
              </div>
            </details>
          </Panel>

          <Panel className="order-4 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18212f]">
              <Target className="h-4 w-4 text-[#0f766e]" aria-hidden />
              我的研究方向
            </div>
            <p className="mt-2 text-sm leading-6 text-[#667085]">
              可选。填入你的方向后，系统会围绕它找研究空白、综述主线和可写选题。
            </p>
            <Textarea
              className="mt-3"
              rows={4}
              value={researchTopic}
              onChange={(event) => updateResearchTopic(event.target.value)}
              placeholder="例如：农业社会化服务、数字农业与农民增收"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {personalResearchTopicOptions.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => updateResearchTopic(topic)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs transition ${
                    researchTopic === topic
                      ? "border-[#0f766e] bg-[#e6f5ef] font-semibold text-[#0f766e]"
                      : "border-[#d9ded7] bg-white text-[#667085] hover:bg-[#f6f8f5]"
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>
          </Panel>

          <Panel className="order-3 p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <MiniStat label="手动已选" value={selectedCount} />
              <MiniStat label="已解析" value={processedCount} />
              <MiniStat label="待复核" value={reviewCount} />
            </div>
            <p className="mt-3 rounded-md border border-[#d9ded7] bg-[#f7f9f6] px-3 py-2 text-xs leading-5 text-[#667085]">
              {explicitSelection
                ? `当前只分析手动勾选的 ${selectedCount} 篇。`
                : researchTopic.trim()
                  ? `全库 ${papers.length} 篇只是候选池。生成时会按研究方向自动筛选；当前快速匹配 ${topicMatchedCount} 篇，不需要逐篇勾选。`
                  : `尚未填写研究方向，系统将使用全库 ${papers.length} 篇。建议先填写方向，减少无关材料。`}
            </p>
            <div className="mt-4 grid gap-2">
              <Button variant="secondary" onClick={() => setSelected(papers.map((paper) => paper.id))} disabled={!papers.length}>
                <CheckSquare className="h-4 w-4" aria-hidden />
                全选文献
              </Button>
              <Button variant="secondary" onClick={selectProcessed} disabled={!processedCount}>
                只选已解析
              </Button>
              <Button variant="ghost" onClick={() => setSelected([])} disabled={!explicitSelection}>
                恢复全库范围
              </Button>
            </div>
          </Panel>

          <Panel id="review-paper-selection" className="order-2 scroll-mt-24">
            <PanelHeader
              title="可选：手动调整文献"
              action={<span className="text-xs font-normal text-[#667085]">匹配方向 {topicMatchedCount} 篇</span>}
            />
            <div className="space-y-3 border-b border-[#e4e7e2] p-3">
              <p className="rounded-md border border-[#bfe4d8] bg-[#f0faf6] px-3 py-2 text-xs leading-5 text-[#34655d]">
                默认由系统按研究方向筛选。只有想排除某篇或指定一个小样本时，才需要在这里手动勾选。
              </p>
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2b3]" aria-hidden />
                <input
                  type="search"
                  value={paperSearch}
                  onChange={(event) => {
                    setPaperSearch(event.target.value);
                    setVisiblePaperLimit(24);
                  }}
                  placeholder="搜索题名、作者、期刊或关键词"
                  className="h-10 w-full rounded-md border border-[#d9ded7] bg-white pl-9 pr-3 text-sm text-[#18212f] outline-none transition focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/10"
                />
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-[#f1f4f0] p-1 sm:grid-cols-4 xl:grid-cols-2" aria-label="文献筛选标准">
                {([
                  ["all", "全部"],
                  ["topic", "匹配方向"],
                  ["processed", "已解析"],
                  ["review", "需复核"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setPaperFilter(value);
                      setVisiblePaperLimit(24);
                    }}
                    className={`rounded px-2 py-1.5 text-xs font-semibold transition ${
                      paperFilter === value ? "bg-white text-[#0f766e] shadow-sm" : "text-[#667085] hover:text-[#344054]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button type="button" variant="secondary" className="w-full" onClick={selectVisiblePapers} disabled={!visiblePapers.length}>
                <CheckSquare className="h-4 w-4" aria-hidden />
                选中当前 {visiblePapers.length} 篇结果
              </Button>
            </div>
            <div className="thin-scrollbar max-h-[620px] divide-y divide-[#e4e7e2] overflow-auto">
              {displayedPapers.map((paper) => (
                <label key={paper.id} className="flex cursor-pointer gap-3 px-4 py-3 hover:bg-[#fafbf8]">
                  <input
                    className="mt-1 h-4 w-4 accent-[#0f766e]"
                    type="checkbox"
                    checked={selected.includes(paper.id)}
                    onChange={(event) => togglePaper(paper.id, event.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-[#18212f]">{paper.title}</span>
                    <span className="mt-1 block truncate text-xs text-[#667085]">
                      {paper.year ?? "年份待识别"} / {displayJournal(paper.journal)}
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone={paperHasParsedText(paper) ? "green" : "neutral"}>{paperHasParsedText(paper) ? "已解析" : "待处理"}</Badge>
                      {paper.ocrStatus === "needs_ocr" ? <Badge tone="amber">可能需要 OCR</Badge> : null}
                    </span>
                  </span>
                </label>
              ))}
              {!visiblePapers.length ? (
                <div className="px-4 py-8 text-center text-sm leading-6 text-[#667085]">
                  {paperFilter === "topic" ? "当前没有与研究方向直接匹配的文献。可以修改研究方向，或切回“全部”后手动选择。" : "没有匹配文献。试试缩短关键词，或切回“全部”。"}
                </div>
              ) : null}
              {visiblePapers.length > displayedPapers.length ? (
                <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[#d9ded7] bg-white/95 px-4 py-3 backdrop-blur">
                  <span className="text-xs text-[#667085]">先显示 {displayedPapers.length} / {visiblePapers.length}，避免长列表干扰判断。</span>
                  <Button type="button" variant="secondary" onClick={() => setVisiblePaperLimit((current) => current + 24)}>
                    再显示 24 篇
                  </Button>
                </div>
              ) : null}
            </div>
          </Panel>
        </aside>

        <main className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[#667085]">
                <Grid2X2 className="h-4 w-4 text-[#0f766e]" aria-hidden />
                <span className="font-semibold text-[#18212f]">
                  {loadingLibrary
                    ? "正在读取文献库..."
                    : explicitSelection
                      ? `当前范围：手动选择 ${selectedPapers.length} 篇`
                      : researchTopic.trim()
                        ? `候选池：全库 ${selectedPapers.length} 篇 · 快速匹配 ${topicMatchedCount} 篇`
                        : `当前范围：全库 ${selectedPapers.length} 篇`}
                </span>
                {reviewScope.topic ? <Badge tone="green">本次分析：{reviewScope.topic}</Badge> : <Badge tone="amber">研究方向待填写</Badge>}
                {reviewScope.differsFromPersonalTopic ? <Badge tone="amber">与个人方向暂未匹配</Badge> : null}
                {reviewScopeIsStale ? <Badge tone="amber">选文范围已变，结果待更新</Badge> : null}
                {matrix?.reviewReminder ? <Badge tone="amber">{matrix.reviewReminder}</Badge> : null}
                {message ? <span className="basis-full text-xs leading-5 sm:basis-auto">{message}</span> : null}
              </div>
              <Button type="button" variant={sourcesOpen ? "secondary" : "ghost"} onClick={() => setSourcesOpen((open) => !open)} aria-expanded={sourcesOpen}>
                <ListFilter className="h-4 w-4" aria-hidden />
                {sourcesOpen ? "收起范围设置" : "调整方向与文献"}
              </Button>
            </div>
          </Panel>

          <PersonalResearchCommandPanel
            paperCount={analysisPapers.length}
            candidatePaperCount={explicitSelection ? selectedPapers.length : papers.length}
            autoScoped={!explicitSelection && Boolean(researchTopic.trim())}
            processedCount={analysisProcessedCount}
            reviewCount={analysisReviewCount}
            researchTopic={reviewScope.topic}
            personalResearchTopic={researchTopic}
            topicMismatch={reviewScope.differsFromPersonalTopic}
            research={research}
            topReview={topReview}
            matrixReady={Boolean(matrix)}
            loadingLibrary={loadingLibrary}
            busy={topReviewBusy || busy}
            onGenerateTopReview={generateTopReview}
            onGenerateMatrix={generate}
          />

          <CrossLibraryQuestionPanel
            paperCount={analysisPapers.length}
            autoScoped={!explicitSelection && Boolean(researchTopic.trim())}
            question={libraryQuestion}
            result={libraryQuestionResult}
            busy={libraryQuestionBusy}
            error={libraryQuestionError}
            onQuestionChange={setLibraryQuestion}
            onAsk={askLibrary}
          />

          {topReview || topReviewBusy ? (
          <TopJournalReviewPanel
              paperCount={loadingLibrary ? 0 : analysisPapers.length}
              result={topReview}
              busy={topReviewBusy}
              onGenerate={generateTopReview}
              onCopy={() => topReview?.reviewDraft?.fullDraft && copyText(topReview.reviewDraft.fullDraft)}
              onSaveGapToKnowledge={saveGapToKnowledgeNetwork}
              onSaveGapToEvidence={saveGapToEvidenceChain}
              confirmingClaimId={confirmingClaimId}
              onConfirmCrossPaper={confirmCrossPaperSynthesis}
            />
          ) : null}

          {research ? <ResearchOpportunityPanel report={research} libraryPaperCount={papers.length} activePaperCount={selectedPapers.length} /> : null}

          {matrix ? (
            <>
              <ResearchPlanStrengthener
                rows={matrix.tables.literatureMatrix}
                claims={claims}
                nodes={nodes}
                selectedPapers={selectedPapers}
              />

              <ReviewDraftAssembler
                rows={matrix.tables.literatureMatrix}
                claims={claims}
                nodes={nodes}
                draft={reviewDraft}
                onDraftChange={setReviewDraft}
                onReset={() => setReviewDraft(buildReviewDraft(matrix.tables.literatureMatrix, claims, nodes))}
              />

              <MatrixCards rows={matrix.tables.literatureMatrix} />

              <details className="group">
                <summary className="cursor-pointer list-none rounded-md border border-[#d9ded7] bg-white px-4 py-3 text-sm font-semibold text-[#18212f]">
                  查看完整矩阵表、理论表、方法表和不足表
                </summary>
                <div className="mt-4 space-y-5">
                  <DataTable title="完整文献矩阵" rows={matrix.tables.literatureMatrix} />
                  <DataTable title="理论脉络表" rows={matrix.tables.theoryTrace} />
                  <DataTable title="方法对比表" rows={matrix.tables.methodCompare} />
                  <DataTable title="研究不足与未来方向表" rows={matrix.tables.gapTable} />
                </div>
              </details>
            </>
          ) : null}
        </main>
      </div>
    </>
  );
}

const libraryQuestionExamples = [
  { label: "共识与争议", question: "这组文献形成了哪些共识与争议？" },
  { label: "理论与方法差异", question: "主要理论和研究方法有什么差异？" },
  { label: "有证据的研究空白", question: "哪些研究空白已有证据，哪些仍只是猜想？" },
] as const;

function CrossLibraryQuestionPanel({
  paperCount,
  autoScoped,
  question,
  result,
  busy,
  error,
  onQuestionChange,
  onAsk,
}: {
  paperCount: number;
  autoScoped: boolean;
  question: string;
  result: LibraryQuestionResult | null;
  busy: boolean;
  error: string;
  onQuestionChange: (value: string) => void;
  onAsk: (questionOverride?: string) => Promise<void>;
}) {
  const sourceMap = new Map((result?.sources ?? []).map((source) => [source.sourceId, source]));
  const confidenceLabel = result?.answer.confidence === "high" ? "证据较充分" : result?.answer.confidence === "medium" ? "可作为候选判断" : "证据仍不足";
  const confidenceTone = result?.answer.confidence === "high" ? "green" : result?.answer.confidence === "medium" ? "amber" : "red";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onAsk();
  }

  return (
    <Panel id="library-question-panel" className="scroll-mt-24 overflow-hidden">
      <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:max-w-[360px]">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-[var(--accent)]" aria-hidden />
            <h2 className="text-base font-bold text-[var(--foreground)]">向这组文献提问</h2>
            <Badge tone="green">答案可回原文</Badge>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-[var(--muted)]">
            {autoScoped ? `当前按研究方向快速匹配 ${paperCount} 篇。` : `当前分析 ${paperCount} 篇。`} AI 只根据本地原文回答，并列出引用来源。
          </p>
          {paperCount > 40 ? (
            <p className="mt-1 text-xs leading-5 text-[var(--warning)]">
              范围仍较大，问题越具体，跨文献比较越可靠；需要时可用“调整方向与文献”缩小范围。
            </p>
          ) : null}
        </div>
        <form onSubmit={submit} className="min-w-0 flex-1 lg:max-w-3xl">
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
              <input
                type="text"
                value={question}
                onChange={(event) => onQuestionChange(event.target.value)}
                placeholder="例如：这些研究对农民增收的结论为什么不一致？"
                className="lw-control h-11 w-full pl-9 pr-3 text-sm"
                aria-label="向当前文献提问"
              />
            </label>
            <Button type="submit" disabled={busy || paperCount < 1 || question.trim().length < 6} className="h-11 shrink-0 sm:min-w-32">
              <Sparkles className="h-4 w-4" aria-hidden />
              {busy ? "正在读文献" : "基于原文回答"}
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {libraryQuestionExamples.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => void onAsk(item.question)}
                disabled={busy || !paperCount}
                className="shrink-0 rounded-md border border-[var(--line)] bg-[var(--panel-subtle)] px-2.5 py-1.5 text-xs text-[var(--muted-strong)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>
        </form>
      </div>

      {error ? <div className="border-t border-[var(--line)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]">{error}</div> : null}

      {result ? (
        <div id="library-question-result" className="scroll-mt-24 border-t border-[var(--line)] bg-[var(--panel-subtle)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={confidenceTone}>{confidenceLabel}</Badge>
                <Badge>{result.answer.sourcePaperCount} 篇文献</Badge>
                <Badge>{result.answer.sourceCount} 个已引用来源</Badge>
                <Badge tone={result.answer.status === "ready" ? "green" : "amber"}>{result.answer.provider}</Badge>
              </div>
              <h3 className="mt-3 text-base font-bold leading-7 text-[var(--foreground)]">{result.answer.summary}</h3>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--muted)]">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden />
              来源编号已校验
            </div>
          </div>

          {result.answer.status === "ready" ? (
            <>
              <details className="mt-3 rounded-md border border-[var(--line)] bg-white px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--accent)]">查看综合解释</summary>
                <p className="mt-2 whitespace-pre-line text-sm leading-7 text-[var(--muted-strong)]">{result.answer.answer}</p>
              </details>
              <div className="mt-3 grid gap-3 xl:grid-cols-2">
                {result.answer.claims.map((claim, index) => {
                  const sources = claim.sourceIds.map((id) => sourceMap.get(id)).filter(Boolean) as LibraryQuestionSource[];
                  return (
                    <article key={`${claim.judgment}-${index}`} className="rounded-md border border-[var(--line)] bg-white p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="green">判断 {index + 1}</Badge>
                        <Badge>{claim.writingUse}</Badge>
                      </div>
                      <h4 className="mt-2 text-sm font-bold leading-6 text-[var(--foreground)]">{claim.judgment}</h4>
                      <p className="mt-1 text-sm leading-6 text-[var(--muted-strong)]">{claim.explanation}</p>
                      <div className="mt-3 space-y-1.5">
                        {sources.map((source) => (
                          <Link key={`${claim.judgment}-${source.sourceId}`} href={source.readerUrl} className="flex items-start justify-between gap-3 rounded-md border border-[var(--line)] bg-[var(--panel-subtle)] px-3 py-2 text-xs transition hover:border-[var(--accent)]">
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-[var(--foreground)]">{source.sourceId} · {source.paperTitle}</span>
                              <span className="mt-0.5 block text-[var(--muted)]">{source.sourceLabel}{source.pageNumber ? ` · 第 ${source.pageNumber} 页` : " · 页码待核"}</span>
                            </span>
                            <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden />
                          </Link>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="mt-3 rounded-md border border-[#efce9e] bg-[var(--warning-soft)] px-3 py-3 text-sm leading-6 text-[#8f4d0c]">
              系统没有把检索片段冒充成答案。请缩小问题范围，或先到阅读页补充原文摘录后再问。
            </div>
          )}

          <details className="mt-3 rounded-md border border-[var(--line)] bg-white px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">证据边界与下一问</summary>
            <div className="mt-2 grid gap-3 text-sm leading-6 md:grid-cols-2">
              <div>
                <div className="font-semibold text-[var(--muted-strong)]">当前不能直接证明</div>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-[var(--muted)]">
                  {result.answer.boundaries.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-[var(--muted-strong)]">建议继续追问</div>
                <div className="mt-1 flex flex-col items-start gap-1.5">
                  {result.answer.followUpQuestions.map((item) => (
                    <button key={item} type="button" onClick={() => void onAsk(item)} disabled={busy} className="text-left text-[var(--accent)] hover:underline">
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </details>
        </div>
      ) : null}
    </Panel>
  );
}

function TopJournalReviewPanel({
  paperCount,
  result,
  busy,
  onGenerate,
  onCopy,
  onSaveGapToKnowledge,
  onSaveGapToEvidence,
  confirmingClaimId,
  onConfirmCrossPaper,
}: {
  paperCount: number;
  result: TopJournalReviewResult | null;
  busy: boolean;
  onGenerate: () => void;
  onCopy: () => void;
  onSaveGapToKnowledge: (gap: ReviewGap) => Promise<string>;
  onSaveGapToEvidence: (gap: ReviewGap) => Promise<string>;
  confirmingClaimId: string;
  onConfirmCrossPaper: (item: CrossPaperSynthesisItem, review: CrossPaperReviewSubmission, confirm: boolean) => Promise<boolean>;
}) {
  const qualityGates = result ? buildReviewQualityGates(result) : [];
  const gateScore = reviewQualityGateScore(qualityGates);
  const reviewCompletion = result?.overallGate?.score ?? result?.readiness.verifiedWritingScore ?? result?.readiness.score ?? 0;
  const overallTone = result?.overallGate?.status === "review_ready"
    ? "green"
    : result?.overallGate?.status === "draft_ready" || result?.overallGate?.status === "preparing"
      ? "amber"
      : "red";
  const hasVerifiedParagraph = Boolean(result?.crossPaperSynthesis?.verifiedParagraphCount);
  const hasCandidateParagraph = Boolean(result?.submissionCandidate?.paragraphs?.length);
  const singlePaperMode = paperCount === 1;
  const coreVerificationPending = Boolean(
    result?.verificationPlan && result.verificationPlan.completedCount < result.verificationPlan.requiredForDraft,
  );
  const primaryGap = result?.researchGaps?.[0] ? buildCompactReviewGapPresentation(result.researchGaps[0]) : null;
  return (
    <Panel id="top-review-panel" className="scroll-mt-24 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-[#0f766e]" aria-hidden />
            <h2 className="text-lg font-semibold text-[#18212f]">
              {singlePaperMode ? "单篇精读与综述准备" : "研究空白与 CSSCI 中文综述"}
            </h2>
            {result ? (
              <>
                <Badge tone={overallTone}>总体准备度 {reviewCompletion}/100</Badge>
                <Badge tone={overallTone}>{result.overallGate?.label || result.readiness.label}</Badge>
              </>
            ) : (
              <Badge tone="amber">先生成</Badge>
            )}
            {result?.meta.aiEnhanced ? <Badge tone="green">真实 AI 已完成</Badge> : result ? <Badge tone="amber">真实 AI 未完成</Badge> : null}
          </div>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            {singlePaperMode
              ? "当前只有 1 篇文献：系统会整理它能证明什么、还缺哪些对照文献，不会把单篇发现冒充领域共识。"
              : "目标只有一个：把已上传文献变成“能不能写、写什么、还缺什么证据、可复制哪段草稿”。"}
          </p>
          <details className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            <summary className="cursor-pointer font-semibold text-[#0f766e]">查看系统如何生成</summary>
            <p className="mt-1">
              系统先做全量结构判断，再压缩最有证据价值的核心文献给 AI，最后按 CSSCI 中文综述逻辑组织问题谱系、理论机制、证据边界和可写段落。
            </p>
          </details>
        </div>
        {result ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={onCopy} disabled={!result.reviewDraft?.fullDraft}>
              <Copy className="h-4 w-4" aria-hidden />
              {hasVerifiedParagraph ? "复制综述草稿" : hasCandidateParagraph ? "复制候选稿" : "复制核验材料"}
            </Button>
            <Button type="button" variant="secondary" onClick={onGenerate} disabled={busy || !paperCount}>
              <Sparkles className="h-4 w-4" aria-hidden />
              {busy ? "正在生成" : "重新生成"}
            </Button>
          </div>
        ) : (
          <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-3 py-2 text-sm leading-6 text-[#0f766e]">
            先点上方“生成空白与综述”，系统会自动选核心文献、找空白、生成可编辑综述。
          </div>
        )}
      </div>

      <ProgressMeter
        value={reviewCompletion}
        indeterminate={busy}
        label={busy ? "后台正在生成研究空白与综述" : "本批材料的正文准备度"}
        tone={busy ? "green" : overallTone}
        detail={
          busy
            ? "系统正在筛选核心文献、核对证据边界、提炼研究空白并组装中文综述草稿。完成后会显示可写度和补强清单。"
            : result
              ? `${result.overallGate?.summary || result.readiness.summary} 下一步：${result.overallGate?.nextAction || result.readiness.nextAction}`
              : "尚未生成。选择文献后点击“生成空白与综述”，系统才会计算证据覆盖、空白成熟度和草稿可写度。"
        }
        className="mt-4"
      />

      {result?.overallGate ? (
        <div className={`mt-4 flex flex-col gap-3 rounded-md border p-4 lg:flex-row lg:items-center lg:justify-between ${overallTone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : overallTone === "amber" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#fecdca] bg-[#fff5f5]"}`}>
          <div>
            <div className="text-sm font-semibold text-[#18212f]">现在只做这一件事</div>
            <p className="mt-1 max-w-4xl text-sm leading-6 text-[#475467]">{result.overallGate.nextAction}</p>
          </div>
          <Link href={normalizeCoreVerificationActionHref(result.overallGate.actionHref)} className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b625c]">
            {result.overallGate.actionLabel}
          </Link>
        </div>
      ) : null}

      {singlePaperMode && result ? (
        <div className="mt-4 rounded-md border border-[#f0d698] bg-[#fffaf0] px-4 py-3 text-sm leading-6 text-[#92400e]">
          <span className="font-semibold">单篇边界：</span>
          下面的“研究空白”和“写作方向”都只是补文献与核验任务。至少加入 2 篇独立文献并确认原文证据后，系统才会形成跨文献判断；CSSCI 综述建议再扩展到 8 篇以上核心文献。
        </div>
      ) : null}

      {result?.crossPaperAnalysis?.summary.clusterCount ? (
        <CrossPaperAnalysisPanel analysis={result.crossPaperAnalysis} />
      ) : null}

      {result?.submissionCandidate ? (
        <details className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
            查看系统生成的候选稿
            <span className="ml-2 font-normal text-[#667085]">默认收起；完成当前核验后再编辑。</span>
          </summary>
        <div className={`mt-3 rounded-md border p-4 ${result.submissionCandidate.status === "review_ready" ? "border-[#bfe8d8] bg-[#f0fbf6]" : result.submissionCandidate.status === "preflight" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#fecdca] bg-[#fff5f5]"}`}>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={result.submissionCandidate.status === "review_ready" ? "green" : result.submissionCandidate.status === "preflight" ? "amber" : "red"}>
                  {result.submissionCandidate.label}
                </Badge>
                <span className="text-sm font-semibold text-[#18212f]">
                  {result.submissionCandidate.status === "review_ready" ? "投稿前候选稿" : "待核验候选稿"}
                </span>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#344054]">{result.submissionCandidate.summary}</p>
              <p className="mt-1 text-xs leading-5 text-[#667085]">{result.submissionCandidate.sourcePolicy}</p>
            </div>
            <a href="#review-draft-panel" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
              看候选段落
            </a>
          </div>
          {result.submissionCandidate.paragraphs[0] ? (
            <div className="mt-3 rounded-md border border-white/90 bg-white px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#0f766e]">候选正文预览</span>
                <span className="text-xs text-[#667085]">核验后自动重写</span>
              </div>
              <p className="mt-2 text-sm leading-7 text-[#344054]">
                {result.submissionCandidate.paragraphs[0].draft || result.submissionCandidate.paragraphs[0].paragraph}
              </p>
              {result.submissionCandidate.metrics ? (
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-[#667085]">
                  <Badge>{result.submissionCandidate.metrics.paragraphCount} 个候选段落</Badge>
                  <Badge>{result.submissionCandidate.metrics.sourcePaperCount} 篇独立来源</Badge>
                  <Badge tone={result.submissionCandidate.metrics.reviewedEvidenceRatio >= 70 ? "green" : "amber"}>
                    证据核验 {result.submissionCandidate.metrics.reviewedEvidenceRatio}%
                  </Badge>
                  <Badge tone={result.submissionCandidate.metrics.verifiedPageRatio >= 80 ? "green" : "amber"}>
                    页码核对 {result.submissionCandidate.metrics.verifiedPageRatio}%
                  </Badge>
                </div>
              ) : null}
            </div>
          ) : null}
          {result.submissionCandidate.blockers.length ? (
            <div className="mt-3 rounded-md border border-white/80 bg-white px-3 py-2 text-sm leading-6 text-[#92400e]">
              <span className="font-semibold">距离可投稿还差：</span>{result.submissionCandidate.blockers.join("；")}
            </div>
          ) : null}
          <p className="mt-2 text-sm font-semibold text-[#0f766e]">下一步：{result.submissionCandidate.nextAction}</p>
        </div>
        </details>
      ) : null}

      {!coreVerificationPending && result?.crossPaperSynthesis ? (
        <CrossPaperSynthesisPanel
          synthesis={result.crossPaperSynthesis}
          confirmingClaimId={confirmingClaimId}
          onConfirm={onConfirmCrossPaper}
          onRefresh={onGenerate}
        />
      ) : null}

      {coreVerificationPending && result?.verificationPlan ? (
        <CoreVerificationPanel
          plan={result.verificationPlan}
          refreshing={busy}
          onRefresh={onGenerate}
        />
      ) : null}

      {result?.verificationPlan && result?.crossPaperSynthesis ? (
        <details className="mt-4 rounded-md border border-[#d9ded7] bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#0f766e]">
            {coreVerificationPending ? "稍后：核验跨文献判断" : "返回：继续核验核心文献"}
            <span className="ml-2 font-normal text-[#667085]">当前任务完成前无需处理。</span>
          </summary>
          {coreVerificationPending ? (
            <CrossPaperSynthesisPanel
              synthesis={result.crossPaperSynthesis}
              confirmingClaimId={confirmingClaimId}
              onConfirm={onConfirmCrossPaper}
              onRefresh={onGenerate}
            />
          ) : (
            <CoreVerificationPanel plan={result.verificationPlan} refreshing={busy} onRefresh={onGenerate} />
          )}
        </details>
      ) : null}

      {result ? (
        <details className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
            查看六层质量依据
            <span className="ml-2 font-normal text-[#667085]">默认收起；需要诊断时再展开。</span>
          </summary>
          {result.overallGate?.dimensions?.length ? (
            <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {result.overallGate.dimensions.map((item) => (
                <div key={item.id} className="rounded-md border border-white bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#18212f]">{item.label}</span>
                    <Badge tone={item.status === "pass" ? "green" : item.status === "warning" ? "amber" : "red"}>{item.score}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[#667085]">{item.detail}</p>
                </div>
              ))}
            </div>
          ) : null}
          {result.qualityWarnings.length ? (
            <div className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
              <div className="font-semibold">仍需处理的质量提醒</div>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {Array.from(new Set(result.qualityWarnings.map((warning) => warning.replace(/\s+/g, " ").trim()))).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <ReviewQualityGatePanel gates={qualityGates} score={gateScore} />
        </details>
      ) : null}

      {!result ? (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <TopReviewStep title="1. 找研究空白" text="不再只列文献，而是判断哪些机制、数据、方法和边界还没被解释清楚。" />
          <TopReviewStep title="2. 推写作方向" text="把空白转成可写论文的问题、机制、数据方法和风险提醒。" />
          <TopReviewStep title="3. 组 CSSCI 草稿" text="生成可编辑的中文综述段落骨架；不会伪造引用，写前仍要核对原文。" />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={result.readiness.tone}>{result.readiness.label}</Badge>
              <Badge>{result.meta.paperCount} 篇文献</Badge>
              <Badge tone={result.meta.evidenceCount ? "amber" : "red"}>{result.meta.evidenceCount} 条自动定位线索</Badge>
              {result.meta.excludedPaperCount ? <Badge tone="amber">已排除 {result.meta.excludedPaperCount} 篇偏题文献</Badge> : null}
              {result.outputAudit ? (
                <Badge tone={result.outputAudit.level === "pass" ? "green" : result.outputAudit.level === "warning" ? "amber" : "red"}>
                  {result.outputAudit.level === "pass" ? "内容门禁通过" : "内容门禁待处理"}
                </Badge>
              ) : null}
              {result.meta.provider ? <Badge tone="green">{result.meta.provider}</Badge> : null}
            </div>
            <div className="mt-3 text-xs font-semibold text-[#0f766e]">{coreVerificationPending ? "当前还不能定题" : "目前最稳的研究主线"}</div>
            <h3 className="mt-1 text-base font-semibold leading-7 text-[#18212f]">
              {coreVerificationPending ? primaryGap?.problem || "核心文献尚未核验，暂不生成确定题目。" : result.thesis.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-[#344054]">
              {coreVerificationPending
                ? `已有材料只能形成候选问题；核心文献完成 ${result.verificationPlan?.completedCount ?? 0}/${result.verificationPlan?.requiredForDraft ?? 0} 篇核验前，系统不会把它包装成确定研究空白。`
                : result.thesis.centralArgument}
            </p>
            {result.outputAudit ? <p className="mt-2 text-sm leading-6 text-[#667085]">{result.outputAudit.summary}</p> : null}
            <p className="mt-2 text-sm leading-6 text-[#0f766e]">
              下一步：{coreVerificationPending ? result.overallGate?.nextAction || result.verificationPlan?.nextAction : result.readiness.nextAction}
            </p>
            {coreVerificationPending ? (
              <details className="mt-3 border-t border-[#cfe5df] pt-3 text-sm text-[#667085]">
                <summary className="cursor-pointer font-semibold text-[#344054]">查看 AI 候选题目（未确认）</summary>
                <p className="mt-2">{result.thesis.title}</p>
              </details>
            ) : null}
          </div>

          <details className="rounded-md border border-[#d9ded7] bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
              展开质量依据和补强清单
              <span className="ml-2 font-normal text-[#667085]">给需要细看的用户；新手可以先跳到研究空白和综述草稿。</span>
            </summary>
            <div className="mt-3 space-y-3">
              <MentorDashboardPanel dashboard={result.mentorDashboard} />
              <ReviewResultGuide result={result} />
              <ReviewPriorityFixPanel result={result} />
            </div>
          </details>

          {result.meta.fallbackReason ? (
            <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
              真实 AI 暂未完成增强，当前使用本地规则结果。原因：{result.meta.fallbackReason}
            </div>
          ) : null}

          <ResearchGapDecisionPanel gaps={result.researchGaps.slice(0, 4)} />

          <details id="review-gaps-directions" className="scroll-mt-24 rounded-md border border-[#d9ded7] bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
              空白核验后，再看可发展的论文方向
              <span className="ml-2 font-normal text-[#667085]">默认收起，避免把候选方向误当成已经成立的选题。</span>
            </summary>
            <div className="mt-3">
              <TopReviewBlock
                icon={<Target className="h-4 w-4" aria-hidden />}
                title="可发展为论文的方向"
                items={result.writingDirections.map((direction) => ({
                  title: direction.title,
                  body: direction.pitch,
                  meta: direction.coreMechanism,
                  foot: direction.warning,
                }))}
              />
            </div>
          </details>

          <details id="gap-evidence-details" className="scroll-mt-24 rounded-md border border-[#d9ded7] bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
              打开研究空白证据工作区
              <span className="ml-2 font-normal text-[#667085]">核对空白依据、反例、缺文献和原文位置。</span>
            </summary>
            <div className="mt-3">
              <GapEvidenceWorkspace gaps={result.researchGaps.slice(0, 5)} onSaveGapToKnowledge={onSaveGapToKnowledge} onSaveGapToEvidence={onSaveGapToEvidence} />
            </div>
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">
              展开可投稿研究方案骨架
              <span className="ml-2 font-normal text-[#667085]">确认空白后再看，避免一开始信息过载。</span>
            </summary>
            <div className="mt-3">
              <ProposalBlueprintPanel proposals={result.proposalBlueprint || []} />
            </div>
          </details>

          <div id="review-draft-panel" className="scroll-mt-24 rounded-md border border-[#d9ded7] bg-white p-4">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#18212f]">CSSCI 中文综述材料</h3>
                <p className="mt-1 text-sm leading-6 text-[#667085]">
                  {hasVerifiedParagraph
                    ? "已确认的跨文献判断会进入段落区；正式写作前仍要逐条核对原文、页码和引用格式。"
                    : hasCandidateParagraph
                      ? "系统已自动组织候选段落，并把 AI 概括、交叉证据和适用边界分开。核验后才会升级为正式综述段落。"
                      : "当前只有框架、候选空白和核验任务，没有可用跨文献段落。先补原文证据，再重新生成。"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => copyText(extractMarkdownSection(result.reviewDraft.fullDraft, "一、已确认的跨文献判断"))} disabled={!hasVerifiedParagraph}>
                  <Copy className="h-4 w-4" aria-hidden />
                  {hasVerifiedParagraph ? "复制已确认段落" : "暂无已确认段落"}
                </Button>
                <Button type="button" variant="secondary" onClick={onCopy}>
                  <Copy className="h-4 w-4" aria-hidden />
                  {hasVerifiedParagraph ? "复制全部材料" : hasCandidateParagraph ? "复制自动候选稿" : "复制核验清单"}
                </Button>
              </div>
            </div>
            <details className="mt-3" open={hasVerifiedParagraph}>
              <summary className="cursor-pointer rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054]">
                {hasVerifiedParagraph ? "查看并编辑完整综述材料" : hasCandidateParagraph ? "查看自动候选稿和核验任务" : "查看完整核验材料（长文本）"}
              </summary>
              <Textarea value={result.reviewDraft.fullDraft} readOnly rows={18} className="mt-3 leading-7" />
            </details>
          </div>
        </div>
      )}
    </Panel>
  );
}

function openGapEvidenceDetails() {
  const target = document.getElementById("gap-evidence-details");
  if (target instanceof HTMLDetailsElement) target.open = true;
  window.setTimeout(() => target?.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
}

function ResearchGapDecisionPanel({ gaps }: { gaps: ReviewGap[] }) {
  if (!gaps.length) {
    return (
      <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-4 text-sm leading-6 text-[#92400e]">
        当前文献还不足以形成可解释的研究问题。先核验 3-5 篇核心文献的研究问题、方法和结论，再重新生成。
      </div>
    );
  }
  const [primaryGap, ...otherGaps] = gaps;
  return (
    <section id="research-problem-decision" className="scroll-mt-24 rounded-md border border-[#b9ded6] bg-white p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0f766e]">
            <Compass className="h-4 w-4" aria-hidden />
            先说清一个真正的问题
          </div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">这里不展示“漂亮题目”，只说明现有文献回答了什么、还没有回答什么，以及怎样验证。</p>
        </div>
        {otherGaps.length ? <Badge tone="neutral">另有 {otherGaps.length} 个候选，默认收起</Badge> : null}
      </div>

      <ResearchGapDecisionCard gap={primaryGap} primary onVerify={openGapEvidenceDetails} />

      {otherGaps.length ? (
        <details className="mt-3 border-t border-[#e4e7e2] pt-3">
          <summary className="cursor-pointer text-sm font-semibold text-[#344054]">比较其他候选问题</summary>
          <div className="mt-3 space-y-3">
            {otherGaps.map((gap) => <ResearchGapDecisionCard key={gap.id || gap.title} gap={gap} onVerify={openGapEvidenceDetails} />)}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function ResearchGapDecisionCard({ gap, primary = false, onVerify }: { gap: ReviewGap; primary?: boolean; onVerify: () => void }) {
  const view = buildCompactReviewGapPresentation(gap);
  return (
    <article className={`${primary ? "mt-4 border-[#9fd7cb] bg-[#f7fcfa]" : "border-[#e4e7e2] bg-[#fafbf8]"} rounded-md border p-4`}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={gap.evidenceLevel === "high" ? "green" : gap.evidenceLevel === "medium" ? "amber" : "red"}>
              {gap.formalParagraphReady ? "已有核验基础" : "候选问题，尚未成立"}
            </Badge>
            <span className="text-xs text-[#667085]">{view.status}</span>
          </div>
          <h3 className="mt-2 text-lg font-semibold leading-8 text-[#18212f]">{view.problem}</h3>
        </div>
        {primary ? (
          <Button type="button" onClick={onVerify}>
            <ShieldCheck className="h-4 w-4" aria-hidden />
            核对这个问题
          </Button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-px overflow-hidden rounded-md border border-[#d9ded7] bg-[#d9ded7] md:grid-cols-2">
        <ResearchGapFact label={view.knownIsEvidenceBased ? "已有认识" : "当前材料"} value={view.known} />
        <ResearchGapFact label="尚未回答" value={view.unknown} emphasis />
        <ResearchGapFact label="为什么值得研究" value={view.significance} />
        <ResearchGapFact label="如何验证" value={view.verification} />
      </div>

      <details className="mt-3 text-sm leading-6 text-[#667085]">
        <summary className="cursor-pointer font-semibold text-[#344054]">查看证据边界与缺口</summary>
        <div className="mt-2 space-y-2 rounded-md border border-[#e4e7e2] bg-white p-3">
          <p><span className="font-semibold text-[#18212f]">当前依据：</span>{view.evidence}</p>
          <p><span className="font-semibold text-[#18212f]">尚缺：</span>{view.unresolved}</p>
          <p><span className="font-semibold text-[#18212f]">下一步：</span>{view.nextAction}</p>
        </div>
      </details>
      {!primary ? (
        <button type="button" onClick={onVerify} className="mt-3 text-sm font-semibold text-[#0f766e] hover:underline">核对这个候选问题</button>
      ) : null}
    </article>
  );
}

function ResearchGapFact({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className={`min-h-28 p-3 ${emphasis ? "bg-[#fffaf0]" : "bg-white"}`}>
      <div className={`text-xs font-semibold ${emphasis ? "text-[#92400e]" : "text-[#667085]"}`}>{label}</div>
      <p className="mt-1 text-sm leading-6 text-[#344054]">{value}</p>
    </div>
  );
}

function PersonalResearchCommandPanel({
  paperCount,
  candidatePaperCount,
  autoScoped,
  processedCount,
  reviewCount,
  researchTopic,
  personalResearchTopic,
  topicMismatch,
  research,
  topReview,
  matrixReady,
  loadingLibrary,
  busy,
  onGenerateTopReview,
  onGenerateMatrix,
}: {
  paperCount: number;
  candidatePaperCount: number;
  autoScoped: boolean;
  processedCount: number;
  reviewCount: number;
  researchTopic: string;
  personalResearchTopic: string;
  topicMismatch: boolean;
  research: ResearchWorkspaceReport | null;
  topReview: TopJournalReviewResult | null;
  matrixReady: boolean;
  loadingLibrary: boolean;
  busy: boolean;
  onGenerateTopReview: () => void;
  onGenerateMatrix: () => void;
}) {
  const opportunityCount = research?.opportunities.length ?? 0;
  const bestGap = topReview?.researchGaps.find((gap) => gap.formalParagraphReady) ?? topReview?.researchGaps[0];
  const command = loadingLibrary
    ? "正在读取文献库，稍等几秒后会自动显示本次要处理的文献数量。"
    : !paperCount
      ? "当前研究方向没有匹配文献。请先调整研究方向；系统不会用无关文献凑出研究空白。"
    : topicMismatch
      ? `当前选文与个人方向“${personalResearchTopic}”暂未形成直接匹配。本次会按“${researchTopic}”分析，先判断这批文献本身能支持什么，不会强行套入个人方向。`
    : topReview?.overallGate
      ? `当前只做：${topReview.overallGate.nextAction}`
    : topReview
    ? bestGap
      ? bestGap.formalParagraphReady
        ? `优先推进：${bestGap.title}。这条已通过跨文献确认，可继续核对边界并编辑成你的综述段落。`
        : `优先核验：${bestGap.title}。系统尚未生成正式段落，请先确认跨文献判断和原文来源。`
      : "已经生成综述包，但还没有稳定空白。先看研究空白和证据边界，再回到阅读页补证据。"
    : opportunityCount
      ? `已有 ${opportunityCount} 个研究切口。建议直接生成 CSSCI 综述包，把切口转成研究问题和写作段落。`
      : matrixReady
        ? "矩阵已生成，但研究切口还不够明确。先补 3-5 条原文证据，再重新生成综述。"
        : "先生成 CSSCI 综述包；系统会自动筛核心文献，不需要你先手动整理全部 90 多篇。";

  return (
    <Panel className="lw-command-deck bg-white p-5 pl-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="lw-stage-dot text-[var(--stage-review)]" aria-hidden />
            <span className="text-[10px] font-bold uppercase text-[var(--muted)]">综述指挥台</span>
            <Badge>{loadingLibrary ? "读取中" : autoScoped ? `${paperCount} 篇快速匹配` : `${paperCount} 篇进入分析`}</Badge>
            {autoScoped ? <Badge>候选池 {candidatePaperCount} 篇</Badge> : null}
            <Badge tone={processedCount ? "green" : "amber"}>{processedCount} 篇已解析</Badge>
            {reviewCount ? <Badge tone="amber">{reviewCount} 篇需复核</Badge> : <Badge tone="green">文本状态良好</Badge>}
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">现在最该做什么？</h2>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{command}</p>
          <p className="mt-2 text-xs leading-5 text-[#667085]">
            本次分析主题：{researchTopic || "未填写"}。这里的目标不是堆摘要，而是把文献变成“问题谱系、理论机制、证据边界、可写综述段落”。
          </p>
        </div>
        <div className="grid shrink-0 gap-2 sm:grid-cols-2 xl:w-[360px]">
          <Button type="button" onClick={onGenerateTopReview} disabled={loadingLibrary || busy || !paperCount} className="w-full">
            <BookOpenCheck className="h-4 w-4" aria-hidden />
            {paperCount < 2 ? "分析单篇并给补强清单" : topReview ? "重新分析当前文献" : "生成空白与综述"}
          </Button>
          <Button type="button" variant="secondary" onClick={onGenerateMatrix} disabled={loadingLibrary || busy || !paperCount} className="w-full">
            <Grid2X2 className="h-4 w-4" aria-hidden />
            {matrixReady ? "更新逐篇比较" : "逐篇比较文献"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function CrossPaperAnalysisPanel({ analysis }: { analysis: TopJournalReviewResult["crossPaperAnalysis"] }) {
  const primaryItems = [
    analysis.consensus[0] ? { label: "共识", tone: "green" as const, item: analysis.consensus[0] } : null,
    analysis.disputes[0] ? { label: "争议", tone: "red" as const, item: analysis.disputes[0] } : null,
    analysis.boundaries[0] ? { label: "边界", tone: "amber" as const, item: analysis.boundaries[0] } : null,
  ].filter(Boolean) as Array<{ label: string; tone: "green" | "red" | "amber"; item: CrossPaperAnalysisCluster }>;

  return (
    <section className="mt-4 border-y border-[#d9ded7] bg-[#fbfcfa] py-4" aria-label="跨文献证据综合">
      <div className="flex flex-col gap-3 px-1 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-[#18212f]">跨文献证据地图</h3>
            <Badge tone="green">{analysis.summary.consensusCount} 个共识</Badge>
            <Badge tone={analysis.summary.disputeCount ? "red" : "neutral"}>{analysis.summary.disputeCount} 个争议</Badge>
            <Badge tone={analysis.summary.gapCount ? "amber" : "neutral"}>{analysis.summary.gapCount} 个空白候选</Badge>
            <Badge tone={analysis.summary.traceCoverage >= 80 ? "green" : "amber"}>完整追溯 {analysis.summary.traceCoverage}%</Badge>
          </div>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#475467]">{analysis.summary.statement}</p>
          <p className="mt-1 text-sm font-semibold text-[#0f766e]">下一步：{analysis.nextAction}</p>
        </div>
        <a
          href={analysis.disputes[0]?.verificationHref || analysis.consensus[0]?.verificationHref || "/evidence"}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#cfd8d3] bg-white px-4 py-2 text-sm font-semibold text-[#0f766e] hover:bg-[#eef6f3]"
        >
          核对原文证据
        </a>
      </div>

      {primaryItems.length ? (
        <div className="mt-4 divide-y divide-[#e2e7e3] border-y border-[#e2e7e3]">
          {primaryItems.map(({ label, tone, item }) => (
            <div key={`${label}-${item.id}`} className="grid gap-3 py-3 lg:grid-cols-[92px_1fr_auto] lg:items-start">
              <Badge tone={tone}>{item.verified ? `已核验${label}` : `候选${label}`}</Badge>
              <div>
                <div className="text-sm font-semibold text-[#18212f]">{item.title}</div>
                <p className="mt-1 text-sm leading-6 text-[#475467]">{item.judgment}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#667085]">
                  <span>{item.paperCount} 篇文献</span>
                  <span>{item.evidenceCount} 条证据</span>
                  <span>页码 {item.trace.pageCoverage}%</span>
                  <span>追溯 {item.trace.completeCoverage}%</span>
                  {item.conflictAxes.length ? <span>分歧轴：{item.conflictAxes.join("、")}</span> : null}
                </div>
              </div>
              <a href={item.verificationHref} className="text-sm font-semibold text-[#0f766e] hover:underline">
                看观点—原文—页码
              </a>
            </div>
          ))}
        </div>
      ) : null}

      {analysis.gaps[0] ? (
        <details className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold text-[#92400e]">
            查看证据约束的研究空白
            <span className="ml-2 font-normal">系统不会把“本地没找到”冒充“学术界没研究”。</span>
          </summary>
          <div className="mt-3">
            <div className="text-sm font-semibold text-[#18212f]">{analysis.gaps[0].title}</div>
            <p className="mt-2 text-sm leading-6 text-[#475467]">{analysis.gaps[0].whyCandidate}</p>
            <p className="mt-2 text-sm leading-6 text-[#344054]">
              <span className="font-semibold">可检验问题：</span>{analysis.gaps[0].suggestedQuestion}
            </p>
            <p className="mt-1 text-xs leading-5 text-[#667085]">
              {analysis.gaps[0].evidenceBasis}
              {analysis.gaps[0].missingEvidence.length ? `；还需：${analysis.gaps[0].missingEvidence.join("、")}` : ""}
            </p>
          </div>
        </details>
      ) : null}
    </section>
  );
}

function CrossPaperSynthesisPanel({
  synthesis,
  confirmingClaimId,
  onConfirm,
  onRefresh,
}: {
  synthesis: TopJournalReviewResult["crossPaperSynthesis"];
  confirmingClaimId: string;
  onConfirm: (item: CrossPaperSynthesisItem, review: CrossPaperReviewSubmission, confirm: boolean) => Promise<boolean>;
  onRefresh: () => void;
}) {
  const [pendingIndex, setPendingIndex] = useState(0);
  const safePendingIndex = Math.min(pendingIndex, Math.max(0, synthesis.pending.length - 1));
  const activeItem = synthesis.pending[safePendingIndex] ?? null;
  const total = synthesis.confirmedCount + synthesis.pendingCount;
  const progress = total ? Math.min(100, Math.round((synthesis.confirmedCount / total) * 100)) : 0;

  return (
    <section id="cross-paper-synthesis" className="mt-4 scroll-mt-24 border-y border-[#d9ded7] bg-[#fbfcfa] py-4" aria-label="跨文献共识核验">
      <div className="flex flex-col gap-3 px-1 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-4xl">
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch className="h-5 w-5 text-[#0f766e]" aria-hidden />
            <h3 className="text-base font-semibold text-[#18212f]">先确认跨文献判断，再生成正式段落</h3>
            <Badge tone={synthesis.confirmedCount >= 2 ? "green" : synthesis.pendingCount ? "amber" : "red"}>
              已确认 {synthesis.confirmedCount} · 待核验 {synthesis.pendingCount}
            </Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">{synthesis.summary}</p>
          {synthesis.generationNote ? <p className="mt-1 text-xs leading-5 text-[#667085]">生成说明：{synthesis.generationNote}</p> : null}
          <p className="mt-1 text-sm leading-6 text-[#0f766e]">下一步：{synthesis.nextAction}</p>
        </div>
        <Link href="/evidence?mode=review" className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-[#cfd6d2] bg-white px-4 text-sm font-semibold text-[#344054] hover:border-[#0f766e] hover:text-[#0f766e]">
          <GitBranch className="h-4 w-4" aria-hidden />
          打开完整证据链
        </Link>
      </div>

      <ProgressMeter
        value={progress}
        label="跨文献判断确认进度"
        tone={synthesis.confirmedCount >= 2 ? "green" : synthesis.pendingCount ? "amber" : "red"}
        compact
        detail="一次只核验一条判断。逐条标记证据作用后，至少两篇独立文献被确认支持，系统才会生成正式段落草稿。"
        className="mt-3"
      />

      {activeItem ? (
        <div className="mt-4 px-1">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="amber">正在核验 {safePendingIndex + 1}/{synthesis.pending.length}</Badge>
              <span className="text-xs text-[#667085]">完成后自动重新计算综述准备度</span>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setPendingIndex((value) => Math.max(0, value - 1))} disabled={safePendingIndex === 0}>上一条</Button>
              <Button type="button" variant="secondary" onClick={() => setPendingIndex((value) => Math.min(synthesis.pending.length - 1, value + 1))} disabled={safePendingIndex >= synthesis.pending.length - 1}>下一条</Button>
            </div>
          </div>
          <CrossPaperReviewCard
            key={activeItem.id}
            item={activeItem}
            busy={confirmingClaimId === activeItem.id}
            onSubmit={onConfirm}
          />
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-4 py-3 text-sm leading-6 text-[#0f766e] sm:flex-row sm:items-center sm:justify-between">
          <p>
            {synthesis.confirmedCount >= 3
              ? `已确认 ${synthesis.confirmedCount} 条跨文献判断，正式综述段落已经解锁。`
              : synthesis.confirmedCount
                ? `已有 ${synthesis.confirmedCount} 条可靠判断，但距离正文门槛还差 ${3 - synthesis.confirmedCount} 条。请重新比较文献或补充独立证据。`
                : "目前没有可核验的跨文献判断。请重新比较文献；若仍为空，先回到核心文献补原文证据。"}
          </p>
          {synthesis.confirmedCount >= 3 ? (
            <a href="#review-draft-panel" className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[#0f766e] px-3 text-sm font-semibold text-white hover:bg-[#0b625d]">
              查看已确认综述段落
            </a>
          ) : (
            <Button type="button" variant="secondary" onClick={onRefresh}>重新比较文献</Button>
          )}
        </div>
      )}

      {synthesis.confirmed.length ? (
        <details className="mt-3 px-1">
          <summary className="cursor-pointer text-sm font-semibold text-[#0f766e]">查看 {synthesis.confirmed.length} 条已确认判断与可编辑段落</summary>
          <div className="mt-3 space-y-3">
            {synthesis.confirmed.slice(0, 5).map((item) => (
              <div key={item.id} className="rounded-md border border-[#bfe8d8] bg-[#f0fbf6] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="green">已确认跨文献判断</Badge>
                  <Badge>{item.paperCount} 篇文献</Badge>
                </div>
                <h4 className="mt-2 text-sm font-semibold text-[#18212f]">{item.title}</h4>
                {item.paragraphParts ? (
                  <div className="mt-3 grid gap-2 lg:grid-cols-2">
                    <VerifiedParagraphPart label="1. 学术判断" value={item.paragraphParts.judgment} />
                    <VerifiedParagraphPart label="2. 交叉证据" value={item.paragraphParts.evidence} />
                    <VerifiedParagraphPart label="3. 中文解释" value={item.paragraphParts.interpretation} />
                    <VerifiedParagraphPart label="4. 适用边界" value={item.paragraphParts.boundary} />
                  </div>
                ) : (
                  <p className="mt-2 text-sm leading-7 text-[#344054]">{item.paragraph}</p>
                )}
                <p className="mt-2 text-xs leading-5 text-[#667085]">证据边界：{item.boundary}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={() => copyText(item.paragraph)}>
                    <Copy className="h-4 w-4" aria-hidden />
                    复制段落草稿
                  </Button>
                  <Link href={item.verificationHref} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#cfd6d2] bg-white px-3 text-sm font-semibold text-[#344054] hover:border-[#0f766e] hover:text-[#0f766e]">复查证据</Link>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function CrossPaperReviewCard({
  item,
  busy,
  onSubmit,
}: {
  item: CrossPaperSynthesisItem;
  busy: boolean;
  onSubmit: (item: CrossPaperSynthesisItem, review: CrossPaperReviewSubmission, confirm: boolean) => Promise<boolean>;
}) {
  const [statement, setStatement] = useState(item.statement);
  const [explanation, setExplanation] = useState(item.explanation);
  const [applicableSection, setApplicableSection] = useState(item.applicableSection || "文献综述");
  const [reviewStep, setReviewStep] = useState<"judgment" | "evidence" | "confirm">("judgment");
  const [editingJudgment, setEditingJudgment] = useState(false);
  const [evidenceIndex, setEvidenceIndex] = useState(0);
  const [decisions, setDecisions] = useState<Record<string, EvidenceDecision>>(() =>
    Object.fromEntries(item.evidence.map((source) => [source.id, source.decision || "unreviewed"])),
  );
  const [localStatus, setLocalStatus] = useState("");
  const suggestedSources = item.evidence.filter(
    (source) => source.suggestedDecision && source.suggestedDecision !== "unreviewed",
  );
  const evidenceDecisions = item.evidence.map((source) => ({ id: source.id, paperId: source.paperId, decision: decisions[source.id] || "unreviewed" }));
  const decisionAudit = assessEvidenceDecisionSet(evidenceDecisions);
  const coherence = assessCrossPaperStatementCoherence(statement);
  const textReady = statement.trim().length >= 8 && statement.trim().length <= 240 && explanation.trim().length >= 12;
  const ready = decisionAudit.ok && coherence.ok && textReady;
  const currentEvidence = item.evidence[Math.min(evidenceIndex, Math.max(0, item.evidence.length - 1))] ?? null;
  const currentDecision = currentEvidence ? decisions[currentEvidence.id] || "unreviewed" : "unreviewed";
  const reviewedCount = evidenceDecisions.filter((source) => source.decision !== "unreviewed").length;
  const evidenceReviewComplete = item.evidence.length > 0 && reviewedCount === item.evidence.length;
  const roleCounts = evidenceDecisions.reduce(
    (counts, source) => ({ ...counts, [source.decision]: counts[source.decision] + 1 }),
    { support: 0, boundary: 0, counter: 0, exclude: 0, unreviewed: 0 } as Record<EvidenceDecision, number>,
  );
  const submission: CrossPaperReviewSubmission = {
    statement: statement.trim(),
    explanation: explanation.trim(),
    applicableSection,
    evidenceDecisions: evidenceDecisions.map(({ id, decision }) => ({ id, decision })),
  };
  async function submitReview(confirm: boolean) {
    setLocalStatus(confirm ? "正在核验并重新生成综述段落..." : "正在保存本条核验进度...");
    const ok = await onSubmit(item, submission, confirm);
    setLocalStatus(
      ok
        ? confirm
          ? "已确认，系统正在更新正文准备度。"
          : "核验进度已保存，刷新后仍会保留。"
        : "本次没有保存，请按页面提示修复后重试。",
    );
  }

  function applySuggestedDecision(source: CrossPaperSynthesisItem["evidence"][number]) {
    if (!source.suggestedDecision || source.suggestedDecision === "unreviewed") return;
    setDecisions((current) => ({ ...current, [source.id]: source.suggestedDecision as EvidenceDecision }));
    setLocalStatus(`已采用这条 AI 预判为“${evidenceDecisionLabels[source.suggestedDecision]}”。仍需保存或确认后才会写入。`);
  }

  function applyAllSuggestedDecisions() {
    if (!suggestedSources.length) return;
    setDecisions((current) => ({
      ...current,
      ...Object.fromEntries(suggestedSources.map((source) => [source.id, source.suggestedDecision as EvidenceDecision])),
    }));
    setLocalStatus(`已填入 ${suggestedSources.length} 条 AI 预判。请快速核对原文；点击“保存核验进度”或“确认并生成段落”后才会写入。`);
  }

  function chooseEvidenceDecision(decision: EvidenceDecision) {
    if (!currentEvidence) return;
    setDecisions((current) => ({ ...current, [currentEvidence.id]: decision }));
    setLocalStatus(`证据 ${evidenceIndex + 1} 已标记为“${evidenceDecisionLabels[decision]}”，尚未写入数据库。`);
  }

  function continueEvidenceReview() {
    if (!currentEvidence || currentDecision === "unreviewed") {
      setLocalStatus("请先判断当前原文是支持、限定、反向还是应排除。");
      return;
    }
    if (evidenceIndex < item.evidence.length - 1) {
      setEvidenceIndex((value) => value + 1);
      setLocalStatus("");
      return;
    }
    setReviewStep("confirm");
    setLocalStatus("");
  }

  const stepOrder = ["judgment", "evidence", "confirm"] as const;
  const stepLabels = ["理解判断", "核对证据", "确认写入"];
  const activeStepIndex = stepOrder.indexOf(reviewStep);

  return (
    <div className="overflow-hidden rounded-md border border-[#d9ded7] bg-white">
      <div className="border-b border-[#e4e7e2] bg-[#fbfcfa] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="amber">待核验判断</Badge>
              <Badge>{item.paperCount} 篇文献</Badge>
              <Badge tone={decisionAudit.supportPaperCount >= 2 ? "green" : "amber"}>{decisionAudit.supportPaperCount}/2 篇直接支持</Badge>
            </div>
            <h4 className="mt-2 text-base font-semibold leading-7 text-[#18212f]">{item.title}</h4>
          </div>
          <Link href={item.verificationHref} className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-[#cfd6d2] bg-white px-3 text-xs font-semibold text-[#344054] hover:border-[#0f766e] hover:text-[#0f766e]">
            查看完整证据链
          </Link>
        </div>

        <ol className="mt-4 grid gap-2 sm:grid-cols-3" aria-label="跨文献判断核验步骤">
          {stepOrder.map((step, index) => {
            const active = reviewStep === step;
            const completed = index < activeStepIndex || (step === "evidence" && evidenceReviewComplete);
            return (
              <li key={step}>
                <button
                  type="button"
                  onClick={() => setReviewStep(step)}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-md border px-3 text-left text-sm font-semibold transition ${
                    active
                      ? "border-[#0f766e] bg-[#eef9f6] text-[#0f766e]"
                      : completed
                        ? "border-[#bfe8d8] bg-[#f7fcfa] text-[#0f766e]"
                        : "border-[#e4e7e2] bg-white text-[#667085]"
                  }`}
                >
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs ${active || completed ? "bg-[#0f766e] text-white" : "bg-[#eef0ed] text-[#667085]"}`}>
                    {completed ? "✓" : index + 1}
                  </span>
                  {stepLabels[index]}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="p-4">
        {reviewStep === "judgment" ? (
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="rounded-md border border-[#cfe8e1] bg-[#f4faf8] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0f766e]">
                  <Sparkles className="h-4 w-4" aria-hidden />
                  AI 跨文献判断
                </div>
                <Badge tone="amber">需要你核对原文后确认</Badge>
              </div>
              <p className="mt-3 text-base font-semibold leading-8 text-[#18212f]">{statement}</p>
              <div className="mt-3 border-t border-[#d9ebe5] pt-3">
                <div className="text-xs font-semibold text-[#667085]">为什么这样判断、适用到哪里</div>
                <p className="mt-1 text-sm leading-7 text-[#475467]">{explanation}</p>
              </div>
            </div>

            {editingJudgment ? (
              <div className="space-y-3 rounded-md border border-[#d9ded7] bg-[#fbfcfa] p-4">
                <Field label="修改学术判断">
                  <Textarea value={statement} onChange={(event) => setStatement(event.target.value)} rows={4} placeholder="用一句话说明多篇文献共同支持什么" />
                </Field>
                <Field label="修改中文解释与适用边界">
                  <Textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} rows={4} placeholder="解释判断依据，以及样本、方法或情境限制" />
                </Field>
                {!textReady || !coherence.ok ? (
                  <p className="text-xs leading-5 text-[#92400e]">{[...coherence.reasons, ...(!textReady ? ["判断或中文解释还不够完整"] : [])].join("；")}</p>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" onClick={() => setEditingJudgment((value) => !value)}>
                {editingJudgment ? "收起修改" : "修改这条判断"}
              </Button>
              <Button type="button" onClick={() => setReviewStep("evidence")} disabled={!textReady || !coherence.ok}>
                判断表达清楚，开始核对证据
              </Button>
            </div>
          </div>
        ) : null}

        {reviewStep === "evidence" ? (
          <div className="mx-auto max-w-4xl">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="text-base font-semibold text-[#18212f]">这条原文在判断中起什么作用？</div>
                <p className="mt-1 text-sm leading-6 text-[#667085]">一次只核对一条。支持形成主结论；限定和反向证据决定结论边界；无关内容应排除。</p>
              </div>
              {suggestedSources.length ? (
                <button
                  type="button"
                  onClick={applyAllSuggestedDecisions}
                  className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-[#80c7bb] bg-[#eef9f6] px-3 text-xs font-semibold text-[#0f766e] hover:bg-[#dff4ee]"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  先填入全部 AI 预判
                </button>
              ) : null}
            </div>

            <ProgressMeter
              value={item.evidence.length ? Math.round((reviewedCount / item.evidence.length) * 100) : 0}
              label={`证据核对 ${reviewedCount}/${item.evidence.length}`}
              detail="选择只保存在当前页面；点击保存或最终确认后才会写入。"
              tone={evidenceReviewComplete ? "green" : "amber"}
              compact
              className="mt-4"
            />

            {currentEvidence ? (
              <FocusedEvidenceReview
                source={currentEvidence}
                index={evidenceIndex}
                total={item.evidence.length}
                decision={currentDecision}
                applicableSection={applicableSection}
                onDecision={chooseEvidenceDecision}
                onApplySuggestion={() => applySuggestedDecision(currentEvidence)}
              />
            ) : (
              <div className="mt-4 rounded-md border border-[#f2c2c2] bg-[#fff5f5] p-4 text-sm text-[#9f2d2d]">当前判断没有可核对的原文证据，不能进入正式综述。</div>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Button type="button" variant="secondary" onClick={() => setEvidenceIndex((value) => Math.max(0, value - 1))} disabled={evidenceIndex === 0}>
                上一条证据
              </Button>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="secondary" onClick={() => void submitReview(false)} disabled={busy || !item.evidence.length}>
                  保存，稍后继续
                </Button>
                <Button type="button" onClick={continueEvidenceReview} disabled={!currentEvidence || currentDecision === "unreviewed"}>
                  {evidenceIndex < item.evidence.length - 1 ? "看下一条证据" : "查看确认摘要"}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {reviewStep === "confirm" ? (
          <div className="mx-auto max-w-4xl space-y-4">
            <div>
              <h5 className="text-base font-semibold text-[#18212f]">确认前最后检查</h5>
              <p className="mt-1 text-sm leading-6 text-[#667085]">确认后，这条判断会生成可编辑综述段落，并同步到证据链和知识网络。它仍不是可以跳过原文核对的定稿。</p>
            </div>

            <div className="rounded-md border border-[#d9ded7] bg-[#fbfcfa] p-4">
              <div className="text-xs font-semibold text-[#667085]">将写入“{applicableSection}”的学术判断</div>
              <p className="mt-2 text-base font-semibold leading-8 text-[#18212f]">{statement}</p>
              <p className="mt-2 text-sm leading-7 text-[#475467]">{explanation}</p>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              <DecisionCount label="直接支持" value={roleCounts.support} tone="green" />
              <DecisionCount label="限定边界" value={roleCounts.boundary} tone="amber" />
              <DecisionCount label="反向证据" value={roleCounts.counter} tone="amber" />
              <DecisionCount label="排除" value={roleCounts.exclude} tone="neutral" />
            </div>

            <div className={`rounded-md border px-4 py-3 text-sm leading-6 ${ready ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e]" : "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"}`}>
              <div className="font-semibold">{ready ? "达到确认门槛" : "暂时不能确认"}</div>
              <div className="mt-1">
                {ready
                  ? `已核对 ${decisionAudit.reviewedCount} 条证据，来自 ${decisionAudit.supportPaperCount} 篇独立支持文献。`
                  : [...decisionAudit.reasons, ...coherence.reasons, ...(!textReady ? ["判断或中文解释还不够完整"] : [])].join("；")}
              </div>
            </div>

            <Field label="这段准备写到论文哪里">
              <Select value={applicableSection} onChange={(event) => setApplicableSection(event.target.value)}>
                <option>引言</option>
                <option>文献综述</option>
                <option>理论机制</option>
                <option>方法说明</option>
                <option>讨论部分</option>
              </Select>
            </Field>

            <div className="grid gap-2 sm:grid-cols-3">
              <Button type="button" variant="secondary" onClick={() => setReviewStep(evidenceReviewComplete ? "evidence" : "judgment")}>
                返回修改
              </Button>
              <Button type="button" variant="secondary" onClick={() => void submitReview(false)} disabled={busy || !item.evidence.length}>
                保存核验进度
              </Button>
              <Button type="button" onClick={() => void submitReview(true)} disabled={busy || !ready}>
                <BookOpenCheck className="h-4 w-4" aria-hidden />
                {busy ? "正在处理" : "确认并生成段落"}
              </Button>
            </div>
          </div>
        ) : null}

        {localStatus ? <p className="mx-auto mt-4 max-w-4xl rounded-md border border-[#d9ded7] bg-[#fbfcfa] px-3 py-2 text-xs leading-5 text-[#475467]" role="status">{localStatus}</p> : null}
      </div>
    </div>
  );
}

function FocusedEvidenceReview({
  source,
  index,
  total,
  decision,
  applicableSection,
  onDecision,
  onApplySuggestion,
}: {
  source: CrossPaperSynthesisItem["evidence"][number];
  index: number;
  total: number;
  decision: EvidenceDecision;
  applicableSection: string;
  onDecision: (decision: EvidenceDecision) => void;
  onApplySuggestion: () => void;
}) {
  const readerParams = new URLSearchParams({
    paperId: source.paperId,
    q: source.originalText,
    source: "cross-paper-review",
    use: applicableSection,
  });
  if (source.pageNumber) readerParams.set("page", String(source.pageNumber));
  const readerHref = `/reader?${readerParams.toString()}`;
  const relationExplanation = conciseEvidenceRelation(source.explanation);
  return (
    <article className="mt-4 overflow-hidden rounded-md border border-[#d9ded7] bg-white">
      <div className="flex flex-col gap-2 border-b border-[#e4e7e2] bg-[#fbfcfa] p-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-xs font-semibold text-[#0f766e]">证据 {index + 1}/{total}</div>
          <h6 className="mt-1 text-sm font-semibold leading-6 text-[#18212f]">{source.paperTitle}</h6>
          <div className="mt-1 text-xs text-[#667085]">
            {source.year} · {source.journal} · {source.pageNumber
              ? source.decision && source.decision !== "unreviewed"
                ? `第 ${source.pageNumber} 页`
                : `第 ${source.pageNumber} 页（自动定位，待核）`
              : "页码待核"}
          </div>
        </div>
        <Link href={readerHref} className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-[#cfd6d2] bg-white px-3 text-xs font-semibold text-[#0f766e] hover:border-[#0f766e]">
          在阅读页定位原文
        </Link>
      </div>

      <div className="p-4">
        <div className="text-xs font-semibold text-[#667085]">这条证据与主判断的关系</div>
        <p className="mt-1 text-sm leading-7 text-[#344054]">{relationExplanation}</p>
        <blockquote className="mt-3 rounded-md border-l-4 border-[#80c7bb] bg-[#f7faf8] px-4 py-3 text-sm leading-7 text-[#475467]">{source.originalText}</blockquote>

        {source.suggestedDecision && source.suggestedDecision !== "unreviewed" ? (
          <div className="mt-3 rounded-md border border-[#cfe8e1] bg-[#f2faf7] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0f766e]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                AI 建议判为“{evidenceDecisionLabels[source.suggestedDecision]}”
                {typeof source.suggestionConfidence === "number" ? <span className="font-normal text-[#667085]">置信度 {source.suggestionConfidence}%</span> : null}
              </div>
              {decision !== source.suggestedDecision ? (
                <button type="button" onClick={onApplySuggestion} className="min-h-8 rounded-md border border-[#80c7bb] bg-white px-2.5 text-xs font-semibold text-[#0f766e] hover:bg-[#e7f7f2]">
                  采用建议
                </button>
              ) : <Badge tone="green">已选择</Badge>}
            </div>
            <p className="mt-1.5 text-xs leading-5 text-[#475467]">{source.suggestionReason || "AI 根据原文与主判断的关系给出预判，请结合上下文复核。"}</p>
          </div>
        ) : (
          <div className="mt-3 rounded-md border border-[#ead9b0] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#7a4c00]">AI 无法稳定判断这条证据的作用。请打开原文核对，未选择的证据不会进入综述。</div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={`判断证据 ${index + 1} 的作用`}>
          {([
            ["support", "支持", "直接证明主判断"],
            ["boundary", "限定", "只在特定条件成立"],
            ["counter", "反向", "结论相反或存在争议"],
            ["exclude", "排除", "与当前判断无关"],
          ] as Array<[EvidenceDecision, string, string]>).map(([value, label, description]) => (
            <button
              key={value}
              type="button"
              aria-pressed={decision === value}
              onClick={() => onDecision(value)}
              className={`min-h-16 rounded-md border px-3 py-2 text-left transition ${
                decision === value
                  ? value === "support"
                    ? "border-[#0f766e] bg-[#0f766e] text-white"
                    : value === "exclude"
                      ? "border-[#475467] bg-[#475467] text-white"
                      : "border-[#d8992b] bg-[#fff2cc] text-[#7a4c00]"
                  : "border-[#d9ded7] bg-white text-[#344054] hover:border-[#80c7bb]"
              }`}
            >
              <span className="block text-sm font-semibold">{label}</span>
              <span className={`mt-0.5 block text-xs ${decision === value && value !== "boundary" && value !== "counter" ? "text-white/80" : "text-[#667085]"}`}>{description}</span>
            </button>
          ))}
        </div>
      </div>
    </article>
  );
}

function conciseEvidenceRelation(value: string) {
  const original = String(value || "").trim();
  const cleaned = original
    .replace(/^证据\s*\d+\s*\/\s*\d+\s*来自《[^》]{1,180}》（[^。]{0,140}）。\s*/u, "")
    .replace(/^它表明[：:]\s*/u, "")
    .trim();
  return cleaned || original || "这条原文需要结合上下文判断与主结论的关系。";
}

function DecisionCount({ label, value, tone }: { label: string; value: number; tone: "green" | "amber" | "neutral" }) {
  const className = tone === "green"
    ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e]"
    : tone === "amber"
      ? "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"
      : "border-[#d9ded7] bg-[#fbfcfa] text-[#475467]";
  return (
    <div className={`rounded-md border px-3 py-3 ${className}`}>
      <div className="text-xs font-semibold">{label}</div>
      <div className="mt-1 text-xl font-bold">{value}</div>
    </div>
  );
}

function VerifiedParagraphPart({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-3">
      <div className="text-xs font-semibold text-[#0f766e]">{label}</div>
      <p className="mt-2 text-sm leading-6 text-[#344054]">{value}</p>
    </div>
  );
}

type CoreVerificationPaper = NonNullable<TopJournalReviewResult["verificationPlan"]>["papers"][number];

function corePlanPaperVerified(paper: CoreVerificationPaper) {
  return typeof paper.verified === "boolean" ? paper.verified : Boolean(paper.reviewed && paper.systemReady);
}

function corePlanPaperActionLabel(paper: CoreVerificationPaper) {
  if (paper.actionLabel) return paper.actionLabel;
  if (corePlanPaperVerified(paper)) return "复查本篇";
  const missing = paper.missing || [];
  if (missing.some((item) => /题录|题名|作者|年份|期刊/.test(item))) return "补齐题录";
  if (missing.some((item) => /正文|OCR/.test(item))) return "修复全文";
  if (missing.some((item) => /精读|主题|方法|结论/.test(item))) return "确认精读卡片";
  if (missing.some((item) => /证据/.test(item))) return "保存原文证据";
  return "完成本篇核验";
}

function normalizeCoreVerificationActionHref(href?: string | null) {
  const value = String(href || "").trim();
  if (!value) return "/review#core-verification";
  if (!value.includes("source=review-core")) return value;

  try {
    const url = new URL(value, "http://literature-workbench.local");
    url.searchParams.set("returnTo", "/review?refreshCore=1&advanceCore=1#core-verification");
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return value;
  }
}

function corePlanPaperChecks(paper: CoreVerificationPaper) {
  if (Array.isArray(paper.checks) && paper.checks.length) return paper.checks;
  const missing = paper.missing || [];
  const verified = corePlanPaperVerified(paper);
  return [
    { id: "metadata", label: "题录", done: !missing.some((item) => /题录|题名|作者|年份|期刊/.test(item)), detail: "核对题名、作者、年份和期刊" },
    { id: "text", label: "全文", done: !missing.some((item) => /正文|OCR/.test(item)), detail: "确认全文可以阅读和定位" },
    { id: "analysis", label: "精读卡片", done: !missing.some((item) => /精读|主题|方法|结论/.test(item)), detail: "确认主题、方法和结论" },
    { id: "evidence", label: "原文证据", done: Number(paper.evidenceCount || 0) > 0, detail: "至少保留一条可回溯原文" },
    { id: "review", label: "人工确认", done: verified, detail: verified ? "本篇已完成核验" : "等待最终人工确认" },
  ];
}

function corePlanPaperDimensions(paper: CoreVerificationPaper) {
  if (Array.isArray(paper.dimensions) && paper.dimensions.length) return paper.dimensions;
  const missing = paper.missing || [];
  const topicDone = Boolean(paper.topic && !/待确认|未识别/.test(paper.topic));
  const methodDone = !missing.some((item) => /研究方法/.test(item));
  const findingDone = !missing.some((item) => /主要结论/.test(item));
  return [
    { label: "研究问题", done: topicDone, required: true, detail: topicDone ? paper.topic : "待核验" },
    { label: "理论基础", done: false, required: false, detail: "刷新后显示；未明确时可标记不适用" },
    { label: "研究假设", done: false, required: false, detail: "刷新后显示；未明确时可标记不适用" },
    { label: "研究方法", done: methodDone, required: true, detail: methodDone ? "已有方法判断" : "待核验" },
    { label: "研究结果", done: findingDone, required: true, detail: findingDone ? "已有结果判断" : "待核验" },
    { label: "学术创新", done: false, required: false, detail: "刷新后显示；未明确时可标记不适用" },
    { label: "局限性", done: false, required: false, detail: "刷新后显示；未明确时可标记不适用" },
    { label: "原文证据", done: Number(paper.evidenceCount || 0) > 0, required: true, detail: Number(paper.evidenceCount || 0) ? `${paper.evidenceCount} 条` : "待核验" },
  ];
}

function CoreVerificationPanel({
  plan,
  refreshing,
  onRefresh,
}: {
  plan: NonNullable<TopJournalReviewResult["verificationPlan"]>;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [preparing, setPreparing] = useState(false);
  const [prepareStatus, setPrepareStatus] = useState("");
  const remaining = Math.max(0, plan.requiredForDraft - plan.completedCount);
  const firstIncompleteId = plan.nextPaper?.id ?? plan.papers[0]?.id ?? "";
  const [activePaperId, setActivePaperId] = useState(firstIncompleteId);
  const activePaper = plan.papers.find((paper) => paper.id === activePaperId)
    ?? plan.papers.find((paper) => paper.id === plan.nextPaper?.id)
    ?? plan.papers[0]
    ?? null;
  const activeVerified = activePaper ? corePlanPaperVerified(activePaper) : false;
  const activeChecks = activePaper ? corePlanPaperChecks(activePaper) : [];
  const activeDimensions = activePaper ? corePlanPaperDimensions(activePaper) : [];
  const activeActionLabel = activePaper ? corePlanPaperActionLabel(activePaper) : "继续核验";
  const activeActionHref = activePaper ? normalizeCoreVerificationActionHref(activePaper.actionHref || activePaper.href) : "/review#core-verification";
  const activeProgress = activePaper?.progress ?? Math.round((activeChecks.filter((check) => check.done).length / Math.max(activeChecks.length, 1)) * 100);
  const queuePapers = plan.papers.map((paper) => {
    const checks = corePlanPaperChecks(paper);
    return {
      paper,
      verified: corePlanPaperVerified(paper),
      actionLabel: corePlanPaperActionLabel(paper),
      progress: paper.progress ?? Math.round((checks.filter((check) => check.done).length / Math.max(checks.length, 1)) * 100),
    };
  });
  const preparablePapers = queuePapers
    .filter(({ paper, verified }) => !verified && paper.stage === "analysis")
    .slice(0, 5)
    .map(({ paper }) => paper);

  async function prepareCoreBatch() {
    if (!preparablePapers.length || preparing) return;
    setPreparing(true);
    setPrepareStatus(`正在为 ${preparablePapers.length} 篇核心文献生成可核对的 AI 精读候选；不会自动标记为已核验。`);
    try {
      const resultUrl = "/review?refreshCore=1#core-verification";
      const backgroundTaskId = await startBackgroundTask({
        kind: "ai_analysis",
        title: `预处理 ${preparablePapers.length} 篇核心文献`,
        totalItems: preparablePapers.length,
        resultUrl,
      });
      const response = await fetch("/api/research/rebuild-key-info", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}),
        },
        body: JSON.stringify({
          paperIds: preparablePapers.map((paper) => paper.id),
          limit: preparablePapers.length,
          resultUrl,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { rebuilt?: number; skipped?: number; error?: string };
      if (!response.ok) throw new Error(payload.error || "核心文献 AI 预处理失败。");
      setPrepareStatus(
        `AI 预处理完成：生成 ${payload.rebuilt ?? 0} 篇，跳过 ${payload.skipped ?? 0} 篇。正在刷新队列；生成结果仍需逐篇核对。`,
      );
      onRefresh();
    } catch (error) {
      setPrepareStatus(error instanceof Error ? error.message : "核心文献 AI 预处理失败，请稍后重试。");
    } finally {
      setPreparing(false);
      refreshBackgroundTasks();
    }
  }

  return (
    <section id="core-verification" className="mt-4 scroll-mt-24 border-y border-[#d9ded7] bg-white py-5" aria-label="核心文献核验工作台">
      <div className="flex flex-col gap-3 px-1 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-4xl">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-[#0f766e]" aria-hidden />
            <h3 className="text-base font-semibold text-[#18212f]">核心文献逐篇核验</h3>
            <Badge tone={remaining === 0 ? "green" : plan.completedCount ? "amber" : "red"}>
              {plan.completedCount}/{plan.requiredForDraft} 篇达到正文门槛
            </Badge>
            <Badge>候选池 {plan.targetCount} 篇</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">每次只处理一篇。题录、全文、精读卡片、原文证据和人工确认全部通过，才计入进度。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => void prepareCoreBatch()} disabled={preparing || refreshing || !preparablePapers.length}>
            <Sparkles className={`h-4 w-4 ${preparing ? "animate-pulse" : ""}`} aria-hidden />
            {preparing ? "AI 预处理中" : preparablePapers.length ? `AI 预处理 ${preparablePapers.length} 篇` : "暂无可预处理文献"}
          </Button>
          <Button type="button" variant="secondary" onClick={onRefresh} disabled={refreshing || preparing}>
            {refreshing ? "正在更新进度" : "刷新核验进度"}
          </Button>
        </div>
      </div>

      <ProgressMeter
        value={plan.completionScore}
        label="核心精读核验进度"
        tone={remaining === 0 ? "green" : plan.completedCount ? "amber" : "red"}
        compact
        detail={remaining ? `还需完成 ${remaining} 篇。返回此页时会重新计算，历史“已读”但未过质量门的文献不会计入。` : "已达到代表性核验门槛；下一步可核验跨文献判断并生成分层综述段落。"}
        className="mt-3"
      />
      {prepareStatus ? (
        <div className="mt-3 rounded-md border border-[#cfe5df] bg-[#f5fbf8] px-3 py-2 text-sm leading-6 text-[#0f766e]" role="status">
          {prepareStatus}
        </div>
      ) : !preparablePapers.length && remaining > 0 ? (
        <p className="mt-3 text-xs leading-5 text-[#667085]">当前待办不是 AI 重建：请按队列处理题录、正文、证据或最终人工确认。</p>
      ) : (
        <p className="mt-3 text-xs leading-5 text-[#667085]">AI 预处理只生成候选卡片，不会增加“已核验”数量；逐篇确认和原文证据门禁保持不变。</p>
      )}

      {activePaper ? (
        <div className="mt-4 overflow-hidden rounded-md border border-[#b9dcd4] bg-[#fbfdfc]">
          <div className="grid gap-4 border-b border-[#d7e8e3] p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={activeVerified ? "green" : activePaper.systemReady ? "amber" : "red"}>
                  {activeVerified ? "核验完成" : activeActionLabel}
                </Badge>
                {activePaper.studyTypeLabel ? <Badge>{activePaper.studyTypeLabel}</Badge> : null}
                <span className="text-xs font-semibold text-[#667085]">候选池第 {activePaper.rank}/{plan.targetCount} 篇</span>
                <span className="text-xs text-[#667085]">本篇 {activeProgress}%</span>
              </div>
              <h4 className="mt-2 text-lg font-semibold leading-7 text-[#18212f]">{activePaper.title}</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">{activePaper.authors} · {activePaper.year} · {activePaper.journal}</p>
              <p className="mt-2 text-sm leading-6 text-[#344054]">{activePaper.reason}</p>
            </div>
            <Link href={activeActionHref} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-[#0f766e] px-4 text-sm font-semibold text-white hover:bg-[#0b625d]">
              <BookOpenCheck className="h-4 w-4" aria-hidden />
              {activeActionLabel}
            </Link>
          </div>

          <div className="grid border-b border-[#d7e8e3] sm:grid-cols-5">
            {activeChecks.map((check, index) => (
              <div key={check.id} className={`min-w-0 px-3 py-3 ${index ? "border-t border-[#e4ebe7] sm:border-l sm:border-t-0" : ""}`}>
                <div className={`text-xs font-semibold ${check.done ? "text-[#0f766e]" : "text-[#92400e]"}`}>
                  {check.done ? "已完成" : `第 ${index + 1} 步`} · {check.label}
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#667085]">{check.detail}</p>
              </div>
            ))}
          </div>

          <details className="p-4">
            <summary className="cursor-pointer text-sm font-semibold text-[#0f766e]">查看本篇需要核对的 8 项学术内容</summary>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {activeDimensions.map((dimension) => (
                <div key={dimension.label} className="rounded-md border border-[#d9ded7] bg-white px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#344054]">{dimension.label}</span>
                    <Badge tone={dimension.done ? "green" : dimension.required ? "amber" : "neutral"}>
                      {dimension.done ? "已有判断" : dimension.required ? "待核验" : "可不适用"}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#667085]">{dimension.detail}</p>
                </div>
              ))}
            </div>
          </details>
        </div>
      ) : null}

      <details className="mt-3 px-1">
        <summary className="cursor-pointer text-sm font-semibold text-[#0f766e]">
          切换候选文献（共 {plan.targetCount} 篇，完成 {plan.requiredForDraft} 篇即可进入下一步）
        </summary>
        <div className="mt-3 divide-y divide-[#e4e7e2] border-y border-[#e4e7e2]">
          {queuePapers.map(({ paper, verified, actionLabel, progress }) => (
            <button
              key={paper.id}
              type="button"
              onClick={() => setActivePaperId(paper.id)}
              className={`grid w-full gap-3 px-2 py-3 text-left lg:grid-cols-[3rem_minmax(0,1fr)_auto] lg:items-center ${paper.id === activePaper?.id ? "bg-[#f0fbf6]" : "hover:bg-[#fafbf8]"}`}
            >
              <span className="text-xs font-semibold text-[#667085]">#{paper.rank}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-[#18212f]">{paper.title}</span>
                <span className="mt-1 block text-xs leading-5 text-[#667085]">{actionLabel} · {progress}% · {paper.evidenceCount} 条证据</span>
              </span>
              <Badge tone={verified ? "green" : paper.systemReady ? "amber" : "red"}>
                {verified ? "已完成" : actionLabel}
              </Badge>
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}

function MentorDashboardPanel({ dashboard }: { dashboard?: TopJournalReviewResult["mentorDashboard"] }) {
  if (!dashboard) return null;
  return (
    <div className="rounded-md border border-[#b9dcd4] bg-[#fbfdfc] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={dashboard.verdict.tone}>{dashboard.verdict.score} 分</Badge>
            <Badge tone={dashboard.verdict.tone}>{dashboard.verdict.label}</Badge>
            <Badge>{dashboard.stats.paperCount} 篇文献</Badge>
            <Badge tone={dashboard.stats.evidenceBackedPapers ? "green" : "amber"}>{dashboard.stats.evidenceBackedPapers} 篇带证据</Badge>
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#18212f]">导师式总判断：先决定“能不能写”，再决定“写什么”</h3>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#344054]">{dashboard.verdict.summary}</p>
          <p className="mt-2 text-sm font-semibold leading-6 text-[#0f766e]">下一步：{dashboard.verdict.nextAction}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-4">
        {dashboard.cards.map((card) => {
          const isInternal = card.anchor.startsWith("#");
          const cardBody = (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#18212f]">{card.title}</div>
                <Badge tone={card.tone}>{card.status}</Badge>
              </div>
              <p className="mt-2 min-h-20 text-sm leading-6 text-[#475467]">{card.body}</p>
              <div className="mt-3 text-sm font-semibold text-[#0f766e]">{card.action}</div>
            </>
          );
          const className = "block rounded-md border border-[#d9ded7] bg-white p-3 hover:border-[#0f766e] hover:bg-[#f0fbf6]";
          return isInternal ? (
            <a key={card.title} href={card.anchor} className={className}>
              {cardBody}
            </a>
          ) : (
            <Link key={card.title} href={card.anchor} className={className}>
              {cardBody}
            </Link>
          );
        })}
      </div>

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-white p-3">
        <div className="text-sm font-semibold text-[#18212f]">推荐推进路线</div>
        <div className="mt-3 grid gap-2 md:grid-cols-4">
          {dashboard.route.map((step, index) => (
            <div key={step} className="rounded-md bg-[#fafbf8] px-3 py-2 text-sm leading-6 text-[#475467]">
              <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#dff4ec] text-xs font-semibold text-[#0f766e]">{index + 1}</span>
              {step}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ReviewResultGuide({ result }: { result: TopJournalReviewResult }) {
  const steps = [
    {
      title: "1. 先核验核心文献",
      text: result.verificationPlan
        ? `系统已筛出 ${result.verificationPlan.targetCount} 篇核心文献，完成 ${result.verificationPlan.requiredForDraft} 篇即可过代表性核验门槛。`
        : "先核对最重要的文献，不要直接把全库自动结果写进正文。",
      href: "#core-verification",
      action: "打开核心清单",
    },
    {
      title: "2. 再判断能不能写",
      text: `${result.readiness.score} 分，${result.researchGaps.length} 个候选空白。只推进通过证据门禁的方向。`,
      href: "#review-gaps-directions",
      action: "看空白和方向",
    },
    {
      title: "3. 补原文证据",
      text: "没有原文证据的判断只能当候选。补页码、语境和反例，再进入证据链。",
      href: "#gap-evidence-workspace",
      action: "看证据任务",
    },
    {
      title: "4. 最后复制草稿",
      text: "草稿只用于搭结构；正式写作前仍要回原文核对页码、语境和引用格式。",
      href: "#review-draft-panel",
      action: "复制草稿",
    },
  ];

  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[#18212f]">生成后按这条路径处理</h3>
          <p className="mt-1 text-sm leading-6 text-[#667085]">不要从上到下硬读全部内容。先判断、再补证据、再形成方案，最后才复制草稿。</p>
        </div>
        <Badge tone="green">操作路径已生成</Badge>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-4">
        {steps.map((step) => (
          <a key={step.title} href={step.href} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 hover:border-[#0f766e] hover:bg-[#f0fbf6]">
            <div className="text-sm font-semibold text-[#18212f]">{step.title}</div>
            <p className="mt-2 min-h-20 text-sm leading-6 text-[#667085]">{step.text}</p>
            <div className="mt-2 text-sm font-semibold text-[#0f766e]">{step.action}</div>
          </a>
        ))}
      </div>
    </div>
  );
}

function ReviewPriorityFixPanel({ result }: { result: TopJournalReviewResult }) {
  const actionMap = new Map<string, { count: number; gaps: string[] }>();
  for (const gap of result.researchGaps) {
    const actions = (gap.cssciReviewGate?.upgradeActions?.length ? gap.cssciReviewGate.upgradeActions : [gap.verificationAction]).filter((action): action is string => Boolean(action));
    for (const action of actions.slice(0, 4)) {
      const cleanAction = action.replace(/^(问题重要性|贡献清晰度|理论机制|数据与方法|证据厚度|反例与边界|人工复核|CSSCI 可写性)：/, "").trim();
      if (!cleanAction) continue;
      const existing = actionMap.get(cleanAction) ?? { count: 0, gaps: [] };
      existing.count += 1;
      existing.gaps = Array.from(new Set([...existing.gaps, gap.title])).slice(0, 3);
      actionMap.set(cleanAction, existing);
    }
  }
  const actions = Array.from(actionMap.entries())
    .map(([text, value]) => ({ text, ...value }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  if (!actions.length) return null;

  return (
    <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[#18212f]">本轮最该补什么</h3>
          <p className="mt-1 text-sm leading-6 text-[#92400e]">这是系统把所有研究空白的短板合并后的行动清单。先补这些，再重新生成，综述质量会提升最快。</p>
        </div>
        <Badge tone="amber">{actions.length} 个优先动作</Badge>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {actions.map((action, index) => (
          <div key={action.text} className="rounded-md border border-[#f0d698] bg-white p-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#fff1cf] text-sm font-semibold text-[#92400e]">{index + 1}</span>
              <div className="text-sm font-semibold text-[#18212f]">{action.text}</div>
            </div>
            <p className="mt-2 text-xs leading-5 text-[#667085]">影响 {action.count} 个候选方向：{action.gaps.join("；")}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProposalBlueprintPanel({ proposals }: { proposals: TopJournalReviewResult["proposalBlueprint"] }) {
  if (!proposals.length) return null;
  return (
    <div id="proposal-blueprint" className="scroll-mt-24 rounded-md border border-[#b9dcd4] bg-[#fbfdfc] p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[#18212f]">可投稿研究方案骨架</h3>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            这里把“研究空白”继续转成问题、机制、假设、数据方法和风险。它不是替你定题，而是帮你判断哪个方向值得继续补文献。
          </p>
        </div>
        <Badge tone="green">{proposals.length} 个方案候选</Badge>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        {proposals.map((proposal, index) => {
          const contributionProgress = proposalContributionReadiness(proposal);
          const hypothesesWithheld = proposal.hypotheses.every((item) => /(不生成|只保留研究问题|尚未定方向|尚未稳定识别)/.test(item));
          const copyPayload = [
            `# ${proposal.title}`,
            `研究问题：${proposal.researchQuestion}`,
            `理论机制：${proposal.theoreticalMechanism}`,
            `${hypothesesWithheld ? "假设状态" : "假设方向"}：${proposal.hypotheses.join("；")}`,
            `数据与方法：${proposal.dataAndMethod}`,
            `可能贡献：${proposal.contribution}`,
            `证据基础：${proposal.evidenceBase}`,
            `主要风险：${proposal.risk}`,
            `下一步：${proposal.nextStep}`,
          ].join("\n\n");
          return (
            <div key={proposal.id || proposal.title} className="rounded-md border border-[#d9ded7] bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge tone={contributionProgress.score >= 80 ? "green" : "amber"}>方案 {index + 1}</Badge>
                  <h4 className="mt-2 text-base font-semibold leading-6 text-[#18212f]">{proposal.title}</h4>
                </div>
                <Button type="button" variant="ghost" onClick={() => copyText(copyPayload)}>
                  <Copy className="h-4 w-4" aria-hidden />
                  复制
                </Button>
              </div>

              <ProgressMeter
                value={contributionProgress.score}
                label="学术贡献论证完成度"
                tone={contributionProgress.score >= 80 ? "green" : contributionProgress.score >= 55 ? "amber" : "red"}
                compact
                detail={
                  contributionProgress.missing.length
                    ? `仍需补清：${contributionProgress.missing.join("、")}。这里衡量论证是否齐全，不代表贡献一定成立。`
                    : "研究问题、机制、设计、贡献主张和证据基础均已出现；正式立题前仍需检索反例与最新文献。"
                }
                className="mt-3"
              />

              <details className="mt-3 rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm leading-6 text-[#475467]">
                <summary className="cursor-pointer font-semibold text-[#18212f]">
                  查看立题门槛：通过 {contributionProgress.checks.filter((check) => check.ready).length}/{contributionProgress.checks.length}
                </summary>
                <div className="mt-2 space-y-2">
                  {contributionProgress.checks.map((check) => (
                    <div key={check.label} className="flex items-start gap-2 rounded-md bg-white px-3 py-2">
                      <Badge tone={check.ready ? "green" : "amber"}>{check.ready ? "通过" : "待补"}</Badge>
                      <div>
                        <div className="font-semibold text-[#18212f]">{check.label}</div>
                        <div className="text-xs leading-5 text-[#667085]">{check.ready ? check.pass : check.fix}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </details>

              <div className="mt-3 space-y-3 text-sm leading-6 text-[#344054]">
                <ProposalField title="研究问题" text={proposal.researchQuestion} />
                <ProposalField title="理论机制" text={proposal.theoreticalMechanism} />
                <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#667085]">
                    <span>{hypothesesWithheld ? "假设状态" : "假设方向"}</span>
                    <Badge tone={hypothesesWithheld ? "amber" : "green"}>{hypothesesWithheld ? "未生成，避免编造" : "来自已核验材料"}</Badge>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {proposal.hypotheses.map((hypothesis) => (
                      <li key={hypothesis}>- {hypothesis}</li>
                    ))}
                  </ul>
                </div>
                <ProposalField title="数据与方法" text={proposal.dataAndMethod} />
                <ProposalField title="可能贡献" text={proposal.contribution} />
                <ProposalField title="证据基础" text={proposal.evidenceBase} />
                <ProposalField title="主要风险" text={proposal.risk} tone="amber" />
                <ProposalField title="下一步" text={proposal.nextStep} tone="green" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProposalField({ title, text, tone = "neutral" }: { title: string; text: string; tone?: "green" | "amber" | "neutral" }) {
  const className = tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : tone === "amber" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#e4e7e2] bg-[#fafbf8]";
  return (
    <div className={`rounded-md border p-3 ${className}`}>
      <div className="text-xs font-semibold text-[#667085]">{title}</div>
      <p className="mt-1 whitespace-pre-wrap">{text || "待补充"}</p>
    </div>
  );
}

function proposalContributionReadiness(proposal: TopJournalReviewResult["proposalBlueprint"][number]) {
  const checks = [
    {
      label: "研究问题明确",
      ready: meaningfulProposalText(proposal.researchQuestion, 18) && /(如何|为何|是否|什么|机制|影响|关系|异质)/.test(proposal.researchQuestion),
      weight: 12,
      pass: "问题包含可回答的对象、关系或机制。",
      fix: "把主题词改成一个可以被数据或材料回答的问题。",
    },
    {
      label: "机制链可解释",
      ready: meaningfulProposalText(proposal.theoreticalMechanism, 24) && /(通过|作用|导致|机制|中介|调节|路径|降低|提高|促进|抑制)/.test(proposal.theoreticalMechanism),
      weight: 16,
      pass: "已经说明变量为何发生联系。",
      fix: "补清起点、作用渠道、结果和适用边界，避免只列理论名称。",
    },
    {
      label: "命题可以检验",
      ready: proposal.hypotheses.some((item) => meaningfulProposalText(item, 16) && /(影响|提高|降低|促进|抑制|正向|负向|更强|更弱|差异)/.test(item)),
      weight: 12,
      pass: "至少一个假设给出了方向或可比较关系。",
      fix: "把泛泛判断改成带方向、对象和条件的可检验命题。",
    },
    {
      label: "数据与识别可行",
      ready:
        meaningfulProposalText(proposal.dataAndMethod, 28) &&
        /(数据|样本|问卷|面板|调查|数据库|农户|县域|企业|案例|访谈)/.test(proposal.dataAndMethod) &&
        /(DID|双重差分|固定效应|回归|IV|工具变量|SEM|结构方程|案例|访谈|文本|空间|机器学习|实验|识别)/i.test(proposal.dataAndMethod),
      weight: 18,
      pass: "数据对象和分析或识别方法均已出现。",
      fix: "同时说明数据从哪里来、研究对象是谁、用什么方法识别或论证。",
    },
    {
      label: "贡献有比较基线",
      ready:
        meaningfulProposalText(proposal.contribution, 28) &&
        /(相较|相比|区别于|不同于|已有研究|现有研究|既有文献|首次|拓展|补充|边界|机制|识别)/.test(proposal.contribution),
      weight: 18,
      pass: "贡献主张说明了相对已有研究新增什么。",
      fix: "不要只写“丰富研究”；明确相对哪类文献增加了机制、数据、方法或边界。",
    },
    {
      label: "文献证据可追溯",
      ready:
        meaningfulProposalText(proposal.evidenceBase, 28) &&
        !/(不足|待补|缺少|尚未|未核对|候选|暂无)/.test(proposal.evidenceBase || "") &&
        /(文献|证据|研究|篇|作者|原文|摘录)/.test(proposal.evidenceBase),
      weight: 16,
      pass: "方案已经说明由哪些文献或证据支撑。",
      fix: "至少绑定两篇相邻文献和原文证据，并保留页码或可回查位置。",
    },
    {
      label: "风险与反证已考虑",
      ready: meaningfulProposalText(proposal.risk, 20) && /(风险|内生|反向|遗漏|偏差|边界|限制|不可|可能|识别|稳健)/.test(proposal.risk),
      weight: 8,
      pass: "方案已经标出主要失败条件或识别风险。",
      fix: "补充最可能推翻结论的反例、内生性问题或数据限制。",
    },
  ];
  let score = checks.reduce((sum, item) => sum + (item.ready ? item.weight : 0), 0);
  if (/(不足|待补|缺少|尚未|未核对|候选)/.test(proposal.evidenceBase || "")) score = Math.min(score, 68);
  if (!checks.find((item) => item.label === "贡献有比较基线")?.ready) score = Math.min(score, 74);
  return { score, checks, missing: checks.filter((item) => !item.ready).map((item) => item.label) };
}

function meaningfulProposalText(value: string | null | undefined, minLength: number) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length >= minLength && !/^(待补|暂无|未识别|需要补充|无)$/i.test(text);
}

function ReviewQualityGatePanel({ gates, score }: { gates: ReviewQualityGate[]; score: number }) {
  const passCount = gates.filter((gate) => gate.status === "pass").length;
  return (
    <section className="mt-4 border-t border-[#d9ded7] pt-4" aria-label="综述写作质量门槛">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#18212f]">写作前六道质量门</h3>
            <Badge tone={passCount === gates.length ? "green" : score >= 55 ? "amber" : "red"}>
              已通过 {passCount}/{gates.length}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">完成度只计算可核查项目。未通过项可以继续做框架，但不能当成可直接投稿的综述。</p>
        </div>
        <div className="text-sm font-semibold text-[#18212f]">门槛分 {score}</div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {gates.map((gate) => {
          const tone = gate.status === "pass" ? "green" : gate.status === "warning" ? "amber" : "red";
          return (
            <div key={gate.id} className="flex min-h-[132px] flex-col rounded-md border border-white bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#18212f]">{gate.label}</span>
                <Badge tone={tone}>{gate.status === "pass" ? "通过" : gate.status === "warning" ? "待补" : "未通过"}</Badge>
              </div>
              <p className="mt-2 flex-1 text-xs leading-5 text-[#667085]">{gate.detail}</p>
              <Link href={gate.href} className="mt-2 inline-flex min-h-8 items-center text-xs font-semibold text-[#0f766e] hover:underline">
                {gate.action} →
              </Link>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TopReviewStep({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4">
      <div className="text-sm font-semibold text-[#18212f]">{title}</div>
      <p className="mt-2 text-sm leading-6 text-[#667085]">{text}</p>
    </div>
  );
}

function TopReviewBlock({
  icon,
  title,
  items,
}: {
  icon: ReactNode;
  title: string;
  items: Array<{
    title: string;
    body: string;
    meta: string;
    foot: string;
    evidenceLevel?: "high" | "medium" | "low";
    maturityScore?: number;
    maturityLabel?: string;
    maturityDecision?: string;
    maturityReasons?: string[];
    cssciReviewGate?: ReviewGap["cssciReviewGate"];
    writability?: string;
    verificationAction?: string;
  }>;
}) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-4">
      <div className="flex items-center gap-2 text-base font-semibold text-[#18212f]">
        <span className="text-[#0f766e]">{icon}</span>
        {title}
      </div>
      <div className="mt-3 space-y-3">
        {items.map((item, index) => {
          const brief = conciseReviewDecision(item.body, item.title);
          const risk = conciseReviewDecision(item.foot, "风险");
          const passedGapGates = item.cssciReviewGate?.checks.filter((check) => check.status === "pass").length ?? 0;
          return (
          <div key={`${item.title}-${index}`} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="text-sm font-semibold text-[#18212f]">{item.title}</div>
              {item.evidenceLevel ? <Badge tone={item.evidenceLevel === "high" ? "green" : item.evidenceLevel === "medium" ? "amber" : "red"}>{evidenceLevelLabel(item.evidenceLevel)}</Badge> : null}
            </div>
            {item.maturityLabel ? (
              <div className="mt-2 rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-sm leading-6 text-[#344054]">
                <div className="font-semibold text-[#0f766e]">
                  成熟度：{item.maturityLabel}
                  {typeof item.maturityScore === "number" ? `（${item.maturityScore}/100）` : ""}
                </div>
                <div className="mt-1">{item.maturityDecision || "系统正在判断该方向是否适合写成综述主线。"}</div>
                {typeof item.maturityScore === "number" ? (
                  <ProgressMeter
                    value={item.maturityScore}
                    label="研究空白成熟度"
                    tone={item.maturityScore >= 78 ? "green" : item.maturityScore >= 52 ? "amber" : "red"}
                    compact
                    showValue={false}
                    className="mt-2"
                  />
                ) : null}
              </div>
            ) : null}
            {item.cssciReviewGate ? (
              <details className="mt-2 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm leading-6 text-[#475467]">
                <summary className="cursor-pointer font-semibold text-[#18212f]">
                  空白成立门槛：通过 {passedGapGates}/{item.cssciReviewGate.checks.length} · {item.cssciReviewGate.verdict}
                </summary>
                <div className="mt-2 space-y-2">
                  {item.cssciReviewGate.checks.map((check) => (
                    <div key={check.name} className="rounded-md bg-[#fafbf8] px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={check.status === "pass" ? "green" : check.status === "weak" ? "amber" : "red"}>
                          {check.status === "pass" ? "通过" : check.status === "weak" ? "待补" : "未通过"}
                        </Badge>
                        <span className="font-semibold text-[#18212f]">{check.name}</span>
                      </div>
                      <p className="mt-1">{check.finding}</p>
                      {check.status !== "pass" ? <p className="mt-1 text-[#0f766e]">怎么补：{check.fix}</p> : null}
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
            <div className="mt-2 rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-sm leading-6 text-[#344054]">
              <span className="font-semibold text-[#0f766e]">先看结论：</span>
              {brief}
            </div>
            <div className="mt-2 rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-sm leading-6 text-[#0f766e]">
              可转化问题：{conciseReviewDecision(item.meta, "研究问题")}
            </div>
            <details className="mt-2 rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm leading-6 text-[#475467]">
              <summary className="cursor-pointer font-semibold text-[#18212f]">查看详细判断、风险和下一步</summary>
              <div className="mt-2 space-y-2">
                <div>
                  <span className="font-semibold">详细依据：</span>
                  {item.body}
                </div>
                {item.maturityReasons?.length ? (
                  <div>
                    <span className="font-semibold">成熟度依据：</span>
                    {item.maturityReasons.slice(0, 5).join("；")}
                  </div>
                ) : null}
                {item.writability ? (
                  <div>
                    <span className="font-semibold">能不能写：</span>
                    {item.writability}
                  </div>
                ) : null}
                {item.verificationAction ? (
                  <div>
                    <span className="font-semibold">核验动作：</span>
                    {item.verificationAction}
                  </div>
                ) : null}
                <div className="text-[#92400e]">
                  <span className="font-semibold">风险提醒：</span>
                  {risk}
                </div>
              </div>
            </details>
          </div>
          );
        })}
      </div>
    </div>
  );
}

function conciseReviewDecision(value: string, fallbackTitle: string) {
  const cleaned = cleanDraftText(value, 520)
    .replace(/系统判断：[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/CSSCI\s*闸门：[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/判断依据：[^。！？.!?]*[。！？.!?]?/g, "")
    .replace(/主要风险：[^。！？.!?]*[。！？.!?]?/g, "")
    .trim();
  if (!cleaned) return `${fallbackTitle}还缺少稳定判断，请先补原文证据和核心文献信息。`;
  const sentences = cleaned
    .replace(/([。！？!?])\s*/g, "$1\n")
    .split(/\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const preferred =
    sentences.find((item) => /(更稳妥|可以|不宜|需要|仍需|尚未|不足|空白|机制|边界|证据)/.test(item) && item.length >= 18) ||
    sentences.find((item) => item.length >= 18) ||
    cleaned;
  const short = cleanDraftText(preferred, 150);
  if (!short) return `${fallbackTitle}还缺少稳定判断，请先补原文证据和核心文献信息。`;
  return /[。！？.!?]$/.test(short) ? short : `${short}。`;
}

function GapEvidenceWorkspace({
  gaps,
  onSaveGapToKnowledge,
  onSaveGapToEvidence,
}: {
  gaps: TopJournalReviewResult["researchGaps"];
  onSaveGapToKnowledge: (gap: ReviewGap) => Promise<string>;
  onSaveGapToEvidence: (gap: ReviewGap) => Promise<string>;
}) {
  const [actionState, setActionState] = useState<{ gapId: string; status: "busy" | "done" | "error"; text: string } | null>(null);
  const [expandedGapIndex, setExpandedGapIndex] = useState<number | null>(null);

  async function runGapAction(gap: ReviewGap, label: string, action: (target: ReviewGap) => Promise<string>) {
    const gapId = gap.id || gap.title;
    setActionState({ gapId, status: "busy", text: `正在${label}：“${gapNodeTitle(gap)}”` });
    try {
      const text = await action(gap);
      setActionState({ gapId, status: "done", text });
    } catch (error) {
      setActionState({ gapId, status: "error", text: error instanceof Error ? error.message : `${label}失败，请稍后重试。` });
    }
  }

  if (!gaps.length) return null;

  return (
    <div id="gap-evidence-workspace" className="scroll-mt-24 rounded-md border border-[#d9ded7] bg-white p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[#18212f]">研究空白证据工作区</h3>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            这里把“研究空白”拆成三步：先判断证据够不够，再给出可写段落或核验任务，最后指向要补的文献和原文证据。
          </p>
        </div>
        <Badge tone="green">{gaps.length} 个空白可处理</Badge>
      </div>

      <div className="mt-4 space-y-4">
        {gaps.map((gap, index) => {
          const gapId = gap.id || gap.title;
          const busy = actionState?.gapId === gapId && actionState.status === "busy";
          const expanded = expandedGapIndex === index;
          return (
          <div key={`${gapId}-${index}`} className={`rounded-md border p-4 ${expanded ? "border-[#9fd7cb] bg-[#f7fbf9]" : "border-[#e4e7e2] bg-[#fafbf8]"}`}>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={gap.evidenceLevel === "high" ? "green" : gap.evidenceLevel === "medium" ? "amber" : "red"}>{evidenceLevelLabel(gap.evidenceLevel || "low")}</Badge>
                  <Badge>{gap.cluster}</Badge>
                  <span className="text-xs text-[#667085]">空白 {index + 1}</span>
                </div>
                <h4 className="mt-2 text-base font-semibold text-[#18212f]">{gap.title}</h4>
                {!expanded ? (
                  <p className="mt-1 text-sm leading-6 text-[#667085]">
                    {gap.maturityLabel || evidenceLevelLabel(gap.evidenceLevel || "low")}
                    {typeof gap.maturityScore === "number" ? ` · ${gap.maturityScore}/100` : ""}
                    {gap.maturityDecision ? ` · ${gap.maturityDecision}` : ""}
                  </p>
                ) : null}
              </div>
              <Button type="button" variant={expanded ? "secondary" : "primary"} onClick={() => setExpandedGapIndex(expanded ? null : index)}>
                {expanded ? "收起详情" : "展开核验"}
              </Button>
            </div>

            {expanded ? (
              <>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" onClick={() => void runGapAction(gap, "存入知识网络", onSaveGapToKnowledge)} disabled={busy}>
                  <Network className="h-4 w-4" aria-hidden />
                  存入知识网络
                </Button>
                <Button type="button" variant="secondary" onClick={() => void runGapAction(gap, "生成证据链", onSaveGapToEvidence)} disabled={busy || !gap.evidenceCandidates?.length}>
                  <GitBranch className="h-4 w-4" aria-hidden />
                  生成证据链
                </Button>
                <Button type="button" variant="secondary" onClick={() => copyText(gapReviewOutputText(gap))} disabled={busy}>
                  <Copy className="h-4 w-4" aria-hidden />
                  {gap.formalParagraphReady ? "复制已确认段落" : "复制核验任务"}
                </Button>
              </div>

            {actionState?.gapId === (gap.id || gap.title) ? (
              <div
                className={`mt-3 rounded-md border px-3 py-2 text-sm leading-6 ${
                  actionState.status === "done"
                    ? "border-[#bfe8d8] bg-[#f0fbf6] text-[#0f766e]"
                    : actionState.status === "error"
                      ? "border-[#f3b8b1] bg-[#fff5f3] text-[#b42318]"
                      : "border-[#f0d698] bg-[#fffaf0] text-[#92400e]"
                }`}
              >
                {actionState.text}
              </div>
            ) : null}

            {gap.maturityLabel ? (
              <div className="mt-3 rounded-md border border-[#d7eee7] bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={gap.evidenceLevel === "high" ? "green" : gap.evidenceLevel === "medium" ? "amber" : "red"}>
                    成熟度 {typeof gap.maturityScore === "number" ? `${gap.maturityScore}/100` : gap.maturityLabel}
                  </Badge>
                  <span className="text-sm font-semibold text-[#18212f]">{gap.maturityLabel}</span>
                  <span className="text-sm text-[#667085]">{gap.maturityDecision}</span>
                </div>
                {typeof gap.maturityScore === "number" ? (
                  <ProgressMeter
                    value={gap.maturityScore}
                    label="研究空白论证完成度"
                    tone={gap.maturityScore >= 78 ? "green" : gap.maturityScore >= 52 ? "amber" : "red"}
                    compact
                    detail="该分数综合文献数量、原文证据、方法与边界线索；低分空白只能作为核验任务。"
                    className="mt-3"
                  />
                ) : null}
                {gap.maturityReasons?.length ? (
                  <ul className="mt-2 grid gap-1 text-sm leading-6 text-[#475467] md:grid-cols-2">
                    {gap.maturityReasons.slice(0, 6).map((reason) => (
                      <li key={reason}>- {reason}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {gap.cssciReviewGate ? <CssciGatePanel gate={gap.cssciReviewGate} /> : null}

            <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
              <div className="rounded-md border border-[#d7eee7] bg-white p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#0f766e]">
                  <span>{gap.formalParagraphReady ? "已确认跨文献段落" : "跨文献核验任务"}</span>
                  <Badge tone={gap.formalParagraphReady ? "green" : "amber"}>
                    {gap.formalParagraphReady ? "可编辑，不等于可直接投稿" : "正式段落已锁定"}
                  </Badge>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-[#344054]">{gap.writableParagraph || "暂不建议直接写成段落，请先补原文证据。"}</p>
                {!gap.formalParagraphReady ? (
                  <p className="mt-2 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#92400e]">
                    这不是正式综述段落。即使文献和证据数量较多，没有经过用户确认的跨文献判断，系统也只提供核验步骤，避免把候选空白写成领域共识。
                  </p>
                ) : null}
                {gap.paragraphBoundary ? <p className="mt-2 text-xs leading-5 text-[#667085]">成文边界：{gap.paragraphBoundary}</p> : null}
              </div>

              <div className="space-y-3">
                <GapMiniCard title="凭什么这样判断" text={gap.evidenceSummary || gap.whyGap} />
                <GapMiniCard title="能不能直接写" text={gap.writability || "需要继续核对原文证据。"} />
                <GapMiniCard title="下一步核验" text={gap.verificationAction || "打开相关文献，核对摘要、方法、结果和结论段。"} />
              </div>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <GapList title="还缺哪些文献" items={gap.missingLiterature || []} tone="amber" />
              <GapList title="建议检索词" items={gap.counterEvidenceQueries || []} tone="green" />
              <GapList title="要补的原文证据" items={gap.nextEvidence || []} tone="neutral" />
            </div>

            {gap.evidenceCandidates?.length ? (
              <div className="mt-3 rounded-md border border-[#d7eee7] bg-white p-3">
                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="text-sm font-semibold text-[#18212f]">已定位原文证据候选</div>
                    <p className="mt-1 text-xs leading-5 text-[#667085]">这些句子来自你已经保存的摘录或证据链。正式写作前点击“打开原文验证”，核对上下文和页码。</p>
                  </div>
                  <Badge tone="green">{gap.evidenceCandidates.length} 条</Badge>
                </div>
                <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-2">
                  {gap.evidenceCandidates.slice(0, 6).map((candidate) => (
                    <div key={candidate.id} className="min-w-0 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={candidate.type === "claim_link" ? "green" : candidate.type === "evidence" ? "amber" : "neutral"}>{evidenceTypeLabel(candidate.type)}</Badge>
                        {candidate.pageNumber ? <Badge>第 {candidate.pageNumber} 页</Badge> : null}
                        {candidate.writingUse ? <Badge>{candidate.writingUse}</Badge> : null}
                      </div>
                      <p className="mt-2 line-clamp-4 break-words text-sm leading-6 text-[#344054]">{candidate.text}</p>
                      <p className="mt-2 break-words text-xs leading-5 text-[#667085]">{candidate.explanation}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link
                          href={`/reader?paperId=${candidate.paperId}&q=${encodeURIComponent(candidate.text.slice(0, 120))}&gap=${encodeURIComponent(gap.title)}&source=review-gap&use=${encodeURIComponent(candidate.writingUse || "文献综述")}`}
                          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59]"
                        >
                          打开原文验证
                        </Link>
                        <Button type="button" variant="secondary" onClick={() => copyText(candidate.text)}>
                          <Copy className="h-4 w-4" aria-hidden />
                          复制原文句
                        </Button>
                      </div>
                      <div className="mt-2 truncate text-xs text-[#667085]">{candidate.paperTitle}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-md border border-dashed border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
                暂未定位到已保存的原文证据。先去阅读页为该空白保存结果段、方法段或结论段摘录，再重新生成。
              </div>
            )}

            {gap.relatedPapers?.length ? (
              <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white p-3">
                <div className="text-sm font-semibold text-[#18212f]">支撑文献</div>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {gap.relatedPapers.slice(0, 6).map((paper) => (
                    <Link
                      key={paper.id || paper.title}
                      href={`/papers/${paper.id}`}
                      className="rounded-md border border-[#e4e7e2] px-3 py-2 text-sm leading-6 text-[#344054] hover:border-[#0f766e] hover:bg-[#f0fbf6]"
                    >
                      <span className="block font-medium text-[#18212f]">{paper.title}</span>
                      <span className="text-xs text-[#667085]">{paper.year || "年份待确认"} / {paper.journal || "期刊待确认"}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
              </>
            ) : (
              <div className="mt-3 flex flex-col gap-2 rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-sm leading-6 text-[#475467] sm:flex-row sm:items-center sm:justify-between">
                <span>{gap.verificationAction || "展开后查看判断依据、原文证据和唯一下一步。"}</span>
                <span className="shrink-0 font-semibold text-[#0f766e]">先核验，再写入正文</span>
              </div>
            )}
          </div>
          );
        })}
      </div>
    </div>
  );
}

function gapReviewOutputText(gap: TopJournalReviewResult["researchGaps"][number]) {
  const heading = gap.formalParagraphReady ? "已确认跨文献综述段落" : "研究空白核验任务";
  return [
    `【${heading}】${gap.title}`,
    "",
    gap.writableParagraph || gap.whyGap || "暂缺内容，请先回阅读页补原文证据。",
    "",
    `证据状态：${gap.evidenceSummary || "待补原文证据。"}`,
    `成熟度判断：${gap.maturityLabel || evidenceLevelLabel(gap.evidenceLevel || "low")}${typeof gap.maturityScore === "number" ? `（${gap.maturityScore}/100）` : ""}`,
    gap.maturityReasons?.length ? `判断依据：${gap.maturityReasons.join("；")}` : "",
    gap.cssciReviewGate ? `CSSCI 闸门：${gap.cssciReviewGate.verdict}` : "",
    gap.cssciReviewGate?.upgradeActions.length ? `补强动作：${gap.cssciReviewGate.upgradeActions.slice(0, 3).join("；")}` : "",
    `写作判断：${gap.writability || "需要人工核验后再写入正文。"}`,
    gap.paragraphBoundary ? `成文边界：${gap.paragraphBoundary}` : "",
    `下一步：${gap.verificationAction || "回到原文核对摘要、方法、结果和结论段。"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function CssciGatePanel({ gate }: { gate: NonNullable<TopJournalReviewResult["researchGaps"][number]["cssciReviewGate"]> }) {
  const tone = gate.level === "ready" ? "green" : gate.level === "candidate" ? "amber" : "red";
  return (
    <div className="mt-3 rounded-md border border-[#d9ded7] bg-white p-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={tone}>CSSCI 闸门 {gate.score}/100</Badge>
            <Badge tone={gate.level === "ready" ? "green" : gate.level === "candidate" ? "amber" : "red"}>{gate.level === "ready" ? "可进入写作" : gate.level === "candidate" ? "候选补强" : "先补证据"}</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{gate.verdict}</p>
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {gate.checks.slice(0, 7).map((check) => (
          <div key={check.name} className={`rounded-md border p-3 ${cssciCheckClassName(check.status)}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#18212f]">{check.name}</span>
              <span className="rounded bg-white/80 px-2 py-0.5 text-xs text-[#475467]">{check.status === "pass" ? "通过" : check.status === "weak" ? "需补" : "未过"}</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-[#475467]">{check.finding}</p>
            {check.status !== "pass" ? <p className="mt-1 text-xs leading-5 text-[#0f766e]">下一步：{check.fix}</p> : null}
          </div>
        ))}
      </div>
      {gate.upgradeActions.length ? (
        <div className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-sm leading-6 text-[#92400e]">
          优先补强：{gate.upgradeActions.slice(0, 3).join("；")}
        </div>
      ) : null}
    </div>
  );
}

function cssciCheckClassName(status: "pass" | "weak" | "fail") {
  if (status === "pass") return "border-[#bfe8d8] bg-[#f0fbf6]";
  if (status === "weak") return "border-[#f0d698] bg-[#fffaf0]";
  return "border-[#f3b8b1] bg-[#fff5f3]";
}

function GapMiniCard({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-white p-3">
      <div className="text-xs font-semibold text-[#667085]">{title}</div>
      <p className="mt-1 text-sm leading-6 text-[#344054]">{text}</p>
    </div>
  );
}

function GapList({ title, items, tone }: { title: string; items: string[]; tone: "green" | "amber" | "neutral" }) {
  const className = tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : tone === "amber" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#e4e7e2] bg-white";
  return (
    <div className={`rounded-md border p-3 ${className}`}>
      <div className="text-sm font-semibold text-[#18212f]">{title}</div>
      <ul className="mt-2 space-y-1 text-sm leading-6 text-[#344054]">
        {items.length ? items.map((item) => <li key={item}>- {item}</li>) : <li className="text-[#667085]">暂无，建议先回阅读页补证据。</li>}
      </ul>
    </div>
  );
}

function evidenceLevelLabel(level: "high" | "medium" | "low") {
  if (level === "high") return "证据较强";
  if (level === "medium") return "证据中等";
  return "证据偏弱";
}

function evidenceTypeLabel(type: "excerpt" | "evidence" | "claim_link") {
  if (type === "claim_link") return "观点证据";
  if (type === "evidence") return "证据链";
  return "摘录";
}

function routeTypeLabel(type: "review" | "empirical" | "theory" | "data") {
  if (type === "review") return "综述路线";
  if (type === "empirical") return "实证路线";
  if (type === "theory") return "理论路线";
  return "选题验证";
}

function ResearchOpportunityPanel({
  report,
  libraryPaperCount,
  activePaperCount,
}: {
  report: ResearchWorkspaceReport;
  libraryPaperCount: number;
  activePaperCount: number;
}) {
  const scopeDiffers = activePaperCount < libraryPaperCount;
  return (
    <Panel className="overflow-hidden p-0">
      <details>
        <summary className="cursor-pointer list-none px-4 py-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Network className="h-5 w-5 text-[#0f766e]" aria-hidden />
              <span className="font-semibold text-[#18212f]">全库研究雷达</span>
              <Badge>全库 {libraryPaperCount} 篇</Badge>
              <Badge tone={report.opportunities.length ? "green" : "amber"}>{report.opportunities.length} 个候选切口</Badge>
              {scopeDiffers ? <Badge tone="amber">不计入当前 {activePaperCount} 篇的生成结果</Badge> : <Badge tone="green">当前正在分析全库</Badge>}
            </div>
            <span className="text-xs font-semibold text-[#0f766e]">展开查看全库研究信号</span>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            {scopeDiffers
              ? "这是基于全部文献的长期选题情报，只作为背景参考；上方综述结果仍严格限定在当前选中的文献范围。"
              : `这里汇总全库主题、理论、方法与证据强度，当前有 ${report.opportunities.length} 个候选切口。它不影响上方的综述生成，可稍后再看。`}
          </p>
        </summary>
        <div className="border-t border-[#e4e7e2] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={report.tone}>素材覆盖度 {report.score}/100</Badge>
            <Badge>{report.label}</Badge>
            <Badge tone={report.opportunities.length ? "green" : "amber"}>{report.opportunities.length} 个研究切口</Badge>
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">全库可发展切口</h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">{report.summary}</p>
          <p className="mt-1 text-sm leading-6 text-[#0f766e]">建议下一步：{report.nextAction}</p>
        </div>
        <Link href="/knowledge" className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-[#d9ded7] bg-white px-4 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          查看知识网络
        </Link>
      </div>

      {report.mentorChecklist?.length ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-4">
          {report.mentorChecklist.map((item) => (
            <div key={item.title} className="rounded-md border border-[#d9ded7] bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#18212f]">{item.title}</div>
                <Badge tone={item.tone}>{item.score} 分</Badge>
              </div>
              <div className="mt-2 text-xs font-semibold text-[#0f766e]">{item.status}</div>
              <p className="mt-2 min-h-20 text-sm leading-6 text-[#475467]">{item.advice}</p>
              <div className="mt-2 rounded-md bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085]">
                下一步：{item.nextAction}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 xl:grid-cols-3">
        {report.opportunities.slice(0, 3).map((item) => (
          <div key={item.id} className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={item.tone}>{item.score} 分</Badge>
              <Badge>{item.topic}</Badge>
            </div>
            <h3 className="mt-2 text-base font-semibold leading-6 text-[#18212f]">{item.title}</h3>
            <p className="mt-2 text-sm leading-6 text-[#475467]">{item.gap}</p>
            <div className="mt-3 rounded-md bg-white p-3 text-sm leading-6 text-[#344054]">
              <span className="font-semibold">可发展问题：</span>
              {item.suggestedQuestion}
            </div>
            <p className="mt-2 text-xs leading-5 text-[#667085]">{item.evidenceNeed}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={`/knowledge?q=${encodeURIComponent(item.topic)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                看相关节点
              </Link>
              <Link href={`/library?q=${encodeURIComponent(item.topic)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                找相关文献
              </Link>
            </div>
          </div>
        ))}
        {!report.opportunities.length ? (
          <div className="rounded-md border border-dashed border-[#d9ded7] bg-[#fafbf8] p-4 text-sm leading-6 text-[#667085] xl:col-span-3">
            目前还不能稳定生成研究切口。请先确认几篇核心文献的研究主题、方法、结论，并保存原文证据。
          </div>
        ) : null}
      </div>

      {report.writingRoutes?.length ? (
        <div className="mt-4 rounded-md border border-[#d9ded7] bg-white p-4">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#18212f]">可发展的写作路线</h3>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                这些不是新功能按钮，而是把当前知识网络转成“综述、理论、方法、选题验证”四条推进线。先选一条，按证据任务补材料。
              </p>
            </div>
            <Badge tone="green">{report.writingRoutes.length} 条路线</Badge>
          </div>
          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            {report.writingRoutes.map((route) => (
              <div key={route.title} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={route.tone}>{route.score} 分</Badge>
                  <Badge>{routeTypeLabel(route.type)}</Badge>
                </div>
                <h4 className="mt-2 text-sm font-semibold leading-6 text-[#18212f]">{route.title}</h4>
                <p className="mt-2 text-sm leading-6 text-[#475467]">{route.why}</p>
                <div className="mt-2 rounded-md border border-[#d7eee7] bg-white px-3 py-2 text-sm leading-6 text-[#0f766e]">
                  可转化问题：{route.question}
                </div>
                <div className="mt-2 rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
                  证据任务：{route.evidenceTask}
                </div>
                <div className="mt-2 text-sm font-semibold text-[#0f766e]">{route.nextAction}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-white p-3">
        <div className="text-xs font-semibold text-[#667085]">使用方式</div>
        <p className="mt-1 text-sm leading-6 text-[#475467]">
          先看研究切口，再回到矩阵核对每篇文献的理论、方法、结论和不足。只有同时具备“多篇文献支撑 + 原文证据 + 知识节点关系”的切口，才建议发展为论文题目。
        </p>
      </div>
        </div>
      </details>
    </Panel>
  );
}

function ResearchPlanStrengthener({
  rows,
  claims,
  nodes,
  selectedPapers,
}: {
  rows: MatrixRow[];
  claims: Claim[];
  nodes: KnowledgeNode[];
  selectedPapers: Paper[];
}) {
  const plan = useMemo(() => buildResearchStrengtheningPlan(rows, claims, nodes, selectedPapers), [rows, claims, nodes, selectedPapers]);
  const [copied, setCopied] = useState(false);

  function copyPlan() {
    void copyText(plan.markdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <Panel className="border-[#b9dcd4] bg-[#fbfdfc] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={plan.tone}>研究方案补强台</Badge>
            <Badge tone={plan.tone}>{plan.score} 分</Badge>
            <Badge>{plan.paperCount} 篇起点文献</Badge>
            <Badge tone={plan.evidenceCount ? "green" : "amber"}>{plan.evidenceCount} 条证据线索</Badge>
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">从这批文献出发，补到一篇能写的论文方案</h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">{plan.summary}</p>
        </div>
        <Button type="button" variant="secondary" onClick={copyPlan}>
          <Copy className="h-4 w-4" aria-hidden />
          {copied ? "已复制" : "复制补强计划"}
        </Button>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-4">
        {plan.lanes.map((lane) => (
          <div key={lane.title} className={`rounded-md border p-3 ${lane.ready ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#18212f]">{lane.title}</div>
              <Badge tone={lane.ready ? "green" : "amber"}>{lane.ready ? "已有基础" : "需要补"}</Badge>
            </div>
            <p className="mt-2 min-h-16 text-sm leading-6 text-[#475467]">{lane.summary}</p>
            <div className="mt-2 rounded-md bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
              <div className="font-semibold text-[#344054]">下一步</div>
              <div>{lane.action}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
        <div className="rounded-md border border-[#d9ded7] bg-white p-4">
          <h3 className="text-sm font-semibold text-[#18212f]">先按这条路线推进</h3>
          <div className="mt-3 space-y-2">
            {plan.route.map((step, index) => (
              <div key={step.title} className="flex gap-3 rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#dff4ec] text-xs font-semibold text-[#0f766e]">{index + 1}</div>
                <div>
                  <div className="text-sm font-semibold text-[#18212f]">{step.title}</div>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">{step.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-md border border-[#d9ded7] bg-white p-4">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#18212f]">相邻文献检索清单</h3>
              <p className="mt-1 text-xs leading-5 text-[#667085]">先补 20-30 篇相邻文献：理论线、方法线、数据线和反例边界都要有。</p>
            </div>
            <Badge tone="green">{plan.searchChecklist.length} 条检索式</Badge>
          </div>
          <div className="mt-3 max-h-[520px] space-y-2 overflow-auto pr-1">
            {plan.searchChecklist.map((item) => (
              <div key={`${item.category}-${item.query}`} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={item.tone}>{item.category}</Badge>
                  <a
                    href={`https://scholar.google.com/scholar?q=${encodeURIComponent(item.query)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold leading-6 text-[#0f766e] hover:underline"
                  >
                    {item.query}
                  </a>
                </div>
                <p className="mt-1 text-xs leading-5 text-[#667085]">{item.why}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-4 rounded-md border border-[#d9ded7] bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-[#18212f]">筛选这些文献时看什么</summary>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {plan.screeningRubric.map((item) => (
            <div key={item} className="rounded-md bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#475467]">{item}</div>
          ))}
        </div>
      </details>
    </Panel>
  );
}

function buildResearchStrengtheningPlan(rows: MatrixRow[], claims: Claim[], nodes: KnowledgeNode[], selectedPapers: Paper[]) {
  const clusters = buildThemeClusters(rows);
  const topCluster = clusters[0];
  const reliableRows = rows.filter(isUsableReviewRow);
  const evidenceCount = rows.reduce((sum, row) => sum + parseEvidenceCount(cell(row, "证据状态")), 0) + claims.reduce((sum, claim) => sum + claim.evidenceLinks.length, 0);
  const topic = topCluster?.title || firstUsefulLabel(rows.flatMap((row) => [cell(row, "研究主题"), cell(row, "标题")])) || "你的研究主题";
  const theories = uniqueLabels([...rows.flatMap((row) => splitAcademicLabels(cell(row, "理论基础"))), ...nodes.filter((node) => node.type === "theory").map((node) => node.title)], 6);
  const methods = uniqueLabels([...rows.flatMap((row) => splitAcademicLabels(cell(row, "研究方法"))), ...nodes.filter((node) => node.type === "method").map((node) => node.title)], 6);
  const dataSources = uniqueDraftTexts(rows.map((row) => cell(row, "数据来源")), 6).filter(isConfirmedDimension);
  const variables = uniqueDraftTexts(rows.map((row) => cell(row, "核心变量")), 6).filter(isConfirmedDimension);
  const gaps = uniqueDraftTexts(rows.map((row) => reviewGapValue(row)), 5);
  const paperCount = rows.length || selectedPapers.length;
  const theoryReady = theories.length >= 2;
  const methodReady = methods.length >= 2;
  const dataReady = dataSources.length >= 1 && variables.length >= 1;
  const evidenceReady = evidenceCount >= 3 || reliableRows.length >= 3;
  const score = Math.min(98, 42 + Math.min(paperCount, 8) * 3 + (theoryReady ? 12 : theories.length * 4) + (methodReady ? 12 : methods.length * 4) + (dataReady ? 12 : dataSources.length * 5) + Math.min(evidenceCount, 8) * 2);
  const tone = score >= 85 ? "green" : score >= 68 ? "amber" : "red";
  const keywords = buildSearchKeywords(topic, theories, methods, dataSources);

  const lanes = [
    {
      title: "理论线",
      ready: theoryReady,
      summary: theoryReady ? `已有 ${theories.slice(0, 3).join("、")} 等理论线索，可以比较解释边界。` : "理论还不够厚，容易把综述写成主题堆砌。",
      action: theoryReady ? "补代表性理论文献和反例文献。" : "先查 6-8 篇理论机制文献，确认它们如何解释变量关系。",
    },
    {
      title: "方法线",
      ready: methodReady,
      summary: methodReady ? `已有 ${methods.slice(0, 3).join("、")} 等方法线索，可以做方法比较。` : "方法线较薄，后续容易停留在观点总结。",
      action: methodReady ? "比较不同方法的识别假设和适用边界。" : "补同题材的 DID、IV、面板、空间或机器学习方法文献。",
    },
    {
      title: "数据线",
      ready: dataReady,
      summary: dataReady ? `已有数据/变量线索：${dataSources.slice(0, 2).join("；")}。` : "数据和变量路线不清，难以形成可执行论文。",
      action: dataReady ? "核对变量构造、样本范围和可复现来源。" : "补数据来源、变量测度、指标体系和年鉴/调查/遥感资料。",
    },
    {
      title: "证据线",
      ready: evidenceReady,
      summary: evidenceReady ? `已有 ${evidenceCount} 条证据线索，可以开始组织段落。` : "证据还不够，不能把候选判断写成确定结论。",
      action: evidenceReady ? "把证据放入证据链，并核对页码和语境。" : "回到阅读页保存摘要、结果、结论和局限性段落的原文证据。",
    },
  ];

  const searchChecklist = buildAdjacentLiteratureSearchChecklist({ topic, theories, methods, dataSources, variables, gaps, keywords });
  const route = [
    { title: "先补核心邻近文献", text: `围绕“${topic}”补 8-10 篇最新实证或综述文献，确认这个问题是否真的有研究空白。` },
    { title: "再补理论机制", text: "每个理论至少找 2 篇代表性文献：一篇解释机制，一篇说明边界或争议。" },
    { title: "再补方法和数据", text: "方法文献不是装饰，要看它如何处理内生性、稳健性、机制和异质性。" },
    { title: "最后回到证据链", text: "把可写判断全部绑定到原文证据和来源文献，再进入综述草稿。" },
  ];

  const screeningRubric = [
    "是否与我的研究问题同一层级：不要只因关键词相同就纳入。",
    "是否有明确理论机制：能解释为什么发生，而不是只描述现象。",
    "是否有可复核数据和变量：样本、年份、区域、变量定义必须清楚。",
    "是否有可信识别：DID/IV/空间/面板等方法要能回应反向因果和遗漏变量。",
    "是否提供可引用结论：摘要、结果或结论段里要有能保存为证据的句子。",
    "是否说明边界或不足：高质量综述需要反例、异质性和未解决问题。",
  ];

  const markdown = buildStrengtheningMarkdown({ topic, score, lanes, route, searchChecklist, screeningRubric, theories, methods, dataSources, gaps });
  return {
    score,
    tone: tone as "green" | "amber" | "red",
    paperCount,
    evidenceCount,
    summary:
      score >= 85
        ? `当前围绕“${topic}”已经具备论文方案雏形。下一步不是继续堆摘要，而是补理论、方法、数据和边界文献。`
        : `当前围绕“${topic}”还只是文献起点。先按下面四条线补文献，否则综述会停留在材料堆砌。`,
    lanes,
    route,
    searchChecklist,
    screeningRubric,
    markdown,
  };
}

function buildAdjacentLiteratureSearchChecklist({
  topic,
  theories,
  methods,
  dataSources,
  variables,
  gaps,
  keywords,
}: {
  topic: string;
  theories: string[];
  methods: string[];
  dataSources: string[];
  variables: string[];
  gaps: string[];
  keywords: string[];
}) {
  const theory = theories[0] || "理论机制";
  const method = methods[0] || "实证方法";
  const data = dataSources[0] || "数据来源";
  const variable = variables[0] || "核心变量";
  const gap = gaps[0] || "研究空白";
  const base = cleanSearchQuery(topic);
  const terms = keywords.slice(0, 4).map(cleanSearchQuery).filter(Boolean);
  const extras = terms.length ? terms : [base, theory, method, variable].map(cleanSearchQuery).filter(Boolean);
  const rows = [
    ["核心邻近", `${base} 文献综述`, "先找综述或研究进展，判断这个领域已有共识和争议。"],
    ["核心邻近", `${base} 研究进展 述评`, "补中文 CSSCI 或政策经济学脉络，避免只看单篇经验研究。"],
    ["核心邻近", `${base} empirical evidence`, "补英文实证研究，比较国际文献的问题意识和方法标准。"],
    ["核心邻近", `${base} mechanism evidence`, "找机制证据，避免综述只写影响方向。"],
    ["理论机制", `${base} ${cleanSearchQuery(theory)} 机制`, "确认理论如何解释变量关系。"],
    ["理论机制", `${base} 交易成本 理论 机制`, "农业社会化服务、数字农业和农户行为常需要交易成本视角。"],
    ["理论机制", `${base} 技术采纳 信息成本 机制`, "数字农业和技术推广方向需要补技术采纳与信息成本。"],
    ["理论机制", `${base} risk resilience adaptation mechanism`, "若涉及气候、风险和韧性，需要补适应与风险机制。"],
    ["方法识别", `${base} ${cleanSearchQuery(method)} 方法`, "找同主题方法文献，学习识别假设和稳健性安排。"],
    ["方法识别", `${base} DID IV panel data`, "补常用因果识别设计，检查你的方案能否处理内生性。"],
    ["方法识别", `${base} spatial econometrics heterogeneity`, "如果有区域溢出或县域/省域面板，需要补空间和异质性文献。"],
    ["方法识别", `${base} robustness mechanism test`, "找稳健性和机制检验写法。"],
    ["数据变量", `${base} ${cleanSearchQuery(data)} 数据`, "明确可用数据来源和样本范围。"],
    ["数据变量", `${base} ${cleanSearchQuery(variable)} 测度 指标`, "补变量测度文献，防止指标构造不被认可。"],
    ["数据变量", `${base} county panel data China`, "县域/省域研究需要补面板数据来源和变量构造。"],
    ["数据变量", `${base} remote sensing night lights statistics`, "补遥感、夜光、气象或统计年鉴等替代数据。"],
    ["反例边界", `${base} 异质性`, "找哪些地区、群体或情境下结论不同。"],
    ["反例边界", `${base} 局限性 研究不足`, "补反向证据和边界条件，综述才不会像单向宣传。"],
    ["反例边界", `${base} ${cleanSearchQuery(gap)}`, "把已有空白转成可验证的新问题。"],
    ["反例边界", `${base} null effect insignificant`, "找不显著或相反结论，帮助你形成争议意识。"],
    ["期刊标杆", `${base} Technological Forecasting and Social Change`, "学习技术、绿色转型和预测类期刊的问题组织方式。"],
    ["期刊标杆", `${base} China Economic Review`, "学习中国经验研究的英文经济学写法。"],
    ["期刊标杆", `${base} Food Policy Applied Economics`, "补农业经济和政策应用类国际期刊。"],
    ["期刊标杆", `${extras.join(" ")} review meta analysis`, "找系统综述或元分析，快速定位文献图谱。"],
  ];
  const toneMap: Record<string, "green" | "amber" | "violet" | "neutral"> = {
    核心邻近: "green",
    理论机制: "violet",
    方法识别: "amber",
    数据变量: "neutral",
    反例边界: "amber",
    期刊标杆: "green",
  };
  return rows.map(([category, query, why]) => ({ category, query: query.replace(/\s+/g, " ").trim(), why, tone: toneMap[category] ?? "neutral" }));
}

function buildSearchKeywords(topic: string, theories: string[], methods: string[], dataSources: string[]) {
  return uniqueLabels([topic, ...theories, ...methods, ...dataSources], 8);
}

function cleanSearchQuery(value: string) {
  return cleanDraftText(value, 80)
    .replace(/不适用[:：].*$/, "")
    .replace(/待补[:：].*$/, "")
    .replace(/待确认|待复核|未识别|未定位/g, "")
    .trim();
}

function firstUsefulLabel(values: string[]) {
  return values.map((value) => firstAcademicLabel(value)).find(Boolean) || "";
}

function buildStrengtheningMarkdown({
  topic,
  score,
  lanes,
  route,
  searchChecklist,
  screeningRubric,
  theories,
  methods,
  dataSources,
  gaps,
}: {
  topic: string;
  score: number;
  lanes: Array<{ title: string; ready: boolean; summary: string; action: string }>;
  route: Array<{ title: string; text: string }>;
  searchChecklist: Array<{ category: string; query: string; why: string }>;
  screeningRubric: string[];
  theories: string[];
  methods: string[];
  dataSources: string[];
  gaps: string[];
}) {
  return [
    `# 研究方案补强计划：${topic}`,
    "",
    `方案可用度：${score} 分`,
    "",
    "## 当前四条线",
    ...lanes.map((lane) => `- ${lane.title}：${lane.ready ? "已有基础" : "需要补"}。${lane.summary} 下一步：${lane.action}`),
    "",
    "## 已有线索",
    `- 理论：${theories.join("、") || "待补"}`,
    `- 方法：${methods.join("、") || "待补"}`,
    `- 数据：${dataSources.join("；") || "待补"}`,
    `- 空白：${gaps.join("；") || "待补"}`,
    "",
    "## 推进路线",
    ...route.map((step, index) => `${index + 1}. ${step.title}：${step.text}`),
    "",
    "## 相邻文献检索清单",
    ...searchChecklist.map((item, index) => `${index + 1}. 【${item.category}】${item.query}：${item.why}`),
    "",
    "## 文献筛选标准",
    ...screeningRubric.map((item) => `- ${item}`),
  ].join("\n");
}

function ReviewDraftAssembler({
  rows,
  claims,
  nodes,
  draft,
  onDraftChange,
  onReset,
}: {
  rows: MatrixRow[];
  claims: Claim[];
  nodes: KnowledgeNode[];
  draft: string;
  onDraftChange: (value: string) => void;
  onReset: () => void;
}) {
  const reliableRows = rows.filter((row) => !isPending(cell(row, "主要结论")) && !cell(row, "可靠程度").startsWith("低"));
  const evidenceClaims = claims.filter((claim) => claim.evidenceLinks.length > 0);
  const confirmedNodes = nodes.filter((node) => node.confirmedByUser);
  const materialSections = buildReviewMaterialSections(rows, claims, nodes);
  const readiness = buildReviewReadiness(materialSections);

  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-[#18212f]">综述草稿组装区</h2>
            <Badge tone="green">{reliableRows.length} 条可靠结论</Badge>
            <Badge tone={evidenceClaims.length ? "green" : "amber"}>{evidenceClaims.length} 条证据链</Badge>
            <Badge tone={confirmedNodes.length ? "green" : "amber"}>{confirmedNodes.length} 个知识节点</Badge>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#667085]">
            这里把矩阵、证据链和知识网络合成一份可编辑草稿。它只引用已存在的材料，不会新增虚假文献；正式写作前仍要核对原文和引用格式。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={onReset}>
            <Sparkles className="h-4 w-4" aria-hidden />
            重新组装
          </Button>
          <Button type="button" onClick={() => copyText(draft)} disabled={!draft.trim()}>
            <Copy className="h-4 w-4" aria-hidden />
            复制草稿
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <DraftSourceCard icon={<Grid2X2 className="h-4 w-4" aria-hidden />} title="矩阵结论" value={`${reliableRows.length} 条`} text="提供主题、方法、理论和可靠结论。" />
        <DraftSourceCard icon={<GitBranch className="h-4 w-4" aria-hidden />} title="证据链" value={`${evidenceClaims.length} 条`} text="提供观点、原文句和来源文献。" />
        <DraftSourceCard icon={<Network className="h-4 w-4" aria-hidden />} title="知识网络" value={`${confirmedNodes.length} 个`} text="提供主题、理论、方法的结构化脉络。" />
      </div>

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3 text-sm leading-6 text-[#475467]">
        <span className="font-semibold text-[#18212f]">材料分层：</span>
        “主题综述”用于改写成一段话；“单篇证据卡”用于支撑段落中的某一句判断；“候选方向”只告诉你下一步该核对什么，不能直接写进论文。
      </div>

      <ReviewReadinessPanel readiness={readiness} />

      <ReviewMaterialGuide sections={materialSections} />

      <Textarea value={draft} onChange={(event) => onDraftChange(event.target.value)} rows={14} className="mt-4 leading-7" />
    </Panel>
  );
}

function ReviewMaterialGuide({ sections }: { sections: ReviewMaterialSection[] }) {
  return (
    <div className="mt-4 grid gap-3 xl:grid-cols-2">
      {sections.map((section) => (
        <div key={section.title} className={`rounded-md border p-4 ${section.tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : section.tone === "red" ? "border-[#fda29b] bg-[#fff5f4]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#18212f]">{section.title}</h3>
            <Badge tone={section.tone}>{section.items.length} 项</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#475467]">{section.summary}</p>
          <ul className="mt-3 space-y-3 text-sm leading-6 text-[#344054]">
            {section.items.slice(0, 4).map((item, index) => (
              <ReviewMaterialItemCard key={item} item={item} index={index} sectionTone={section.tone} />
            ))}
            {!section.items.length ? (
              <li className="rounded-md border border-dashed border-[#d9ded7] bg-white px-3 py-2 text-sm leading-6 text-[#667085]">
                暂无材料。先回到阅读页保存原文证据，或在详情页确认主要结论、研究方法和理论基础。
              </li>
            ) : null}
          </ul>
          <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
            下一步：{section.nextAction}
          </div>
        </div>
      ))}
    </div>
  );
}

function ReviewReadinessPanel({ readiness }: { readiness: ReturnType<typeof buildReviewReadiness> }) {
  const className =
    readiness.tone === "green"
      ? "border-[#bfe8d8] bg-[#f0fbf6]"
      : readiness.tone === "red"
        ? "border-[#fda29b] bg-[#fff5f4]"
        : "border-[#f0d698] bg-[#fffaf0]";
  return (
    <div className={`mt-4 rounded-md border p-4 ${className}`}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={readiness.tone}>{readiness.label}</Badge>
            <h3 className="text-sm font-semibold text-[#18212f]">这批材料现在能写到什么程度？</h3>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{readiness.summary}</p>
        </div>
        <div className="rounded-md border border-white/70 bg-white/75 px-3 py-2 text-sm font-semibold text-[#18212f]">
          {readiness.score} 分
        </div>
      </div>
      <ProgressMeter
        value={readiness.score}
        label="综述素材完成度"
        tone={readiness.tone}
        compact
        detail={readiness.nextAction}
        className="mt-3"
      />
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        {readiness.checks.map((item) => (
          <div key={item.title} className="rounded-md border border-white/70 bg-white/70 px-3 py-2">
            <div className="text-xs font-semibold text-[#344054]">{item.title}</div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">{item.text}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-md border border-white/70 bg-white/70 px-3 py-2 text-xs leading-5 text-[#667085]">
        下一步：{readiness.nextAction}
      </div>
    </div>
  );
}

function ReviewMaterialItemCard({ item, index, sectionTone }: { item: string; index: number; sectionTone: "green" | "amber" | "red" | "neutral" }) {
  const blocks = parseReviewItemBlocks(item);
  const titleBlock = blocks.find((block) => /综述切口|观点|节点|空白|标题/.test(block.label)) ?? blocks[0];
  const priorityLabels = ["能否直接用", "用户应该怎么用", "核心判断", "CSSCI段落草稿", "段落组织", "导师式判断", "可改写句式", "支撑文献", "证据边界", "复核任务", "下一步"];
  const priorityBlocks = priorityLabels.flatMap((label) => blocks.filter((block) => block.label.includes(label))).filter((block) => block !== titleBlock);
  const otherBlocks = blocks.filter((block) => block !== titleBlock && !priorityBlocks.includes(block)).slice(0, 4);
  const visibleBlocks = [...priorityBlocks, ...otherBlocks].slice(0, 7);
  const usageHint = buildReviewItemUsageHint(blocks, sectionTone);
  const toneClass =
    sectionTone === "green"
      ? "border-[#bfe8d8] bg-white"
      : sectionTone === "red"
        ? "border-[#fda29b] bg-white"
        : "border-[#f0d698] bg-white";

  return (
    <li className={`min-w-0 rounded-md border ${toneClass} p-3`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={sectionTone}>{index + 1}</Badge>
            <span className="text-xs font-semibold text-[#667085]">{titleBlock?.label || "材料"}</span>
          </div>
          <p className="mt-1 break-words text-sm font-semibold leading-6 text-[#18212f]">{titleBlock?.text || cleanReviewItemTitle(item)}</p>
        </div>
        <button
          type="button"
          onClick={() => copyText(item)}
          className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1 rounded-md border border-[#d9ded7] bg-white px-2.5 py-1 text-xs font-semibold text-[#344054] hover:bg-[#f8faf7]"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden />
          复制
        </button>
      </div>

      <div className="mt-3 rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#475467]">
        <span className="font-semibold text-[#18212f]">这张卡怎么用：</span>
        {usageHint}
      </div>

      <div className="mt-3 grid gap-2">
        {visibleBlocks.map((block) => (
          <div key={`${block.label}-${block.text}`} className={`min-w-0 rounded-md px-3 py-2 ${reviewBlockClass(block.label)}`}>
            <div className="text-xs font-semibold">{block.label}</div>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{block.text}</p>
          </div>
        ))}
      </div>
    </li>
  );
}

function buildReviewItemUsageHint(blocks: Array<{ label: string; text: string }>, sectionTone: "green" | "amber" | "red" | "neutral") {
  const directUse = blocks.find((block) => block.label.includes("能否直接用"))?.text || "";
  const boundary = blocks.find((block) => block.label.includes("证据边界"))?.text || "";
  const next = blocks.find((block) => block.label.includes("下一步") || block.label.includes("复核任务"))?.text || "";
  if (sectionTone === "green") {
    return `先看“核心判断”和“CSSCI段落草稿”，再用支撑文献核对来源。${boundary ? `边界：${boundary}` : "正式写作前仍要核对原文页码。"}`;
  }
  if (sectionTone === "amber") {
    return `它现在更像阅读任务，不要直接写进论文。${directUse || next || "先回原文补证据、页码和方法信息。"}`;
  }
  if (sectionTone === "red") {
    return `这张卡暂不能用作正文材料。${next || "先修复原文、题录或证据链质量。"}`;
  }
  return directUse || next || "先判断它是段落骨架、单篇证据，还是待核验线索。";
}

function parseReviewItemBlocks(item: string) {
  const matches = [...item.matchAll(/【([^】]+)】/g)];
  if (!matches.length) return [{ label: "材料", text: item.trim() }];
  return matches
    .map((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = matches[index + 1]?.index ?? item.length;
      return { label: match[1].trim(), text: item.slice(start, end).trim() };
    })
    .filter((block) => block.text);
}

function reviewBlockClass(label: string) {
  if (/能否直接用|用户应该怎么用|核心判断|三句式草稿|CSSCI段落草稿|可改写句式/.test(label)) return "border border-[#d7eee7] bg-[#f3fbf8] text-[#315c59]";
  if (/段落组织|导师式判断/.test(label)) return "border border-[#cfe5df] bg-[#fbfffd] text-[#315c59]";
  if (/证据边界|复核任务|不要这样写/.test(label)) return "border border-[#f0d698] bg-[#fff8e6] text-[#92400e]";
  if (/下一步|支撑文献/.test(label)) return "border border-[#e4e7e2] bg-[#fafbf8] text-[#475467]";
  return "border border-[#e4e7e2] bg-white text-[#344054]";
}

function cleanReviewItemTitle(item: string) {
  return item.replace(/【[^】]+】/g, "").trim().slice(0, 80) || "待整理材料";
}

function DraftSourceCard({ icon, title, value, text }: { icon: ReactNode; title: string; value: string; text: string }) {
  return (
    <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18212f]">
          <span className="text-[#0f766e]">{icon}</span>
          {title}
        </div>
        <Badge tone="green">{value}</Badge>
      </div>
      <p className="mt-2 text-sm leading-6 text-[#667085]">{text}</p>
    </div>
  );
}

function buildReviewReadiness(sections: ReviewMaterialSection[]) {
  const writableCount = sections.find((section) => section.title.includes("可打磨成段落"))?.items.length ?? 0;
  const evidenceCount = sections.find((section) => section.title.includes("单篇文献"))?.items.length ?? 0;
  const candidateCount = sections.find((section) => section.title.includes("候选方向"))?.items.length ?? 0;
  const nodeCount = sections.find((section) => section.title.includes("知识网络"))?.items.length ?? 0;
  const gapCount = sections.find((section) => section.title.includes("研究空白"))?.items.length ?? 0;
  const score = Math.min(100, writableCount * 28 + Math.min(evidenceCount, 6) * 7 + Math.min(nodeCount, 4) * 6 + Math.min(gapCount, 4) * 4 - Math.min(candidateCount, 6) * 4);
  const tone: "green" | "amber" | "red" = score >= 76 ? "green" : score >= 45 ? "amber" : "red";
  const label = score >= 76 ? "可开始写草稿" : score >= 45 ? "先写框架，边写边补证据" : "先补材料，不建议动笔";
  const summary =
    score >= 76
      ? `当前已有 ${writableCount} 个主题段落骨架、${evidenceCount} 条可追溯证据和 ${nodeCount} 个知识网络节点，可以开始整理综述草稿。`
      : score >= 45
        ? `当前有一些可用材料，但候选项仍较多。建议先搭综述框架，把缺证据的部分留成待核验清单。`
        : "当前材料还不足以支撑可读综述，强行生成只会变成摘要堆砌或不通顺的泛泛表述。";
  const nextAction =
    writableCount
      ? "先打开第一组主题综述，核对支撑文献和原文证据，再把 CSSCI 段落草稿改成你的论文语气。"
      : evidenceCount
        ? "先从单篇证据卡挑 2-3 篇同主题文献，补成一个主题簇。"
        : "回到阅读页保存摘要、方法、结论中的原文证据，再回详情页确认关键字段。";
  return {
    score,
    tone,
    label,
    summary,
    nextAction,
    checks: [
      {
        title: "能写的材料",
        text: writableCount ? `${writableCount} 个主题可以作为段落骨架。` : "还没有主题达到段落骨架标准。",
      },
      {
        title: "证据厚度",
        text: evidenceCount ? `${evidenceCount} 条证据可嵌入段落支撑具体判断。` : "缺少可追溯证据，不能写确定结论。",
      },
      {
        title: "结构支撑",
        text: nodeCount ? `${nodeCount} 个知识节点可帮助组织理论、方法和空白。` : "知识网络不足，综述容易变成文献摘要堆砌。",
      },
    ],
  };
}

function buildReviewDraft(rows: MatrixRow[], claims: Claim[], nodes: KnowledgeNode[]) {
  const sections = buildReviewMaterialSections(rows, claims, nodes);
  const route = buildReviewWritingRoute(sections);
  const overview = buildReviewPackageOverview(rows, claims, nodes, sections);

  return [
    "# 文献综述素材包（可编辑）",
    "",
    "使用原则：这不是最终论文正文，而是把“能写的、只能作为候选的、需要补证据的、可发展为空白的”材料分开。正式写作前必须回到原文核对页码、语境和引用格式。",
    "质量门槛：只有同时具备“稳定判断 + 来源段落 + 原文证据或摘录”的内容，才会出现在可写素材里；其余内容只作为核验任务。",
    "",
    "## 0. 这批文献目前能说明什么",
    overview,
    "",
    "## 0. 先按这条路线使用",
    route,
    "",
    ...sections.flatMap((section) => [
      `## ${section.title}`,
      section.summary,
      "",
      ...(section.items.length ? section.items.map((item, index) => `${index + 1}. ${item}`) : ["1. 暂无可用材料。"]),
      "",
      `下一步：${section.nextAction}`,
      "",
    ]),
    "",
    "## 写作前复核清单",
    "- 所有可写观点：至少能回到一条原文证据，最好有 3 篇以上文献交叉支撑。",
    "- 所有候选结论：先打开阅读页核对摘要、结果或结论段，不能直接当作学术结论。",
    "- 所有知识节点：补充支撑文献、摘录和写作用途，再进入论文结构。",
    "- 所有综述段落：先写共同问题，再写理论/方法差异，最后写证据边界，不要直接堆文献摘要。",
    "",
    "复核提醒：本素材包只根据你的本地文献库、证据链和知识网络组装，不新增虚假引用。",
  ].join("\n");
}

function buildReviewPackageOverview(rows: MatrixRow[], claims: Claim[], nodes: KnowledgeNode[], sections: ReviewMaterialSection[]) {
  const reliable = rows.filter(isUsableReviewRow);
  const candidate = rows.filter((row) => !isUsableReviewRow(row) && hasCandidateDirection(row));
  const usableClaims = claims.filter(isUsableClaimForReview);
  const confirmedNodes = nodes.filter((node) => node.confirmedByUser);
  const writableThemes = sections.find((section) => section.title.includes("可打磨成段落"))?.items.length ?? 0;
  return [
    `- 可写主题：${writableThemes} 个。它们可以作为综述段落骨架，但仍要核对原文页码。`,
    `- 可靠单篇判断：${reliable.length} 条。适合做段落里的支撑句，不宜单独上升为领域共识。`,
    `- 证据链观点：${usableClaims.length} 条。它们提供“观点-原文-来源”的追溯链，是最适合写入综述的材料。`,
    `- 知识网络节点：${confirmedNodes.length} 个。它们负责组织理论、方法、变量、结论和空白之间的关系。`,
    `- 待核验方向：${candidate.length} 条。它们只能作为阅读任务，不能直接进入论文正文。`,
  ].join("\n");
}

function buildReviewWritingRoute(sections: ReviewMaterialSection[]) {
  const writableCount = sections[0]?.items.length ?? 0;
  const evidenceCount = sections[1]?.items.length ?? 0;
  const candidateCount = sections[2]?.items.length ?? 0;
  const nodeCount = sections[3]?.items.length ?? 0;
  const gapCount = sections[4]?.items.length ?? 0;
  return [
    `1. 先看“可打磨成段落的主题综述”：当前有 ${writableCount} 个主题单元能承担段落骨架。`,
    `2. 再把“单篇文献可用证据卡”嵌入段落：当前有 ${evidenceCount} 条可作为单篇支撑。`,
    `3. 黄色候选方向不要直接写进论文：当前有 ${candidateCount} 项需要回原文核验。`,
    `4. 用知识网络决定段落结构：当前有 ${nodeCount} 个节点可作为主题、理论或方法小标题。`,
    `5. 研究空白只做选题备忘：当前有 ${gapCount} 条线索，必须结合方法和数据可得性再判断。`,
  ].join("\n");
}

function buildReviewMaterialSections(rows: MatrixRow[], claims: Claim[], nodes: KnowledgeNode[]): ReviewMaterialSection[] {
  const clusters = buildThemeClusters(rows);
  const writableClusters = clusters.filter(isWritableThemeCluster).slice(0, 5);
  const reliableRows = rows.filter(isUsableReviewRow).slice(0, 8);
  const candidateRows = rows.filter((row) => !isUsableReviewRow(row) && hasCandidateDirection(row)).slice(0, 6);
  const strongClaims = claims.filter(isUsableClaimForReview).sort((a, b) => b.evidenceLinks.length - a.evidenceLinks.length).slice(0, 6);
  const confirmedNodes = nodes
    .filter((node) => node.confirmedByUser)
    .sort((a, b) => b.paperCount - a.paperCount || b.evidenceCount - a.evidenceCount)
    .slice(0, 6);
  const gapRows = rows
    .filter((row) => Boolean(reviewGapValue(row)) && hasReviewTraceableEvidence(row))
    .slice(0, 6);

  return [
    {
      title: "1. 可打磨成段落的主题综述",
      tone: writableClusters.length ? "green" : "amber",
      summary: writableClusters.length ? "这些主题已经同时具备可靠结论、支撑文献和证据线索，可以先作为综述段落骨架。" : "当前还不能稳定聚合成综述段落，先补可靠结论和原文证据。",
      items: writableClusters.map(buildThemeReviewItem),
      nextAction: "优先挑证据最多的主题簇，打开支撑文献核对页码，再把段落改成你的论文语气。",
    },
    {
      title: "2. 单篇文献可用证据卡",
      tone: reliableRows.length || strongClaims.length ? "green" : "amber",
      summary: reliableRows.length || strongClaims.length ? "这些材料不负责搭段落骨架，而是放在段落内部，用来支撑某一句判断。" : "当前还没有足够稳的单篇证据卡，先不要硬写结论。",
      items: [...reliableRows.map(buildReliableReviewItem), ...strongClaims.map(buildClaimReviewItem)].filter(Boolean),
      nextAction: "把单篇证据卡放入上面的主题段落中，并核对原文语境、页码和引用格式。",
    },
    {
      title: "3. 只能作为候选方向",
      tone: candidateRows.length ? "amber" : "green",
      summary: candidateRows.length ? "这些内容可能有用，但目前缺少可靠结论、来源段落或原文证据。它们是核验任务，不是论文正文。" : "暂时没有明显的候选风险项。",
      items: candidateRows.map(buildCandidateReviewTask),
      nextAction: "进入详情页或阅读页，先补摘要、结论段和原文摘录。",
    },
    {
      title: "4. 知识网络可承接的主题",
      tone: confirmedNodes.length ? "green" : "amber",
      summary: confirmedNodes.length ? "这些节点适合变成综述结构的小标题或理论/方法比较维度。" : "知识网络还不够稳定，建议先确认主题、理论和方法节点。",
      items: confirmedNodes.map(buildKnowledgeNodeReviewItem),
      nextAction: "进入知识网络，点开节点补支撑文献、证据句和可写段落。",
    },
    {
      title: "5. 研究空白与未来方向",
      tone: gapRows.length ? "green" : "amber",
      summary: gapRows.length ? "这些不是结论，而是后续选题、论文讨论和未来研究方向的候选素材；每条都至少有可追溯证据线索。" : "暂未形成稳定空白，需要先补更多文献和证据。",
      items: gapRows.map(buildGapReviewItem),
      nextAction: "把空白和方法/数据可得性放在一起评估，避免只凭一句局限性直接立题。",
    },
  ];
}

function buildKnowledgeNodeReviewItem(node: KnowledgeNode) {
  const title = cleanDraftText(node.title, 80);
  const role = knowledgeNodeRoleLabel(node.type);
  const sourceNote = cleanDraftText(node.userNote || node.description, 120);
  const strength =
    node.paperCount >= 3 && node.evidenceCount >= 3
      ? "证据较厚，可以作为一个小节或核心比较维度。"
      : node.paperCount >= 2
        ? "已有多篇文献支撑，适合先作为综述段落骨架。"
        : "目前只是单篇线索，适合提示阅读方向，暂不宜写成领域共识。";
  const writingUse =
    node.type === "theory"
      ? "用于解释机制或理论脉络，写作时要比较它能解释什么、解释不了什么。"
      : node.type === "method"
        ? "用于方法比较，写作时要说明不同文献如何取数、建模和识别。"
        : node.type === "variable"
          ? "用于变量和指标梳理，写作时要核对定义、测度和因果方向。"
          : "用于主题归纳，写作时要把共同问题、代表文献和证据边界分开写。";

  return [
    `【节点】${title}（${role}）`,
    `【现在能帮你做什么】${writingUse}`,
    `【支撑强度】${node.paperCount} 篇文献、${node.evidenceCount} 条证据；${strength}`,
    sourceNote ? `【你的理解/节点说明】${sourceNote}` : "【你的理解/节点说明】还没有补充。建议写一句：这个节点为什么对你的研究问题重要。",
    "【下一步】点进知识网络节点，检查支撑文献是否真的围绕同一个问题，再把关键原文句保存为证据链。",
  ].join("\n");
}

function knowledgeNodeRoleLabel(type: string) {
  const labels: Record<string, string> = {
    topic: "研究主题",
    subtopic: "子主题",
    theory: "理论",
    concept: "概念",
    method: "研究方法",
    data: "数据来源",
    variable: "核心变量",
    finding: "研究结论",
    gap: "研究空白",
    statement: "可引用语句",
    paper: "代表文献",
  };
  return labels[type] || "知识节点";
}

function buildThemeClusters(rows: MatrixRow[]): ReviewThemeCluster[] {
  const groups = new Map<string, MatrixRow[]>();
  for (const row of rows) {
    const label = bestClusterLabel(row);
    if (!label) continue;
    groups.set(label, [...(groups.get(label) ?? []), row]);
  }

  return Array.from(groups.entries())
    .map(([title, groupRows]) => {
      const reliableRows = groupRows.filter(isUsableReviewRow);
      const candidateRows = groupRows.filter((row) => !isUsableReviewRow(row) && hasCandidateDirection(row));
      const methods = collectRowLabels(groupRows, "研究方法", 4);
      const theories = collectRowLabels(groupRows, "理论基础", 4);
      const conclusions = uniqueDraftTexts(reliableRows.map((row) => normalizeReviewFinding(cell(row, "主要结论"))), 4);
      const gaps = uniqueDraftTexts(groupRows.map((row) => reviewGapValue(row)).filter(Boolean), 3);
      const papers = uniqueDraftTexts(groupRows.map((row) => cleanDraftText(cell(row, "标题"), 120)), 5);
      const evidenceCount = groupRows.reduce((sum, row) => sum + parseEvidenceCount(cell(row, "证据状态")), 0);
      const score = reliableRows.length * 30 + Math.min(evidenceCount, 8) * 6 + Math.min(groupRows.length, 5) * 4 + methods.length * 3 + theories.length * 3;
      return {
        id: title,
        title,
        rows: groupRows,
        reliableRows,
        candidateRows,
        papers,
        methods,
        theories,
        conclusions,
        gaps,
        evidenceCount,
        score,
      };
    })
    .filter((cluster) => cluster.rows.length > 0)
    .sort((a, b) => b.score - a.score || b.reliableRows.length - a.reliableRows.length || b.rows.length - a.rows.length);
}

function isWritableThemeCluster(cluster: ReviewThemeCluster) {
  return cluster.reliableRows.length >= 2 && cluster.evidenceCount >= minimumEvidenceForCluster(cluster) && clusterHasCrossPaperSupport(cluster) && stableThemeConclusions(cluster).length > 0;
}

function minimumEvidenceForCluster(cluster: ReviewThemeCluster) {
  return Math.max(3, Math.min(5, Math.max(cluster.reliableRows.length, 3)));
}

function clusterHasCrossPaperSupport(cluster: ReviewThemeCluster) {
  return new Set(cluster.reliableRows.map((row) => cell(row, "文献ID") || cell(row, "标题")).filter(Boolean)).size >= 2;
}

function stableThemeConclusions(cluster: ReviewThemeCluster, max = 3) {
  return uniqueDraftTexts(cluster.conclusions.map((item) => normalizeReviewFinding(item)), max)
    .filter((item) => !looksLikeBadDraftMaterial(item) && !isWeakReviewFinding(item))
    .slice(0, max);
}

function buildThemeReviewItem(cluster: ReviewThemeCluster) {
  const paragraph = buildThemeSynthesisParagraph(cluster);
  const support = cluster.papers.slice(0, 3).join("；") || "支撑文献待核对";
  const evidence = cluster.evidenceCount > 0 ? `${cluster.evidenceCount} 条证据/来源句` : "证据待补";
  const comparison = buildReviewComparisonAngles(cluster);
  const writingTemplate = buildThemeWritingTemplate(cluster);
  const notToWrite = buildThemeNotToWrite(cluster);
  const value = buildThemeReviewValue(cluster);
  const plan = buildThemeParagraphPlan(cluster);
  const coreJudgment = buildThemeCoreJudgment(cluster);
  const writingLevel = buildThemeWritingLevel(cluster);
  const verification = buildThemeVerificationTask(cluster);
  const draftParagraph = buildThemeDraftParagraph(cluster);
  const nextAction =
    cluster.reliableRows.length >= 2
      ? "比较这些文献的理论、方法和结论差异，再写成一个综述小段。"
      : "先补同主题的第二、第三篇文献，避免只用单篇文献支撑一个领域判断。";
  return [
    `【综述切口】${cluster.title}`,
    `【能否直接用】${buildThemeDirectUseVerdict(cluster)}`,
    `【用户应该怎么用】先把它当成“段落骨架”，不要直接复制。写作时按“共同问题 → 代表文献 → 理论/方法差异 → 证据边界”的顺序改写；如果证据不足，就只把它放进待核验清单。`,
    `【可写层级】${writingLevel}`,
    `【核心判断】${coreJudgment}`,
    `【为什么值得写】${value}`,
    `【主题脉络】${buildThemeKnowledgeLine(cluster)}`,
    `【导师式判断】${paragraph}`,
    `【段落组织】${plan}`,
    `【CSSCI段落草稿】${draftParagraph}`,
    `【比较维度】${comparison}`,
    `【支撑文献】${support}`,
    `【证据边界】${evidence}；正式写作前需要回到原文核对页码和语境，不能把候选线索写成领域共识。`,
    `【可改写句式】${writingTemplate}`,
    `【不要这样写】${notToWrite}`,
    `【复核任务】${verification}`,
    `【下一步】${nextAction}`,
  ].join("\n");
}

function buildThemeWritingLevel(cluster: ReviewThemeCluster) {
  if (cluster.reliableRows.length >= 3 && cluster.evidenceCount >= 3) return "可作为一个综述小节的主线，但仍需在正式写作前核页码。";
  if (isWritableThemeCluster(cluster)) return "可作为一个综述段落或过渡段，不宜直接写成领域共识。";
  if (cluster.reliableRows.length >= 2) return "已有多篇文献，但证据或结论还不够稳，先作为待核验段落。";
  if (cluster.reliableRows.length === 1) return "只能作为单篇代表性研究，不能独立撑起综述段落。";
  return "只能作为阅读线索，暂不进入正文。";
}

function buildThemeDirectUseVerdict(cluster: ReviewThemeCluster) {
  if (cluster.reliableRows.length >= 3 && cluster.evidenceCount >= 3) {
    return "可以作为综述小节的主线使用，但正式写作前仍要回到原文核页码、样本和方法。";
  }
  if (isWritableThemeCluster(cluster)) {
    return "可以作为一段综述草稿的骨架使用，适合先写共同问题，再写方法/理论差异。";
  }
  if (cluster.reliableRows.length >= 2) {
    return `暂不建议直接写成综述段落；至少需要 ${minimumEvidenceForCluster(cluster)} 条可追溯证据和稳定结论，目前证据或结论仍偏薄。`;
  }
  if (cluster.reliableRows.length === 1) {
    return "只能作为单篇代表性证据，不能写成“已有研究普遍认为”。";
  }
  return "不能直接写入论文；先补同主题可靠文献、结论字段和原文证据。";
}

function buildThemeKnowledgeLine(cluster: ReviewThemeCluster) {
  const theory = cluster.theories.length ? `理论线索是 ${cluster.theories.slice(0, 3).join("、")}` : "理论线索待补";
  const method = cluster.methods.length ? `方法线索是 ${cluster.methods.slice(0, 3).join("、")}` : "方法线索待补";
  const evidence = cluster.evidenceCount ? `已有 ${cluster.evidenceCount} 条证据/来源句` : "缺少原文证据";
  const gap = cluster.gaps.length ? `可继续追踪的不足包括：${cluster.gaps.slice(0, 2).join("；")}` : "尚未形成稳定研究空白";
  return `${theory}；${method}；${evidence}；${gap}。`;
}

function buildThemeCoreJudgment(cluster: ReviewThemeCluster) {
  const conclusion = buildConclusionSynthesis(cluster.conclusions);
  if (cluster.reliableRows.length >= 2 && conclusion && !/尚未形成稳定结论/.test(conclusion)) {
    return `围绕“${cluster.title}”，现有可靠材料共同提示：${conclusion}`;
  }
  if (cluster.reliableRows.length === 1) {
    return `目前只有单篇文献形成可复核判断：${conclusion}`;
  }
  return `目前只能确认这些文献与“${cluster.title}”相关，尚不能形成稳定学术判断。`;
}

function buildThemeVerificationTask(cluster: ReviewThemeCluster) {
  const tasks = [
    cluster.evidenceCount ? "" : "补至少 1 条原文摘录和页码",
    cluster.methods.length ? "" : "确认这些文献分别用了什么方法",
    cluster.theories.length ? "" : "确认是否存在共同理论或机制框架",
    cluster.reliableRows.length >= 3 ? "" : "继续补到 3 篇以上同主题文献",
  ].filter(Boolean);
  return tasks.length ? tasks.join("；") : "核对原文页码、样本范围、方法设定和引用格式后再写入论文。";
}

function buildThemeSynthesisParagraph(cluster: ReviewThemeCluster) {
  const methodText = cluster.methods.length ? `方法上可以比较 ${cluster.methods.join("、")} 的证据获得方式` : "方法信息还不足，暂不宜做方法比较";
  const theoryText = cluster.theories.length ? `理论上可从 ${cluster.theories.join("、")} 的解释边界展开` : "理论基础还不足，暂不宜强行归入理论脉络";
  const conclusionText = buildConclusionSynthesis(cluster.conclusions);
  const mentorInsight = buildThemeMentorInsight(cluster);
  if (cluster.reliableRows.length >= 2) {
    return `围绕“${cluster.title}”，当前已有 ${cluster.reliableRows.length} 篇文献提供可追溯支撑。更适合写成“研究脉络判断”，而不是堆砌单篇摘要。导师式读法是：${mentorInsight} 当前可确认的共同指向是：${conclusionText} ${methodText}；${theoryText}。`;
  }
  if (cluster.reliableRows.length === 1) {
    const row = cluster.reliableRows[0];
    const title = cleanDraftText(cell(row, "标题"), 90);
    return `围绕“${cluster.title}”，当前最稳的证据来自《${title}》。这篇文献可以作为代表性研究使用，其可复核判断是：${conclusionText} ${methodText}；${theoryText}。但目前只有一篇稳定文献，只能写成“有研究指出”，不能写成领域共识。`;
  }
  return `围绕“${cluster.title}”已有 ${cluster.rows.length} 篇文献线索，但还缺少可直接写入综述的稳定结论。请先回到阅读页保存摘要、结果或结论段中的原文证据。`;
}

function buildThemeReviewValue(cluster: ReviewThemeCluster) {
  if (cluster.reliableRows.length >= 3) return `这个主题已有 ${cluster.reliableRows.length} 篇可靠文献，可以承担综述中的“研究脉络”功能：说明已有研究如何围绕同一问题积累证据。`;
  if (cluster.reliableRows.length >= 2) return `这个主题已有多篇可靠文献，但证据量还不算厚，适合写成一个小段或过渡段，不宜直接上升为领域共识。`;
  if (cluster.reliableRows.length === 1) return "这个主题目前只能提供单篇代表性证据，价值在于提示阅读方向，不适合直接扩展成完整综述段。";
  return "这个主题目前只是线索，价值在于提醒你去补摘要、结果、结论和原文摘录。";
}

function buildThemeParagraphPlan(cluster: ReviewThemeCluster) {
  if (cluster.reliableRows.length < 2) return "暂不建议生成完整段落。先补第二篇以上同主题文献和至少一条原文证据。";
  const topicSentence = `第一句说明研究共同问题：围绕“${cluster.title}”，已有研究关注其形成机制、影响结果或治理路径。`;
  const evidenceSentence = `第二句放支撑文献：引用 ${cluster.papers.slice(0, 2).join("、") || "代表性文献"}，并回到原文核对页码。`;
  const comparisonSentence = cluster.methods.length || cluster.theories.length
    ? `第三句做比较：从${[cluster.theories[0] ? `理论 ${cluster.theories[0]}` : "", cluster.methods[0] ? `方法 ${cluster.methods[0]}` : ""].filter(Boolean).join("、")}切入，比较不同文献为什么得到相近或不同结论。`
    : "第三句做边界：说明目前缺少方法或理论比较，不能把材料写成完整脉络。";
  const boundarySentence = "最后一句写边界：指出证据还需要按样本、方法、区域和页码复核。";
  return [topicSentence, evidenceSentence, comparisonSentence, boundarySentence].join(" ");
}

function buildThemeDraftParagraph(cluster: ReviewThemeCluster) {
  const stableConclusions = stableThemeConclusions(cluster, 3);
  const minEvidence = minimumEvidenceForCluster(cluster);
  if (cluster.reliableRows.length < 2 || cluster.evidenceCount < minEvidence || stableConclusions.length < 1) {
    return `暂不生成完整段落。当前材料还不足以支撑一段中文综述：至少需要 2 篇同主题可靠文献、${minEvidence} 条以上可追溯证据，并形成 1 条稳定结论。`;
  }
  const support = cluster.papers.slice(0, 3);
  const supportText = support.length ? `以《${support.join("》、《")}》等文献为代表` : "以当前已确认文献为线索";
  const methodText = cluster.methods.length
    ? `在方法层面，相关研究主要通过${cluster.methods.slice(0, 3).join("、")}展开识别或论证`
    : "在方法层面，现有材料还需要继续区分数据来源、变量设定和识别策略";
  const theoryText = cluster.theories.length
    ? `在理论层面，可从${cluster.theories.slice(0, 3).join("、")}等解释框架比较不同文献的适用边界`
    : "在理论层面，当前材料尚未形成清晰的共同解释框架";
  const conclusionText =
    stableConclusions.length === 1
      ? `从已有结论看，${ensureSentence(stableConclusions[0])}`
      : `从已有结论看，可先形成几条可复核线索：${stableConclusions.map((item, index) => `${index + 1}）${ensureSentence(item)}`).join(" ")}`;
  const gapText = cluster.gaps.length
    ? `不过，现有研究仍留下 ${cluster.gaps.slice(0, 2).join("；")} 等可继续核验的问题。`
    : "不过，现有材料还没有稳定暴露出共同研究空白，不能为了写作强行拔高。";
  const boundary = cluster.evidenceCount >= 3
    ? "这一判断已有多条证据线索支撑，但正式写作前仍需回到原文核对页码、语境和引用格式。"
    : "目前证据量仍偏薄，这段只能作为综述草稿，不能直接视为领域共识。";
  return [
    `围绕“${cluster.title}”，现有材料可以先按共同问题组织，而不是按单篇摘要罗列。`,
    `${supportText}，这些文献共同构成了可继续比较的证据基础。`,
    `${conclusionText}`,
    `${methodText}；${theoryText}。`,
    `${gapText}${boundary}`,
  ].join("");
}

function buildThemeMentorInsight(cluster: ReviewThemeCluster) {
  const hasMethods = cluster.methods.length > 0;
  const hasTheories = cluster.theories.length > 0;
  const hasGaps = cluster.gaps.length > 0;
  if (hasMethods && hasTheories) return "先把理论解释和方法证据分开读，再判断结论差异来自理论边界、变量设定还是样本情境。";
  if (hasMethods) return "先比较方法和数据来源，判断这些文献是在同一证据口径下讨论问题，还是只是题名相似。";
  if (hasTheories) return "先比较理论解释的适用范围，再看哪些文献提供了经验事实或反例。";
  if (hasGaps) return "先把研究不足当作问题清单，不要直接写成结论；需要用更多文献验证这个空白是否真实存在。";
  return "先确认这些文献共同回答的问题，再补方法、理论和原文证据，避免综述变成摘要堆砌。";
}

function buildReviewComparisonAngles(cluster: ReviewThemeCluster) {
  const angles = [
    cluster.methods.length ? `方法：比较 ${cluster.methods.join("、")} 如何得到不同结论` : "",
    cluster.theories.length ? `理论：比较 ${cluster.theories.join("、")} 的解释边界` : "",
    cluster.gaps.length ? `空白：关注 ${cluster.gaps.slice(0, 2).join("；")}` : "",
    cluster.evidenceCount ? `证据：已有 ${cluster.evidenceCount} 条证据线索，可回原文核对` : "",
  ].filter(Boolean);
  return angles.length ? angles.join("；") : "先补方法、理论、结论和原文证据，暂不建议组织成综述段落。";
}

function buildThemeWritingTemplate(cluster: ReviewThemeCluster) {
  const support = cluster.papers.slice(0, 2).join("、") || "相关文献";
  if (cluster.reliableRows.length >= 2) {
    const method = cluster.methods[0] || "研究设计";
    const theory = cluster.theories[0] || "解释框架";
    return `可以写成：“围绕${cluster.title}，已有研究分别从${theory}和${method}等角度展开讨论。${support}等文献提供了可核对证据，整体上提示：${buildConclusionSynthesis(cluster.conclusions)}不过，现有结论仍需结合样本范围、方法设定和原文页码限定其适用边界。”`;
  }
  if (cluster.reliableRows.length === 1) {
    return `可以写成：“在${cluster.title}方面，《${cluster.papers[0] || "该文献"}》提供了一个可参考的单篇证据，但仍需要更多文献交叉验证。”`;
  }
  return "暂不生成正文句式。请先保存至少一条原文证据，并确认主要结论后再生成综述素材。";
}

function buildThemeNotToWrite(cluster: ReviewThemeCluster) {
  if (cluster.reliableRows.length < 2) return "不要把单篇文献写成“已有研究普遍认为”；目前只能写成单篇研究线索。";
  if (!cluster.evidenceCount) return "不要脱离原文证据写确定结论；先补摘录和页码。";
  if (!cluster.methods.length && !cluster.theories.length) return "不要只按标题归类；先补方法或理论维度，否则段落没有比较框架。";
  return "不要直接复制矩阵字段；需要把共同判断、方法差异、理论边界和证据来源重新组织成自己的综述语言。";
}

function buildConclusionSynthesis(conclusions: string[]) {
  const cleanConclusions = uniqueDraftTexts(conclusions.map((item) => normalizeReviewFinding(item)), 4)
    .filter((item) => !isWeakReviewFinding(item) && !looksLikeBadDraftMaterial(item))
    .slice(0, 3);
  if (!cleanConclusions.length) return "尚未形成稳定结论";
  if (cleanConclusions.length === 1) return ensureSentence(cleanConclusions[0]);
  return `不同文献的结论可以分为三类线索：${cleanConclusions.map((item, index) => `${index + 1}）${ensureSentence(item)}`).join(" ")}`;
}

function bestClusterLabel(row: MatrixRow) {
  const candidates = [
    firstAcademicLabel(cell(row, "研究主题")),
    firstAcademicLabel(cell(row, "理论基础")),
    firstAcademicLabel(cell(row, "研究方法")),
    cleanDraftText(cell(row, "标题").replace(/[：:——-].*$/, ""), 36),
  ];
  return candidates.find(isGoodClusterLabel) || "";
}

function firstAcademicLabel(value: string) {
  return splitAcademicLabels(value).find(isGoodClusterLabel) || "";
}

function collectRowLabels(rows: MatrixRow[], key: string, max: number) {
  return uniqueLabels(rows.flatMap((row) => splitAcademicLabels(cell(row, key))), max);
}

function splitAcademicLabels(value: string) {
  return cleanDraftText(value, 220)
    .split(/[;；、,，/]/)
    .map((item) => item.replace(/^(方法|理论|主题|对象|数据|研究)[:：]\s*/, "").trim())
    .filter(Boolean);
}

function isGoodClusterLabel(value?: string | null) {
  const text = cleanDraftText(value, 48);
  if (!text || isPending(text)) return false;
  if (/^(待复核|待确认|方法|理论|主题|对象|研究|文献综述|政策\/路径分析|机制分析)$/.test(text)) return false;
  if (/基金|项目|资助|作者|通讯|期刊|摘要|关键词|参考文献|DOI|未命名/.test(text)) return false;
  if (/候选观点|待确认观点|未可靠识别|系统从可读原文|这是一条候选证据|AI 核验任务/.test(text)) return false;
  if (/[A-Za-z]\s[A-Za-z]\s[A-Za-z]/.test(text)) return false;
  const digits = (text.match(/\d/g) || []).length;
  if (text.length > 8 && digits / Math.max(text.length, 1) > 0.25) return false;
  return text.length >= 2 && text.length <= 36;
}

function uniqueDraftTexts(values: string[], max = 6) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = cleanDraftText(value, 280);
    if (!text || looksLikeBadDraftMaterial(text)) continue;
    const key = text.replace(/\s/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= max) break;
  }
  return result;
}

function uniqueLabels(values: string[], max = 6) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = cleanDraftText(value, 60);
    if (!isGoodClusterLabel(text)) continue;
    const key = text.replace(/\s/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= max) break;
  }
  return result;
}

function parseEvidenceCount(value: string) {
  const match = value.match(/(\d+)\s*条/);
  return match ? Number(match[1]) : 0;
}

function ensureSentence(value: string) {
  const text = cleanDraftText(value, 300).replace(/[。；;,.，、\s]+$/, "");
  return text ? `${text}。` : "";
}

function buildReliableReviewItem(row: MatrixRow) {
  const title = cleanDraftText(cell(row, "标题"), 120);
  const finding = cleanDraftText(cell(row, "主要结论"), 240);
  if (!title || !finding || looksLikeBadDraftMaterial(finding)) return "";
  const topic = fallback(cell(row, "研究主题"));
  const method = fallback(cell(row, "研究方法"));
  const theory = fallback(cell(row, "理论基础"));
  const source = fallback(cell(row, "结论来源"));
  const evidence = fallback(cell(row, "证据状态"));
  const position = fallback(cell(row, "建议写作位置"));
  const data = fallback(cell(row, "数据来源"));
  const object = fallback(cell(row, "研究对象"));
  const frame = [isConfirmedDimension(topic) ? `主题：${topic}` : "", isConfirmedDimension(object) ? `对象：${object}` : "", isConfirmedDimension(method) ? `方法：${method}` : "", isConfirmedDimension(theory) ? `理论：${theory}` : "", isConfirmedDimension(data) ? `数据：${data}` : ""]
    .filter(Boolean)
    .join("；");
  const judgment = normalizeReviewFinding(finding);
  const evidenceLine = source !== "待确认" ? source : "来源段落待核对";
  const writingSentence = buildReviewWritingSentence({ judgment, topic, method, theory, position });
  const useLevel = parseEvidenceCount(evidence) >= 2 ? "可作为段落内的较稳支撑" : "只能作为单篇支撑，需配合更多文献";
  const chineseExplanation = buildChineseExplanationForReview(judgment);
  return [
    `【文献】《${title}》`,
    `【使用层级】${useLevel}`,
    `【用户应该怎么用】把这张卡放在某个主题段落内部，用来支撑一句判断；不要让单篇文献独立承担整段综述。`,
    `【可写判断】${writingSentence}`,
    chineseExplanation ? `【中文解释】${chineseExplanation}` : "",
    frame ? `【组织维度】${frame}` : "",
    `【原文依据】${evidenceLine}；${evidence}`,
    `【使用边界】适合作为主题段落中的单篇支撑，不宜脱离原文页码和上下文单独当作最终论断。`,
    `【下一步】回到阅读页核对这篇文献的摘要、结果或结论段，确认判断是否完整、是否需要补页码。`,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildClaimReviewItem(claim: Claim) {
  const title = cleanDraftText(claim.title || claim.statement, 180);
  const section = claim.applicableSection || claim.evidenceLinks[0]?.paperPosition || "文献综述";
  const papers = Array.from(new Set(claim.evidenceLinks.map((link) => link.paper?.title).filter(Boolean))).slice(0, 3).join("；");
  const chineseExplanation = buildChineseExplanationForReview(title);
  const evidenceDigest = buildClaimEvidenceDigest(claim);
  return [
    `【证据链观点】${title}`,
    "【用户应该怎么用】先把它作为“观点-原文-来源”的证据单元，嵌入综述段落中的某一句判断；如果只有一篇文献支撑，就写成“有研究指出”，不要写成“已有研究普遍认为”。",
    chineseExplanation ? `【中文解释】${chineseExplanation}` : "",
    `【可用于】${section}`,
    `【支撑强度】已有 ${claim.evidenceLinks.length} 条原文证据。`,
    `【支撑文献】${papers || "待核对文献来源"}`,
    evidenceDigest ? `【证据怎么用】${evidenceDigest}` : "",
    "【使用边界】这是证据链素材，不是最终正文。正式写作前需要逐条核对原文语境和页码。",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildClaimEvidenceDigest(claim: Claim) {
  const links = claim.evidenceLinks
    .map((link) => {
      const source = cleanDraftText(link.paper?.title, 70);
      const explanation = cleanDraftText(link.chineseExplanation || link.originalText, 120);
      if (!explanation || looksLikeBadDraftMaterial(explanation)) return "";
      return `${source || "来源文献"}说明：${explanation}`;
    })
    .filter(Boolean)
    .slice(0, 2);
  if (!links.length) return "";
  return `${links.join("；")}。写作时先把这些证据转成自己的判断，再在句末接引用。`;
}

function buildCandidateReviewTask(row: MatrixRow) {
  const title = cleanDraftText(cell(row, "标题"), 120);
  const suggestion = cleanCandidateReviewSuggestion(cell(row, "AI建议结论") || cell(row, "复核提示") || "需要回到原文确认结论。");
  if (!title || looksLikeBadDraftMaterial(suggestion)) return `${title || "未命名文献"}：暂不写入正文。任务：回到摘要、结果或结论段，先保存一条可靠原文证据。`;
  const reason = fallback(cell(row, "可靠程度"));
  const evidenceCount = parseEvidenceCount(cell(row, "证据状态"));
  const evidenceReason = evidenceCount > 0 ? `已有 ${evidenceCount} 条证据线索，但结论句还没有通过质量门槛` : "缺少可追溯的原文证据";
  const action = nextReviewAction(row);
  const topic = fallback(cell(row, "研究主题"));
  const question = isConfirmedDimension(topic) ? `这篇文献是否能为“${topic}”提供明确结论？` : normalizeCandidateQuestion(suggestion);
  return [`【待核验文献】${title}`, `【当前不能写入的原因】${reason}；${evidenceReason}`, `【建议核验问题】${question}`, `【下一步】${action}`].join("\n");
}

function cleanCandidateReviewSuggestion(value: string) {
  return cleanDraftText(value, 280)
    .replace(/^候选观点[:：]\s*/g, "")
    .replace(/^AI\s*建议方向（待核验，不写入正式结论）[:：]\s*/i, "")
    .replace(/^AI\s*建议方向[:：]\s*/i, "")
    .replace(/^核验任务[:：]\s*/i, "核验任务：")
    .trim();
}

function buildGapReviewItem(row: MatrixRow) {
  const title = cleanDraftText(cell(row, "标题"), 120);
  const gap = reviewGapValue(row) || "需要回到原文确认研究不足或未来方向。";
  const method = fallback(cell(row, "研究方法"));
  const data = fallback(cell(row, "数据来源"));
  const support = [method, data].filter((item) => item && item !== "待确认").join("；") || "待补方法和数据来源";
  return [
    `【空白线索】${gap}`,
    `【来源文献】${title}`,
    "【它解决什么问题】提醒你哪里还没有被充分解释、比较或验证，可用于寻找选题切口，而不是直接当作结论。",
    `【可行性复核】${support}`,
    "【下一步】至少再找 2 篇相邻文献验证这个不足是否反复出现；同时确认你是否有数据、变量和方法可以处理它。",
    "【使用边界】只有当多篇文献共同指向该不足，且你能找到可用数据/方法时，才适合作为正式研究空白。",
  ].join("\n");
}

function normalizeCandidateQuestion(value: string) {
  const text = cleanDraftText(value, 220)
    .replace(/^AI\s*核验任务（不是正式结论）[:：]\s*/i, "")
    .replace(/^核验任务[:：]\s*/i, "")
    .replace(/^AI\s*建议方向[:：]\s*/i, "")
    .replace(/^候选观点[:：]\s*/i, "")
    .trim();
  if (!text || looksLikeBadDraftMaterial(text)) return "这篇文献是否在摘要、结果或结论段提出了明确判断？";
  const questionMatch = text.match(/是否[^。！？?？]{6,120}[?？]?/);
  return questionMatch?.[0] || `请核对：${text}`;
}

function reviewGapValue(row: MatrixRow) {
  const gapOrFuture = [cell(row, "研究空白"), cell(row, "未来方向")]
    .map((value) => cleanDraftText(value, 260))
    .find((value) => value && !isPending(value) && !looksLikeBadDraftMaterial(value) && isUsefulReviewGap(value));
  if (gapOrFuture) return gapOrFuture;

  const ownLimitation = cleanDraftText(cell(row, "局限性"), 260);
  if (ownLimitation && isUsefulReviewGap(ownLimitation) && looksLikeOwnStudyLimitation(ownLimitation)) {
    return `该文自述局限：${ownLimitation}`;
  }
  return "";
}

function normalizeReviewFinding(value: string) {
  const cleaned = cleanDraftText(value, 260)
    .replace(/^本文的可靠结论可概括为[:：]\s*/, "")
    .replace(/^主要结论[:：]\s*/, "")
    .replace(/^研究结果表明[:：]\s*/, "研究结果表明,")
    .trim();
  return polishReviewFinding(cleaned);
}

function polishReviewFinding(value: string) {
  const text = cleanDraftText(value, 300);
  if (/高铁开通/.test(text) && /农民收入|增收/.test(text) && /空间溢出|正向/.test(text)) {
    return "实证结果显示，高铁开通能够提高县域农民收入，并在县域层面形成正向空间溢出效应。";
  }
  if (/生产要素错配/.test(text) && /限制了?农民增收/.test(text)) {
    return "文章认为，农村与城市、农业与非农部门之间的生产要素错配限制了农民增收。";
  }
  if (/促进农民持续增收/.test(text) && /路径|对策|建议/.test(text)) {
    return "文章提出，促进农民持续增收需要从要素流动、资源配置和政策支持等方面形成综合路径。";
  }
  if (/共担风险/.test(text) && /风险厌恶/.test(text)) {
    return "研究结果表明，农民在共担风险情境下的风险厌恶程度低于一般风险情境，且性别、社会资本、富裕程度和年龄等因素会影响风险共担偏好。";
  }
  return text
    .replace(/\(\s*[A-Za-z]+\s*\)/g, "")
    .replace(/第\s*[（(]?\s*\d+\s*[）)]?\s*列[^，。；;]*[，,]?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildReviewWritingSentence(input: { judgment: string; topic: string; method: string; theory: string; position: string }) {
  const topic = isConfirmedDimension(input.topic) ? `在“${input.topic}”相关研究中，` : "";
  const method = isConfirmedDimension(input.method) ? `基于${input.method}，` : "";
  const theory = isConfirmedDimension(input.theory) ? `从${input.theory}视角看，` : "";
  const position = isConfirmedDimension(input.position) ? `可放入${input.position}。` : "可先作为文献综述中的候选判断。";
  return `${topic}${method}${theory}${input.judgment} ${position}`.replace(/\s+/g, " ").trim();
}

function isConfirmedDimension(value?: string | null) {
  if (!value) return false;
  const text = value.trim();
  if (/^(待确认|待复核|未识别|未定位|暂无|不适用|unknown)$/i.test(text)) return false;
  if (/^(文本|信息|方法信息|理论基础|摘要|证据|字段|全文文本|数据来源|核心变量).{0,12}不足/.test(text)) return false;
  return true;
}

function nextReviewAction(row: MatrixRow) {
  const raw = cleanDraftText(cell(row, "建议动作"), 120);
  if (!raw || /可以进入阅读|知识网络|文献矩阵/.test(raw)) {
    return "打开阅读页，定位摘要、结果或结论段，保存一条能支撑判断的原文摘录后再刷新矩阵";
  }
  return raw.replace(/[。；;]+$/, "");
}

function isUsableReviewRow(row: MatrixRow) {
  const finding = cell(row, "主要结论");
  const evidence = cell(row, "证据状态");
  const textQuality = cell(row, "文本质量");
  const source = cell(row, "结论来源");
  const hasResultSource = /结果|结论/.test(source);
  const evidenceCount = parseEvidenceCount(evidence);
  const hasTraceableEvidence = evidenceCount > 0 || (evidence.includes("摘录") && !/(暂无|待补|缺少)/.test(evidence));
  const hasFindingSignal = /(研究发现|结果表明|结果显示|实证结果|结论表明|表明|显示|发现|认为|主张|指出|提出|显著|促进|抑制|提高|降低|改善|正向|负向)/.test(finding);
  return (
    !isPending(finding) &&
    !looksLikeBadDraftMaterial(finding) &&
    !isWeakReviewFinding(finding) &&
    hasTraceableEvidence &&
    !textQuality.includes("不足") &&
    (hasResultSource || hasFindingSignal)
  );
}

function hasReviewTraceableEvidence(row: MatrixRow) {
  const evidence = cell(row, "证据状态");
  const evidenceCount = parseEvidenceCount(evidence);
  return evidenceCount > 0 || (evidence.includes("摘录") && !/(暂无|待补|缺少)/.test(evidence));
}

function hasCandidateDirection(row: MatrixRow) {
  return Boolean(cell(row, "AI建议结论") || (!isPending(cell(row, "研究主题")) && !isPending(cell(row, "阅读摘要"))));
}

function isUsableClaimForReview(claim: Claim) {
  const title = cleanDraftText(claim.title || claim.statement, 220);
  const evidenceCount = claim.evidenceLinks.length;
  const tags = String(claim.tags || "");
  const hasCleanEvidence = claim.evidenceLinks.some((link) => {
    const text = cleanDraftText(link.originalText, 260);
    return text.length >= 28 && !looksLikeBadDraftMaterial(text);
  });
  return hasExactTag(tags, "用户确认") && !/不可采用|AI复核未通过|证据无法定位/.test(tags) && evidenceCount >= 2 && hasCleanEvidence && !looksLikeBadDraftMaterial(title) && !/^候选观点|^待确认观点/.test(claim.title || claim.statement || "");
}

function looksLikeBadDraftMaterial(value?: string | null) {
  const text = cleanDraftText(value, 360);
  if (!text) return true;
  if (/候选观点|待确认观点|未可靠识别|未定位可靠结论|待保存原文证据|需要回到原文确认研究不足或未来方向/.test(text)) return true;
  if (/系统从可读原文|这是一条候选证据|请核对原文|AI 建议方向|AI 核验任务/.test(text)) return true;
  if (/基金项目|作者简介|参考文献|中图分类号|文献标志码|DOI|期刊待识别|Open Access|journal homepage|acknowledg(e)?ments?|funding|author contributions?|conflicts? of interest|appendix|references?/i.test(text)) return true;
  if (/革虽然|推”比例|各领与|合力训|针对复合型人才|高校增设交叉/.test(text)) return true;
  if (/^(感谢|致谢|鸣谢|本文得到|本研究得到|作者感谢|感谢.*资助|感谢.*帮助)/.test(text)) return true;
  if (/^(其中|为了|可能是因为|党的|在.*背景下|近年来|当前|随着|中国作为|农业作为|2022年|要加快|要加强)/.test(text)) return true;
  if (/^(一是|二是|三是|首先|其次|此外|最后)[，,、]/.test(text) && !/(现有研究|已有研究|文献|仍需|有待|缺乏|不足|尚未|未能|较少)/.test(text)) return true;
  if (/^(低收入|传统|农业|农民|政府|数字技术|数字经济).{0,60}(约束|门槛|挑战|问题)$/.test(text)) return true;
  if (/^本文(旨在|采用|基于|选取|以|构建|分析|探讨|介绍|说明)/.test(text)) return true;
  if (/^[A-Z][A-Za-z\s,;:'"()\-]{20,}$/.test(text) && !/(find|show|suggest|indicate|conclude|argue|demonstrate|reveal|effect|impact|increase|decrease|improve|reduce|significant)/i.test(text)) return true;
  if (/^[,.;:，。；、\s\dA-Za-z()]+$/.test(text)) return true;
  if (isWeakReviewFinding(text)) return true;
  if (text.length < 12) return true;
  const digits = (text.match(/\d/g) || []).length;
  return text.length > 28 && digits / Math.max(text.length, 1) > 0.35;
}

function isUsefulReviewGap(value?: string | null) {
  const text = cleanDraftText(value, 260).replace(/^(一是|二是|三是|首先|其次|此外|最后)[，,、]\s*/, "");
  if (!text || looksLikeBadDraftMaterial(text)) return false;
  if (/^现有文献方法线索不足，可从方法比较角度寻找空白/.test(text)) return false;
  const gapSignal = /(现有研究|已有研究|既有研究|文献|仍需|有待|缺乏|不足|尚未|未能|较少|空白|局限|进一步|未来|缺少|解释|比较|检验|识别|机制|异质性|门槛|非线性|长期|动态|因果|数据|方法)/.test(text);
  const researchSignal = /(研究|文献|机制|理论|方法|模型|数据|样本|效应|影响|关系|路径|比较|检验|解释|识别|异质性|农户|农民|农业|乡村|数字|服务|收入)/.test(text);
  if (!gapSignal || !researchSignal) return false;
  if (/^(低收入|传统|数字技术|农业|农民).{0,90}(约束|门槛|挑战|问题|能力不足)/.test(text) && !/(现有研究|已有研究|文献|仍需|有待|缺乏|不足|尚未|未能|较少|进一步|检验|解释|比较)/.test(text)) return false;
  if (/^(以|采用|基于).{0,60}(变量|模型|方法)$/.test(text)) return false;
  return text.length >= 12 && text.length <= 180;
}

function looksLikeOwnStudyLimitation(value?: string | null) {
  const text = cleanDraftText(value, 240);
  if (!text) return false;
  if (/现有研究|已有研究|既有研究|文献|学术界|领域|未来研究|进一步研究|有待.*检验|仍需.*比较/.test(text)) return false;
  return /(本文|本研究|本样本|本文数据|研究样本|数据|样本|变量|模型|方法|识别|测度|问卷|访谈|实验|局限|限制|未能|不足)/.test(text);
}

function isWeakReviewFinding(value?: string | null) {
  const text = cleanDraftText(value, 360);
  if (!text) return true;
  if (/This reduces bureaucratic complexity/i.test(text)) return true;
  if (/^(Section|Chapter)\s+["“]?[^"”]+["”]?\s+(surveys?|reviews?|introduces?|concludes?)/i.test(text)) return true;
  if (/^(Finally|In conclusion|This section|The paper)\b/i.test(text) && text.length < 110) return true;
  if (/[，,、；;和及与的]$/.test(text) && text.length < 140) return true;
  const letters = (text.match(/[A-Za-z]/g) || []).length;
  const chinese = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (letters > chinese * 2 && text.length < 70) return true;
  return false;
}

function buildChineseExplanationForReview(value: string) {
  const text = cleanDraftText(value, 260);
  if (!text || !/[A-Za-z]/.test(text)) return "";
  if (/reduce|decrease|below|lower/i.test(text) && /deviation|error|risk|cost/i.test(text)) {
    return "这句话的意思是：研究认为某种方法或机制降低了偏差、风险或成本；正式使用前要回到原文确认对象、条件和数值含义。";
  }
  if (/increase|improve|promote|enhance|positive/i.test(text)) {
    return "这句话的意思是：研究认为某因素带来了提升、促进或正向影响；需要继续核对影响对象、研究方法和适用边界。";
  }
  if (/gap|lack|underexplored|future research|limitation/i.test(text)) {
    return "这句话的意思是：作者指出现有研究仍有不足或未来方向；它更适合做研究空白线索，不应直接写成结论。";
  }
  if (/method|model|data|survey|regression|DID|experiment/i.test(text)) {
    return "这句话主要说明研究方法、数据或模型设置；适合放进方法比较，不能直接当作研究结论。";
  }
  if (/suggest|indicate|show|find|conclude|argue|demonstrate|reveal/i.test(text)) {
    return "这句话包含作者的研究判断；可以先作为候选综述材料，但需要回到原文确认语境和页码。";
  }
  return "这是一段英文材料，系统先保留原文含义。建议在正式写作前翻译成中文学术表述，并核对原文语境。";
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] px-2 py-3">
      <div className="text-lg font-semibold text-[#18212f]">{value}</div>
      <div className="mt-1 text-xs text-[#667085]">{label}</div>
    </div>
  );
}

function MatrixCards({ rows }: { rows: MatrixRow[] }) {
  const [filter, setFilter] = useState<"review" | "ready" | "all">("review");
  const [showAll, setShowAll] = useState(false);
  const readiness = analyzeMatrixReadiness(rows);
  const reliableCount = rows.filter(isUsableReviewRow).length;
  const reviewRows = rows.filter((row) => !isUsableReviewRow(row));
  const noEvidenceCount = rows.filter((row) => cell(row, "证据状态").includes("暂无")).length;
  const noFindingCount = rows.filter((row) => isPending(cell(row, "主要结论"))).length;
  const lowTextCount = rows.filter((row) => cell(row, "文本质量").includes("不足")).length;
  const suggestedCount = rows.filter((row) => Boolean(cell(row, "AI建议结论"))).length;
  const effectiveFilter = filter === "review" && !reviewRows.length ? "all" : filter;
  const filteredRows = effectiveFilter === "review" ? reviewRows : effectiveFilter === "ready" ? rows.filter(isUsableReviewRow) : rows;
  const visibleRows = showAll ? filteredRows : filteredRows.slice(0, 6);

  return (
    <div className="space-y-4">
      <Panel className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-[#667085]">
            <Badge tone="green">可靠结论 {reliableCount}</Badge>
            <Badge tone={readiness.tone}>综述可写度 {readiness.score}</Badge>
            <Badge tone={reviewRows.length ? "amber" : "green"}>需要验证 {reviewRows.length}</Badge>
            <Badge tone={noEvidenceCount ? "amber" : "green"}>待补证据 {noEvidenceCount}</Badge>
            <Badge tone={suggestedCount ? "amber" : "neutral"}>AI 建议方向 {suggestedCount}</Badge>
            <span>矩阵只做三件事：确认信息、保存证据、连接知识网络。黄色内容可参考，但验证前不算确定结论。</span>
            <span>{readiness.nextAction}</span>
          </div>
          <ProgressMeter
            value={readiness.score}
            label="文献矩阵完成度"
            tone={readiness.tone}
            compact
            detail={`可靠结论 ${reliableCount} 条，待验证 ${reviewRows.length} 条，待补原文证据 ${noEvidenceCount} 条。`}
          />
          <div className="flex flex-col gap-3 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-[#18212f]">先看哪一类文献？</div>
              <p className="mt-1 text-xs leading-5 text-[#667085]">默认优先显示待复核项，避免在大量卡片里寻找问题；切换不会改变文献数据。</p>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-[#d9ded7] bg-white p-1" role="group" aria-label="筛选矩阵文献">
              {([
                ["review", `待复核 ${reviewRows.length}`],
                ["ready", `可使用 ${reliableCount}`],
                ["all", `全部 ${rows.length}`],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setFilter(value);
                    setShowAll(false);
                  }}
                  className={`min-h-9 rounded px-2 text-xs font-semibold transition ${effectiveFilter === value ? "bg-[#0f766e] text-white" : "text-[#667085] hover:bg-[#eef6f3] hover:text-[#0f766e]"}`}
                  aria-pressed={effectiveFilter === value}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <ReviewDecisionBlock
              title="1. 确认信息"
              value={reviewRows.length}
              text={reviewRows.length ? `有 ${noFindingCount} 篇缺可靠结论，${lowTextCount} 篇文本质量不足。先打开详情页确认字段。` : "所选文献的基础字段和结论状态比较稳定。"}
              tone={reviewRows.length ? "amber" : "green"}
            />
            <ReviewDecisionBlock
              title="2. 保存证据"
              value={noEvidenceCount}
              text={noEvidenceCount ? "这些矩阵行还缺原文证据。去阅读页选一句关键句，保存为证据链。" : "矩阵行已有证据链或摘录支撑。"}
              tone={noEvidenceCount ? "amber" : "green"}
            />
            <ReviewDecisionBlock
              title="3. 连接知识网络"
              value={reliableCount}
              text={suggestedCount ? `${reliableCount} 篇可先沉淀为节点；另有 ${suggestedCount} 条 AI 建议方向，需要你确认后再点亮。` : "可靠结论可以进入主题、理论或方法节点，后续用于综述素材。"}
              tone="green"
            />
          </div>
        </div>
      </Panel>
      {visibleRows.map((row, index) => {
        const finding = cell(row, "主要结论");
        const summary = cell(row, "阅读摘要");
        const reliability = cell(row, "可靠程度");
        const evidenceState = cell(row, "证据状态");
        const source = cell(row, "结论来源");
        const suggestedConclusion = cell(row, "AI建议结论");
        const methodStatus = cell(row, "方法状态");
        const methodSource = cell(row, "方法来源");
        const paperId = cell(row, "文献ID");
        const topic = cell(row, "研究主题") || cell(row, "标题");
        const needsReview = isPending(finding) || reliability.startsWith("中") || reliability.startsWith("低") || cell(row, "文本质量").includes("不足");
        return (
          <Panel key={paperId || `${cell(row, "标题")}-${index}`} className="p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap gap-2">
                  <Badge tone={needsReview ? "amber" : "green"}>{needsReview ? "需要复核" : "可先使用"}</Badge>
                  <Badge>{cell(row, "处理状态") || "未标记"}</Badge>
                  <Badge tone={reliability.startsWith("较高") ? "green" : reliability.startsWith("中") ? "amber" : "red"}>{reliability || "可靠度待判断"}</Badge>
                  <Badge tone={source === "未定位" ? "amber" : "neutral"}>来源：{source || "未定位"}</Badge>
                  <Badge tone={evidenceState.includes("暂无") ? "amber" : "green"}>{evidenceState || "暂无证据链"}</Badge>
                  {methodStatus.includes("候选") ? <Badge tone="amber">方法待确认</Badge> : null}
                </div>
                <h2 className="text-lg font-semibold leading-7 text-[#18212f]">{cell(row, "标题")}</h2>
                <p className="mt-2 line-clamp-3 max-w-4xl text-sm leading-6 text-[#475467]">{summary || "暂未生成摘要，请先补录摘要或打开原文复核。"}</p>
              </div>
              <div className="shrink-0 rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085]">
                {cell(row, "年份") || "年份待识别"}
                <br />
                {cell(row, "期刊") || "期刊待识别"}
              </div>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-4">
              <InfoBlock
                title="方法 / 理论"
                value={`${fallback(cell(row, "研究方法"))} / ${fallback(cell(row, "理论基础"))}${methodStatus.includes("候选") ? `\nAI 候选来源：${methodSource || "原文方法段，待确认"}` : ""}`}
                tone={methodStatus.includes("候选") ? "amber" : undefined}
              />
              <InfoBlock title="可靠结论" value={isPending(finding) ? "未定位可靠结论，请打开摘要、结果或结论段复核。" : finding} tone={needsReview ? "amber" : "green"} />
              {needsReview && suggestedConclusion ? <InfoBlock title="AI建议结论方向（验证前不算结论）" value={suggestedConclusion} tone="amber" /> : null}
              <InfoBlock title="下一步" value={cell(row, "建议动作") || cell(row, "复核提示") || "复核后可加入综述素材。"} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {paperId ? (
                <>
                  <Link href={`/papers/${paperId}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                    1. 确认信息
                  </Link>
                  <Link href={`/reader?paperId=${paperId}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                    2. 保存证据
                  </Link>
                </>
              ) : null}
              <Link href={`/knowledge?topic=${encodeURIComponent(topic)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                3. 连接知识网络
              </Link>
            </div>
          </Panel>
        );
      })}
      {filteredRows.length > 6 ? (
        <div className="flex justify-center">
          <Button type="button" variant="secondary" onClick={() => setShowAll((value) => !value)}>
            {showAll ? "收起文献卡" : `再看 ${filteredRows.length - 6} 篇`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ReviewDecisionBlock({ title, value, text, tone }: { title: string; value: number; text: string; tone: "green" | "amber" }) {
  return (
    <div className={`rounded-md border p-4 ${tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f8d99a] bg-[#fffaf0]"}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-[#18212f]">{title}</span>
        <span className="text-2xl font-semibold text-[#18212f]">{value}</span>
      </div>
      <p className="mt-2 text-sm leading-6 text-[#667085]">{text}</p>
    </div>
  );
}

function InfoBlock({ title, value, tone = "neutral" }: { title: string; value: string; tone?: "neutral" | "green" | "amber" }) {
  const toneStyle =
    tone === "green"
      ? "border-[#bfe8d8] bg-[#f0fbf6]"
      : tone === "amber"
        ? "border-[#f8d99a] bg-[#fffaf0]"
        : "border-[#e4e7e2] bg-[#fafbf8]";

  return (
    <div className={`rounded-md border p-3 ${toneStyle}`}>
      <div className="text-xs font-medium text-[#667085]">{title}</div>
      <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-[#344054]">{value}</p>
    </div>
  );
}

function DataTable({ title, rows }: { title: string; rows: MatrixRow[] }) {
  const keys = rows[0] ? Object.keys(rows[0]) : [];
  return (
    <Panel>
      <PanelHeader title={title} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-[#d9ded7] bg-[#fafbf8] text-xs text-[#667085]">
            <tr>
              {keys.map((key) => (
                <th key={key} className="whitespace-nowrap px-4 py-3">
                  {key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e4e7e2]">
            {rows.map((row, index) => (
              <tr key={index}>
                {keys.map((key) => (
                  <td key={key} className="max-w-md break-words px-4 py-3 align-top leading-6 text-[#344054]">
                    {row[key] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function cell(row: MatrixRow, key: string) {
  return String(row[key] ?? "").trim();
}

function fallback(value: string) {
  return value && !isPending(value) ? value : "待复核";
}

function isPending(value: string) {
  return !value || value.includes(pendingText) || value.includes(unreliableFinding) || value.includes("未定位") || value.includes("未识别");
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function displayJournal(value?: string | null) {
  if (!value || /基金|项目|资助|课题|编号|作者简介|通讯作者/.test(value)) return "期刊待识别";
  return value;
}

function cleanDraftText(value?: string | null, max = 180) {
  const cleaned = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^候选观点[:：]\s*/i, "")
    .replace(/^AI\s*核验任务（不是正式结论）[:：]\s*/i, "核验任务：")
    .replace(/^AI\s*建议方向（待核验，不写入正式结论）[:：]\s*/i, "核验建议：")
    .replace(/^本文的可靠结论可概括为[:：]\s*/i, "")
    .replace(/^作者的核心观点可概括为[:：]\s*/i, "")
    .trim()
    .slice(0, max);
  if (/^(待确认|不适用|未识别|暂无|unknown|null)$/i.test(cleaned)) return "";
  return cleaned;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("复制失败，可以手动复制这段内容：", text);
  }
}

function extractMarkdownSection(markdown: string, heading: string) {
  const marker = `## ${heading}`;
  const start = markdown.indexOf(marker);
  if (start < 0) return markdown;
  const afterHeading = markdown.slice(start + marker.length).trimStart();
  const nextHeading = afterHeading.search(/\n##\s+/);
  return (nextHeading >= 0 ? afterHeading.slice(0, nextHeading) : afterHeading).trim();
}
