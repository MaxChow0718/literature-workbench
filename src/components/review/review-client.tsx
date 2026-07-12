"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { BookOpenCheck, CheckSquare, Compass, Copy, Download, FileText, GitBranch, Grid2X2, Layers3, Network, Sparkles, Target } from "lucide-react";
import { Badge, Button, PageHeader, Panel, PanelHeader, Textarea } from "@/components/ui";
import type { Paper } from "@/components/papers/types";
import { analyzeMatrixReadiness } from "@/lib/research-intelligence";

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
    evidenceCount: number;
    generatedAt: string;
    source: string;
    aiEnhanced?: boolean;
    provider?: string;
    fallbackReason?: string;
  };
  readiness: {
    score: number;
    tone: "green" | "amber" | "red" | "neutral";
    label: string;
    summary: string;
    nextAction: string;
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

type ReviewGap = TopJournalReviewResult["researchGaps"][number];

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
  const selectionText = shouldFilter ? `，后端会先用全量文献做结构判断，再压缩核心证据文献给 AI` : "";
  return {
    paperIds,
    forceAi,
    message: `正在从${scope}${selectionText}中提炼研究空白、写作方向和综述草稿。系统会优先调用真实 AI 深度增强；若连接失败，会保留本地可复核结构包。`,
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
    (paper.status === "processed" || paper.readingStatus === "read" ? 10 : 0) +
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

function paperMatchesResearchTopic(paper: Paper, researchTopic: string) {
  const terms = researchTopic
    .split(/[;；,，、\s]+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2)
    .slice(0, 8);
  if (!terms.length) return false;
  const haystack = [paper.title, paper.keywords, paper.abstract, paper.researchTopic, paper.theoreticalBases, paper.researchMethod].filter(Boolean).join(" ");
  return terms.some((term) => haystack.includes(term));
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
  const [matrix, setMatrix] = useState<MatrixResult | null>(null);
  const [topReview, setTopReview] = useState<TopJournalReviewResult | null>(null);
  const [reviewDraft, setReviewDraft] = useState("");
  const [researchTopic, setResearchTopic] = useState(() => {
    if (typeof window === "undefined") return personalDefaultResearchTopic;
    return window.localStorage.getItem("lw.personalResearchTopic") || personalDefaultResearchTopic;
  });
  const [busy, setBusy] = useState(false);
  const [topReviewBusy, setTopReviewBusy] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void Promise.all([fetch("/api/papers"), fetch("/api/claims"), fetch("/api/knowledge-nodes"), fetch("/api/research/intelligence")])
      .then(async ([paperRes, claimRes, nodeRes, researchRes]) => {
        const loadedPapers = (await paperRes.json()).papers ?? [];
        setPapers(loadedPapers);
        setClaims((await claimRes.json()).claims ?? []);
        setNodes((await nodeRes.json()).nodes ?? []);
        setResearch((await researchRes.json()).report ?? null);
        const focusPaperId = new URLSearchParams(window.location.search).get("paperId");
        if (focusPaperId && loadedPapers.some((paper: Paper) => paper.id === focusPaperId)) {
          setSelected([focusPaperId]);
          setMessage("已从标杆论文带入综述矩阵。先生成矩阵，再查看下方的研究方案补强台。");
        }
      })
      .catch(() => {
        setMessage("文献库读取失败，请刷新页面或检查本地服务。");
      })
      .finally(() => setLoadingLibrary(false));
  }, []);

  const selectedCount = selected.length || papers.length;
  const processedCount = papers.filter((paper) => paper.status === "processed").length;
  const reviewCount = papers.filter((paper) => paper.ocrStatus === "needs_ocr" || !paper.abstract).length;

  const selectedPapers = useMemo(() => {
    if (!selected.length) return papers;
    const ids = new Set(selected);
    return papers.filter((paper) => ids.has(paper.id));
  }, [papers, selected]);

  async function generate() {
    setBusy(true);
    const paperIds = selected.length ? selected : papers.map((paper) => paper.id);
    setMessage(
      paperIds.length > 60
        ? `正在整理 ${paperIds.length} 篇文献：先生成可复核矩阵，第一次会稍慢，之后会缓存。`
        : `正在整理 ${paperIds.length} 篇文献：读取题名、摘要、关键字段和证据状态。`,
    );

    try {
      const response = await fetch("/api/review/matrix", {
        method: "POST",
        headers: { "content-type": "application/json" },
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
    }
  }

  async function generateTopReview() {
    setTopReviewBusy(true);
    const selection = buildTopReviewSelection({ papers, selectedIds: selected, researchTopic });
    setMessage(selection.message);

    try {
      const response = await fetch("/api/review/top-journal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paperIds: selection.paperIds, researchTopic, forceAi: selection.forceAi }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || "CSSCI 综述包生成失败，请稍后重试。");
      }
      const result = (await response.json()) as TopJournalReviewResult;
      setTopReview(result);
      setReviewDraft(result.reviewDraft.fullDraft);
      window.setTimeout(() => document.getElementById("top-review-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      setMessage(
        result.meta.aiEnhanced
          ? `${selection.donePrefix}已完成真实 AI 深度综述：生成 ${result.researchGaps.length} 个研究空白、${result.writingDirections.length} 个写作方向和一版可编辑综述草稿。请先看研究空白、证据边界和下一步，再复制。`
          : `${selection.donePrefix}已生成本地结构化综述包：包含 ${result.researchGaps.length} 个研究空白和 ${result.writingDirections.length} 个写作方向，但这不是深度 AI 定稿。请优先核对研究空白和证据边界，再决定是否进入写作。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "CSSCI 综述包生成失败，请稍后重试。");
    } finally {
      setTopReviewBusy(false);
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
    const paperIds = selected.length ? selected : papers.map((paper) => paper.id);
    const response = await fetch("/api/export/matrix", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds }),
    });
    triggerDownload(await response.blob(), "literature-matrix.csv");
  }

  async function exportWordCompatible() {
    const paperIds = selected.length ? selected : papers.map((paper) => paper.id);
    const response = await fetch("/api/export/word", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paperIds }),
    });
    triggerDownload(await response.blob(), "review-material-word-compatible.md");
  }

  function togglePaper(id: string, checked: boolean) {
    setSelected((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((item) => item !== id)));
  }

  function selectProcessed() {
    setSelected(papers.filter((paper) => paper.status === "processed").map((paper) => paper.id));
  }

  function updateResearchTopic(value: string) {
    setResearchTopic(value);
    if (typeof window !== "undefined") window.localStorage.setItem("lw.personalResearchTopic", value);
  }

  return (
    <>
      <PageHeader
        eyebrow="个人研究推进台"
        title="从 90 多篇文献里找选题、空白和综述主线"
        description="现在专注服务你的研究：围绕农业社会化服务、数字农业和农民增收，把已上传文献转成研究空白、可写方向、证据链和 CSSCI 中文综述素材。"
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv} disabled={!papers.length}>
              <Download className="h-4 w-4" aria-hidden />
              导出矩阵 CSV
            </Button>
            <Button variant="secondary" onClick={exportWordCompatible} disabled={!papers.length}>
              <Download className="h-4 w-4" aria-hidden />
              Word 兼容文本
            </Button>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <Panel className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18212f]">
              <Layers3 className="h-4 w-4 text-[#0f766e]" aria-hidden />
              先做什么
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

          <Panel className="p-4">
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

          <Panel className="p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <MiniStat label="已选" value={selectedCount} />
              <MiniStat label="已解析" value={processedCount} />
              <MiniStat label="待复核" value={reviewCount} />
            </div>
            <div className="mt-4 grid gap-2">
              <Button variant="secondary" onClick={() => setSelected(papers.map((paper) => paper.id))} disabled={!papers.length}>
                <CheckSquare className="h-4 w-4" aria-hidden />
                全选文献
              </Button>
              <Button variant="secondary" onClick={selectProcessed} disabled={!processedCount}>
                只选已解析
              </Button>
              <Button variant="ghost" onClick={() => setSelected([])} disabled={!selected.length}>
                清空选择
              </Button>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="选择文献" />
            <div className="thin-scrollbar max-h-[620px] divide-y divide-[#e4e7e2] overflow-auto">
              {papers.map((paper) => (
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
                      <Badge tone={paper.status === "processed" ? "green" : "neutral"}>{paper.status === "processed" ? "已解析" : "待处理"}</Badge>
                      {paper.ocrStatus === "needs_ocr" ? <Badge tone="amber">可能需要 OCR</Badge> : null}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </Panel>
        </aside>

        <main className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-wrap items-center gap-2 text-sm text-[#667085]">
              <Grid2X2 className="h-4 w-4 text-[#0f766e]" aria-hidden />
              {loadingLibrary ? "正在读取文献库..." : `当前将处理 ${selectedPapers.length} 篇文献`}
              {matrix?.reviewReminder ? <Badge tone="amber">{matrix.reviewReminder}</Badge> : null}
              {message ? <span>{message}</span> : null}
            </div>
          </Panel>

          <PersonalResearchCommandPanel
            paperCount={selectedPapers.length}
            processedCount={processedCount}
            reviewCount={reviewCount}
            researchTopic={researchTopic}
            research={research}
            topReview={topReview}
            matrixReady={Boolean(matrix)}
            loadingLibrary={loadingLibrary}
            busy={topReviewBusy || busy}
            onGenerateTopReview={generateTopReview}
            onGenerateMatrix={generate}
          />

          <TopJournalReviewPanel
            paperCount={loadingLibrary ? 0 : selectedPapers.length}
            result={topReview}
            busy={topReviewBusy}
            onGenerate={generateTopReview}
            onCopy={() => topReview?.reviewDraft?.fullDraft && copyText(topReview.reviewDraft.fullDraft)}
            onSaveGapToKnowledge={saveGapToKnowledgeNetwork}
            onSaveGapToEvidence={saveGapToEvidenceChain}
          />

          {research ? <ResearchOpportunityPanel report={research} /> : null}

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
          ) : (
            <Panel className="p-8">
              <div className="mx-auto max-w-xl text-center">
                <FileText className="mx-auto h-10 w-10 text-[#0f766e]" aria-hidden />
                <h2 className="mt-3 text-lg font-semibold text-[#18212f]">先生成一版可复核矩阵</h2>
                <p className="mt-2 text-sm leading-6 text-[#667085]">
                  它不会直接替你写论文，而是把每篇文献先变成“研究什么、怎么研究、有什么可靠结论、哪里需要复核”的素材卡。
                </p>
                <Button className="mt-4" onClick={generate} disabled={busy || !papers.length}>
                  <Sparkles className="h-4 w-4" aria-hidden />
                  {busy ? "正在整理" : "生成证据矩阵"}
                </Button>
              </div>
            </Panel>
          )}
        </main>
      </div>
    </>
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
}: {
  paperCount: number;
  result: TopJournalReviewResult | null;
  busy: boolean;
  onGenerate: () => void;
  onCopy: () => void;
  onSaveGapToKnowledge: (gap: ReviewGap) => Promise<string>;
  onSaveGapToEvidence: (gap: ReviewGap) => Promise<string>;
}) {
  return (
    <Panel id="top-review-panel" className="scroll-mt-24 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-[#0f766e]" aria-hidden />
            <h2 className="text-lg font-semibold text-[#18212f]">研究空白与 CSSCI 中文综述</h2>
            {result ? <Badge tone={result.readiness.tone}>{result.readiness.score} 分</Badge> : <Badge tone="amber">先生成</Badge>}
            {result?.meta.aiEnhanced ? <Badge tone="green">真实 AI 增强</Badge> : result ? <Badge tone="amber">本地规则回退</Badge> : null}
          </div>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            目标只有一个：把已上传文献变成“能不能写、写什么、还缺什么证据、可复制哪段草稿”。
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
              复制综述草稿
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
              <Badge tone={result.meta.evidenceCount ? "green" : "amber"}>{result.meta.evidenceCount} 条证据</Badge>
              {result.meta.provider ? <Badge tone="green">{result.meta.provider}</Badge> : null}
            </div>
            <h3 className="mt-3 text-base font-semibold text-[#18212f]">{result.thesis.title}</h3>
            <p className="mt-2 text-sm leading-6 text-[#344054]">{result.thesis.centralArgument}</p>
            <p className="mt-2 text-sm leading-6 text-[#0f766e]">下一步：{result.readiness.nextAction}</p>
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

          {result.qualityWarnings.length ? (
            <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
              <div className="font-semibold">质量提醒</div>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.qualityWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.meta.fallbackReason ? (
            <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
              真实 AI 暂未完成增强，当前使用本地规则结果。原因：{result.meta.fallbackReason}
            </div>
          ) : null}

          <div id="review-gaps-directions" className="scroll-mt-24 grid gap-4 xl:grid-cols-2">
            <TopReviewBlock
              icon={<Compass className="h-4 w-4" aria-hidden />}
              title="最值得推进的研究空白"
              items={result.researchGaps.slice(0, 4).map((gap) => ({
                title: gap.title,
                body: gap.whyGap,
                meta: gap.suggestedQuestion,
                foot: gap.risk,
                evidenceLevel: gap.evidenceLevel,
                maturityScore: gap.maturityScore,
                maturityLabel: gap.maturityLabel,
                maturityDecision: gap.maturityDecision,
                maturityReasons: gap.maturityReasons,
                writability: gap.writability,
                verificationAction: gap.verificationAction,
              }))}
            />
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

          <GapEvidenceWorkspace gaps={result.researchGaps.slice(0, 5)} onSaveGapToKnowledge={onSaveGapToKnowledge} onSaveGapToEvidence={onSaveGapToEvidence} />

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
                <h3 className="text-base font-semibold text-[#18212f]">CSSCI 中文综述草稿</h3>
                <p className="mt-1 text-sm leading-6 text-[#667085]">
                  这是可编辑草稿，用来帮你搭结构和找论证路径；正式写作前仍要逐条核对原文、页码和引用格式。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => copyText(extractMarkdownSection(result.reviewDraft.fullDraft, "一、可改写综述段落示范"))}>
                  <Copy className="h-4 w-4" aria-hidden />
                  复制段落示范
                </Button>
                <Button type="button" variant="secondary" onClick={onCopy}>
                  <Copy className="h-4 w-4" aria-hidden />
                  复制全文
                </Button>
              </div>
            </div>
            <Textarea value={result.reviewDraft.fullDraft} readOnly rows={18} className="mt-3 leading-7" />
          </div>
        </div>
      )}
    </Panel>
  );
}

function PersonalResearchCommandPanel({
  paperCount,
  processedCount,
  reviewCount,
  researchTopic,
  research,
  topReview,
  matrixReady,
  loadingLibrary,
  busy,
  onGenerateTopReview,
  onGenerateMatrix,
}: {
  paperCount: number;
  processedCount: number;
  reviewCount: number;
  researchTopic: string;
  research: ResearchWorkspaceReport | null;
  topReview: TopJournalReviewResult | null;
  matrixReady: boolean;
  loadingLibrary: boolean;
  busy: boolean;
  onGenerateTopReview: () => void;
  onGenerateMatrix: () => void;
}) {
  const opportunityCount = research?.opportunities.length ?? 0;
  const bestGap = topReview?.researchGaps.find((gap) => gap.evidenceLevel === "high" || gap.evidenceLevel === "medium") ?? topReview?.researchGaps[0];
  const command = loadingLibrary
    ? "正在读取文献库，稍等几秒后会自动显示本次要处理的文献数量。"
    : topReview
    ? bestGap
      ? `优先推进：${bestGap.title}。先核验证据候选，再把“可写段落草稿”改成你的综述段落。`
      : "已经生成综述包，但还没有稳定空白。先看研究空白和证据边界，再回到阅读页补证据。"
    : opportunityCount
      ? `已有 ${opportunityCount} 个研究切口。建议直接生成 CSSCI 综述包，把切口转成研究问题和写作段落。`
      : matrixReady
        ? "矩阵已生成，但研究切口还不够明确。先补 3-5 条原文证据，再重新生成综述。"
        : "先生成 CSSCI 综述包；系统会自动筛核心文献，不需要你先手动整理全部 90 多篇。";

  return (
    <Panel className="border-[#b7e2d4] bg-[#f7fffb] p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">个人研究模式</Badge>
            <Badge>{loadingLibrary ? "读取中" : `${paperCount} 篇进入分析`}</Badge>
            <Badge tone={processedCount ? "green" : "amber"}>{processedCount} 篇已解析</Badge>
            {reviewCount ? <Badge tone="amber">{reviewCount} 篇需复核</Badge> : <Badge tone="green">文本状态良好</Badge>}
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">现在最该做什么？</h2>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{command}</p>
          <p className="mt-2 text-xs leading-5 text-[#667085]">
            当前研究方向：{researchTopic || "未填写"}。这里的目标不是堆摘要，而是把文献变成“问题谱系、理论机制、证据边界、可写综述段落”。
          </p>
        </div>
        <div className="grid shrink-0 gap-2 sm:grid-cols-2 xl:w-[360px]">
          <Button type="button" onClick={onGenerateTopReview} disabled={loadingLibrary || busy || !paperCount} className="w-full">
            <BookOpenCheck className="h-4 w-4" aria-hidden />
            生成空白与综述
          </Button>
          <Button type="button" variant="secondary" onClick={onGenerateMatrix} disabled={loadingLibrary || busy || !paperCount} className="w-full">
            <Grid2X2 className="h-4 w-4" aria-hidden />
            刷新证据矩阵
          </Button>
        </div>
      </div>
    </Panel>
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
      title: "1. 先判断能不能写",
      text: `${result.readiness.score} 分，${result.researchGaps.length} 个研究空白。先看哪些方向真的有证据基础。`,
      href: "#review-gaps-directions",
      action: "看空白和方向",
    },
    {
      title: "2. 再补原文证据",
      text: "没有原文证据的判断只能当候选。把能支撑观点的句子保存下来，再进入证据链。",
      href: "#gap-evidence-workspace",
      action: "看证据候选",
    },
    {
      title: "3. 转成选题方案",
      text: "把空白继续拆成研究问题、理论机制、假设方向、数据方法和主要风险。",
      href: "#proposal-blueprint",
      action: "看方案骨架",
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
          const copyPayload = [
            `# ${proposal.title}`,
            `研究问题：${proposal.researchQuestion}`,
            `理论机制：${proposal.theoreticalMechanism}`,
            `假设方向：${proposal.hypotheses.join("；")}`,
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
                  <Badge tone="green">方案 {index + 1}</Badge>
                  <h4 className="mt-2 text-base font-semibold leading-6 text-[#18212f]">{proposal.title}</h4>
                </div>
                <Button type="button" variant="ghost" onClick={() => copyText(copyPayload)}>
                  <Copy className="h-4 w-4" aria-hidden />
                  复制
                </Button>
              </div>

              <div className="mt-3 space-y-3 text-sm leading-6 text-[#344054]">
                <ProposalField title="研究问题" text={proposal.researchQuestion} />
                <ProposalField title="理论机制" text={proposal.theoreticalMechanism} />
                <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                  <div className="text-xs font-semibold text-[#667085]">假设方向</div>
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
        {items.map((item) => {
          const brief = conciseReviewDecision(item.body, item.title);
          const risk = conciseReviewDecision(item.foot, "风险");
          return (
          <div key={item.title} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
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
              </div>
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
        {gaps.map((gap, index) => (
          <div key={gap.id || gap.title} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-4">
            {(() => {
              const gapId = gap.id || gap.title;
              const busy = actionState?.gapId === gapId && actionState.status === "busy";
              return (
            <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={gap.evidenceLevel === "high" ? "green" : gap.evidenceLevel === "medium" ? "amber" : "red"}>{evidenceLevelLabel(gap.evidenceLevel || "low")}</Badge>
                  <Badge>{gap.cluster}</Badge>
                  <span className="text-xs text-[#667085]">空白 {index + 1}</span>
                </div>
                <h4 className="mt-2 text-base font-semibold text-[#18212f]">{gap.title}</h4>
              </div>
              <div className="flex flex-wrap gap-2">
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
                  {gap.evidenceLevel === "low" ? "复制核验任务" : "复制段落草稿"}
                </Button>
              </div>
            </div>
              );
            })()}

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
                <div className="text-sm font-semibold text-[#0f766e]">{gap.evidenceLevel === "low" ? "核验任务草稿" : "可写段落草稿"}</div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-[#344054]">{gap.writableParagraph || "暂不建议直接写成段落，请先补原文证据。"}</p>
                {gap.evidenceLevel === "low" ? (
                  <p className="mt-2 rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-xs leading-5 text-[#92400e]">
                    这不是正式综述段落。当前证据不足时，系统只给你下一步该核对什么，避免把候选空白写成确定结论。
                  </p>
                ) : null}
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
                <div className="mt-3 grid gap-3 xl:grid-cols-2">
                  {gap.evidenceCandidates.slice(0, 6).map((candidate) => (
                    <div key={candidate.id} className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={candidate.type === "claim_link" ? "green" : candidate.type === "evidence" ? "amber" : "neutral"}>{evidenceTypeLabel(candidate.type)}</Badge>
                        {candidate.pageNumber ? <Badge>第 {candidate.pageNumber} 页</Badge> : null}
                        {candidate.writingUse ? <Badge>{candidate.writingUse}</Badge> : null}
                      </div>
                      <p className="mt-2 line-clamp-4 text-sm leading-6 text-[#344054]">{candidate.text}</p>
                      <p className="mt-2 text-xs leading-5 text-[#667085]">{candidate.explanation}</p>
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
          </div>
        ))}
      </div>
    </div>
  );
}

function gapReviewOutputText(gap: TopJournalReviewResult["researchGaps"][number]) {
  const heading = gap.evidenceLevel === "low" ? "研究空白核验任务" : "综述段落草稿";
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

function ResearchOpportunityPanel({ report }: { report: ResearchWorkspaceReport }) {
  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={report.tone}>{report.score} 分</Badge>
            <Badge>{report.label}</Badge>
            <Badge tone={report.opportunities.length ? "green" : "amber"}>{report.opportunities.length} 个研究切口</Badge>
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">研究空白雷达</h2>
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
  const hasCleanEvidence = claim.evidenceLinks.some((link) => {
    const text = cleanDraftText(link.originalText, 260);
    return text.length >= 28 && !looksLikeBadDraftMaterial(text);
  });
  return evidenceCount >= 2 && hasCleanEvidence && !looksLikeBadDraftMaterial(title) && !/^候选观点|^待确认观点/.test(claim.title || claim.statement || "");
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
  const readiness = analyzeMatrixReadiness(rows);
  const reliableCount = rows.filter(isUsableReviewRow).length;
  const reviewRows = rows.filter((row) => !isUsableReviewRow(row));
  const noEvidenceCount = rows.filter((row) => cell(row, "证据状态").includes("暂无")).length;
  const noFindingCount = rows.filter((row) => isPending(cell(row, "主要结论"))).length;
  const lowTextCount = rows.filter((row) => cell(row, "文本质量").includes("不足")).length;
  const suggestedCount = rows.filter((row) => Boolean(cell(row, "AI建议结论"))).length;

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
      {rows.map((row, index) => {
        const finding = cell(row, "主要结论");
        const summary = cell(row, "阅读摘要");
        const reliability = cell(row, "可靠程度");
        const evidenceState = cell(row, "证据状态");
        const source = cell(row, "结论来源");
        const suggestedConclusion = cell(row, "AI建议结论");
        const paperId = cell(row, "文献ID");
        const topic = cell(row, "研究主题") || cell(row, "标题");
        const needsReview = isPending(finding) || reliability.startsWith("中") || reliability.startsWith("低") || cell(row, "文本质量").includes("不足");
        return (
          <Panel key={index} className="p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap gap-2">
                  <Badge tone={needsReview ? "amber" : "green"}>{needsReview ? "需要复核" : "可先使用"}</Badge>
                  <Badge>{cell(row, "处理状态") || "未标记"}</Badge>
                  <Badge tone={reliability.startsWith("较高") ? "green" : reliability.startsWith("中") ? "amber" : "red"}>{reliability || "可靠度待判断"}</Badge>
                  <Badge tone={source === "未定位" ? "amber" : "neutral"}>来源：{source || "未定位"}</Badge>
                  <Badge tone={evidenceState.includes("暂无") ? "amber" : "green"}>{evidenceState || "暂无证据链"}</Badge>
                </div>
                <h2 className="text-lg font-semibold leading-7 text-[#18212f]">{cell(row, "标题")}</h2>
                <p className="mt-2 max-w-4xl text-sm leading-6 text-[#475467]">{summary || "暂未生成摘要，请先补录摘要或打开原文复核。"}</p>
              </div>
              <div className="shrink-0 rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-xs leading-5 text-[#667085]">
                {cell(row, "年份") || "年份待识别"}
                <br />
                {cell(row, "期刊") || "期刊待识别"}
              </div>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-4">
              <InfoBlock title="方法 / 理论" value={`${fallback(cell(row, "研究方法"))} / ${fallback(cell(row, "理论基础"))}`} />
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
      <p className="mt-1 text-sm leading-6 text-[#344054]">{value}</p>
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
                  <td key={key} className="max-w-md px-4 py-3 align-top leading-6 text-[#344054]">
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
