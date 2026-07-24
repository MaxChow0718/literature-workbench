"use client";

import Link from "next/link";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  EyeOff,
  FileText,
  GitBranch,
  Lightbulb,
  Link2,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import { Badge, Button, Field, Input, PageHeader, Panel, PanelHeader, ProgressMeter, Select, Textarea } from "@/components/ui";
import type { Excerpt, Paper } from "@/components/papers/types";
import { analyzeKnowledgeNetwork } from "@/lib/research-intelligence";
import { refreshBackgroundTasks, startBackgroundTask } from "@/lib/background-task-client";
import { assessKnowledgeNodeQuality, knowledgeNodeSemanticPriority } from "@/lib/knowledge-node-quality.mjs";

type KnowledgeEdgeNode = {
  id: string;
  title: string;
  type: string;
  status?: string;
  evidenceCount?: number;
  paperCount?: number;
  relationType?: string | null;
  description?: string | null;
  sharedPaperCount?: number;
  sharedExcerptCount?: number;
};

type KnowledgeNode = {
  id: string;
  title: string;
  type: string;
  description?: string | null;
  status: string;
  evidenceCount: number;
  paperCount: number;
  candidateEvidenceCount?: number;
  candidatePaperCount?: number;
  relationCount?: number;
  relationType?: string | null;
  aiSuggested?: boolean;
  confirmedByUser?: boolean;
  userNote?: string | null;
  writingUse?: string | null;
  researchQuestion?: string | null;
  updatedAt: string;
  papers?: { paper: Paper }[];
  excerpts?: { excerpt: Excerpt & { paper: Paper } }[];
  outgoingEdges?: { relationType?: string | null; description?: string | null; targetNode: KnowledgeEdgeNode }[];
  incomingEdges?: { relationType?: string | null; description?: string | null; sourceNode: KnowledgeEdgeNode }[];
};

type GraphNodeLike = KnowledgeEdgeNode &
  Partial<Pick<KnowledgeNode, "papers" | "excerpts" | "status" | "userNote" | "writingUse">>;

type SuggestedNode = {
  title: string;
  nodeType: string;
  reason: string;
  confidence?: number;
};

type SimilarKnowledgeGroup = {
  id: string;
  label: string;
  type: string;
  nodes: KnowledgeNode[];
  paperCount: number;
  evidenceCount: number;
  reason: string;
};

type ResearchTone = "green" | "amber" | "red" | "neutral";

type ResearchMentorChecklistItem = {
  title: string;
  score: number;
  tone: ResearchTone;
  status: string;
  advice: string;
  nextAction: string;
};

type ResearchWritingRoute = {
  title: string;
  type: "review" | "empirical" | "theory" | "data";
  score: number;
  tone: ResearchTone;
  why: string;
  question: string;
  evidenceTask: string;
  nextAction: string;
};

type ResearchWorkspaceReport = {
  score: number;
  tone: ResearchTone;
  label: string;
  summary: string;
  nextAction: string;
  clusters: Array<{ id: string; label: string; type: string; paperCount: number; evidenceCount: number; confirmedPaperCount?: number; strength: number; nextAction: string }>;
  opportunities: Array<{ id: string; title: string; topic: string; score: number; tone: ResearchTone; gap: string; suggestedQuestion: string; evidenceNeed: string }>;
  mentorChecklist?: ResearchMentorChecklistItem[];
  writingRoutes?: ResearchWritingRoute[];
};

type NodeChecklistItem = {
  title: string;
  status: string;
  text: string;
  done: boolean;
  tone: "green" | "amber";
  href?: string;
  actionLabel?: string;
};

function isRelationEvidenceBacked(node: { sharedPaperCount?: number | null; sharedExcerptCount?: number | null }) {
  return Number(node.sharedPaperCount ?? 0) > 0 || Number(node.sharedExcerptCount ?? 0) > 0;
}

type ViewMode = "all" | "topic" | "theory" | "method";
type GraphScope = "related" | "strong" | "all";

const nodeTypes = [
  ["topic", "研究主题"],
  ["subtopic", "子主题"],
  ["theory", "理论"],
  ["concept", "概念"],
  ["method", "研究方法"],
  ["data", "数据来源"],
  ["variable", "核心变量"],
  ["finding", "研究结论"],
  ["debate", "研究争议"],
  ["gap", "研究空白"],
  ["quote", "可引用语句"],
  ["representative_paper", "代表性文献"],
] as const;

const viewTabs: Array<{ value: ViewMode; label: string; description: string }> = [
  { value: "all", label: "全部", description: "主题、理论、方法和变量" },
  { value: "topic", label: "主题", description: "研究主题、概念、结论、争议和空白" },
  { value: "theory", label: "理论", description: "理论基础、机制和解释框架" },
  { value: "method", label: "方法", description: "方法、数据来源和核心变量" },
];

const viewTypeGroups: Record<ViewMode, string[]> = {
  all: [],
  topic: ["topic", "subtopic", "concept", "finding", "debate", "gap"],
  theory: ["theory"],
  method: ["method", "data", "variable"],
};

export function KnowledgeTreeClient() {
  const [nodes, setNodes] = useState<KnowledgeNode[]>([]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(() => getInitialSearchParam("q"));
  const [type, setType] = useState("");
  const [view, setView] = useState<ViewMode>("all");
  const [suggestText, setSuggestText] = useState("");
  const [suggestedNodes, setSuggestedNodes] = useState<SuggestedNode[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState("");
  const [showAllSuggested, setShowAllSuggested] = useState(false);
  const [showAllConfirmed, setShowAllConfirmed] = useState(false);
  const [manualPanelOpen, setManualPanelOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [evidencePanelOpen, setEvidencePanelOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [research, setResearch] = useState<ResearchWorkspaceReport | null>(null);

  const uniqueNodes = useMemo(() => uniqueKnowledgeNodes(nodes), [nodes]);
  const cleanNodes = useMemo(() => uniqueNodes.filter(isDisplayableKnowledgeNode), [uniqueNodes]);
  const hiddenNodes = useMemo(() => uniqueNodes.filter((node) => !isDisplayableKnowledgeNode(node)), [uniqueNodes]);
  const suggestedToConfirm = useMemo(
    () => cleanNodes.filter((node) => node.aiSuggested && !node.confirmedByUser).sort((a, b) => knowledgePriority(b) - knowledgePriority(a) || b.paperCount - a.paperCount),
    [cleanNodes],
  );
  const visibleSuggested = useMemo(() => (showAllSuggested ? suggestedToConfirm : suggestedToConfirm.slice(0, 3)), [showAllSuggested, suggestedToConfirm]);
  const hiddenSuggestedCount = Math.max(suggestedToConfirm.length - visibleSuggested.length, 0);
  const litNodes = useMemo(
    () => cleanNodes.filter((node) => node.confirmedByUser).sort((a, b) => knowledgePriority(b) - knowledgePriority(a)),
    [cleanNodes],
  );

  const filteredLitNodes = useMemo(() => {
    const allowedTypes = viewTypeGroups[view];
    return litNodes.filter((node) => {
      if (allowedTypes.length && !allowedTypes.includes(node.type)) return false;
      return true;
    });
  }, [litNodes, view]);
  const coreLitNodes = useMemo(
    () => filteredLitNodes.filter((node) => assessKnowledgeNodeQuality(node).coreReady),
    [filteredLitNodes],
  );
  const detailLitNodes = useMemo(
    () => filteredLitNodes.filter((node) => !assessKnowledgeNodeQuality(node).coreReady),
    [filteredLitNodes],
  );
  const focusedCandidate = useMemo(() => filteredLitNodes.find((node) => node.id === focusedNodeId), [filteredLitNodes, focusedNodeId]);
  const visibleLitNodes = useMemo(() => {
    if (showAllConfirmed) return filteredLitNodes;
    if (focusedCandidate && !coreLitNodes.some((node) => node.id === focusedCandidate.id)) return [focusedCandidate, ...coreLitNodes];
    return coreLitNodes.length ? coreLitNodes : filteredLitNodes.slice(0, 1);
  }, [coreLitNodes, filteredLitNodes, focusedCandidate, showAllConfirmed]);
  const visibleConfirmedCards = useMemo(() => (showAllConfirmed ? filteredLitNodes : coreLitNodes.slice(0, 6)), [coreLitNodes, filteredLitNodes, showAllConfirmed]);
  const hiddenConfirmedCount = Math.max(filteredLitNodes.length - visibleConfirmedCards.length, 0);
  const focusedNode = useMemo(
    () => focusedCandidate ?? visibleLitNodes[0],
    [focusedCandidate, visibleLitNodes],
  );
  const duplicateNodeGroups = useMemo(() => findSimilarKnowledgeNodeGroups(filteredLitNodes), [filteredLitNodes]);

  const stats = useMemo(() => {
    const frequent = cleanNodes.filter((node) => node.paperCount >= 3).length;
    const completed = cleanNodes.filter((node) => node.evidenceCount > 0 && node.paperCount > 0 && node.writingUse).length;
    return {
      suggested: suggestedToConfirm.length,
      confirmed: litNodes.length,
      frequent,
      completed,
      hidden: hiddenNodes.length,
    };
  }, [cleanNodes, hiddenNodes.length, litNodes.length, suggestedToConfirm.length]);

  const excerpts = useMemo(
    () =>
      papers.flatMap((paper) =>
        (paper.excerpts ?? []).map((excerpt) => ({
          ...excerpt,
          paper,
        })),
      ),
    [papers],
  );

  async function load() {
    setLoading(true);
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (type) params.set("type", type);
    try {
      const [nodeRes, paperRes, researchRes] = await Promise.all([fetch(`/api/knowledge-nodes?${params.toString()}`), fetch("/api/papers"), fetch("/api/research/intelligence")]);
      setNodes((await nodeRes.json()).nodes ?? []);
      setPapers((await paperRes.json()).papers ?? []);
      setResearch((await researchRes.json()).report ?? null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (type) params.set("type", type);
    void Promise.all([fetch(`/api/knowledge-nodes?${params.toString()}`), fetch("/api/papers"), fetch("/api/research/intelligence")]).then(async ([nodeRes, paperRes, researchRes]) => {
      setNodes((await nodeRes.json()).nodes ?? []);
      setPapers((await paperRes.json()).papers ?? []);
      setResearch((await researchRes.json()).report ?? null);
    }).catch(() => setMessage("知识网络加载失败，请检查本地服务后重试。"))
      .finally(() => setLoading(false));
  }, [query, type]);

  async function createNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const body = Object.fromEntries(new FormData(formElement).entries());
    const title = String(body.title || "");
    const nodeType = String(body.type || "topic");
    if (!isDisplayableKnowledgeTitle(title, nodeType)) {
      setMessage("这个标题不像稳定知识点。请改成简短的主题、理论、方法或变量名称。");
      return;
    }

    setBusy(true);
    setMessage("");
    const response = await fetch("/api/knowledge-nodes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, confirmedByUser: true }),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (response.ok) {
      formElement.reset();
      setMessage("节点已创建并点亮。");
      await load();
    } else {
      setMessage(data.error || "节点创建失败。");
    }
  }

  async function suggestNodes() {
    if (!suggestText.trim()) return;
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/knowledge-nodes", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: suggestText }),
    });
    const data = await response.json();
    const candidates: SuggestedNode[] = data.payload?.nodes ?? [];
    const cleanCandidates = candidates.filter((node) => isDisplayableKnowledgeTitle(node.title, node.nodeType));
    setSuggestedNodes(cleanCandidates);
    setMessage(cleanCandidates.length ? "已生成候选节点，请逐条确认。" : data.payload?.reviewReminder || "没有识别到稳定知识点。");
    if (cleanCandidates.length) scrollToKnowledgeSection("pending-nodes");
    setBusy(false);
  }

  async function rebuildKnowledgeTree() {
    setBusy(true);
    setMessage("正在从文献库重新生成知识网络候选节点...");
    try {
      const backgroundTaskId = await startBackgroundTask({
        kind: "knowledge_rebuild",
        title: "从文献库更新知识网络",
        totalItems: papers.length,
        resultUrl: "/knowledge",
      });
      const response = await fetch("/api/knowledge-nodes/rebuild", {
        method: "POST",
        headers: { "content-type": "application/json", ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}) },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "知识网络重建失败");
      }
      await load();
      setMessage(data.message || "已根据文献库刷新知识网络候选。");
      scrollToKnowledgeSection("pending-nodes");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "知识网络重建失败");
    } finally {
      setBusy(false);
      refreshBackgroundTasks();
    }
  }

  async function confirmExistingNode(node: KnowledgeNode) {
    await fetch(`/api/knowledge-nodes/${node.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmedByUser: true, status: node.paperCount >= 3 ? "frequent" : "appeared" }),
    });
    setFocusedNodeId(node.id);
    setMessage(`已点亮“${node.title}”。页面已跳到知识网络工作台：先看支撑文献和原文证据，再决定能否进入综述。`);
    await load();
    scrollToKnowledgeSection("knowledge-network-main");
  }

  async function confirmSuggestion(node: SuggestedNode) {
    if (!isDisplayableKnowledgeTitle(node.title, node.nodeType)) {
      setMessage("这个候选节点质量不够稳定，已阻止写入知识网络。");
      return;
    }

    const response = await fetch("/api/knowledge-nodes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: node.title,
        type: node.nodeType,
        description: node.reason,
        aiSuggested: true,
        confirmedByUser: true,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      setSuggestedNodes((prev) => prev.filter((item) => item.title !== node.title));
      if (data.node?.id) setFocusedNodeId(data.node.id);
      setMessage("候选节点已确认并点亮。页面已跳到知识网络工作台：先补支撑文献和原文摘录，再写入综述素材。");
      await load();
      scrollToKnowledgeSection("knowledge-network-main");
    } else {
      setMessage(data.error || "候选节点无法确认。");
    }
  }

  async function deleteNode(node: KnowledgeNode) {
    const confirmed = window.confirm(`删除知识节点“${node.title}”吗？\n\n会移除它与文献、摘录的关联，但不会删除原文献。`);
    if (!confirmed) return;
    await fetch(`/api/knowledge-nodes/${node.id}`, { method: "DELETE" });
    await load();
  }

  async function linkEvidence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const nodeId = form.get("nodeId")?.toString();
    const paperId = form.get("paperId")?.toString();
    const excerptId = form.get("excerptId")?.toString();
    const writingUse = form.get("writingUse")?.toString();
    if (!nodeId) return;

    if (paperId) {
      await fetch(`/api/knowledge-nodes/${nodeId}/link-paper`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paperId, relationType: "supports" }),
      });
    }
    if (excerptId) {
      await fetch(`/api/knowledge-nodes/${nodeId}/link-excerpt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ excerptId, writingUse }),
      });
    }
    formElement.reset();
    setFocusedNodeId(nodeId);
    setMessage("证据关联已建立。页面已跳到该节点工作台，请检查支撑文献、原文证据和下一步动作是否正确。");
    await load();
    scrollToKnowledgeSection("knowledge-network-main");
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-5 pb-10">
        <PageHeader
          eyebrow="研究网络"
          title="知识网络"
          description="正在读取核心节点、支撑文献、原文证据和关系强度。载入完成前不会显示空网络结论。"
          actions={<Badge tone="neutral">正在载入</Badge>}
        />
        <Panel className="border-[#b9ded6] bg-[var(--accent-soft)] px-4 py-4">
          <ProgressMeter
            indeterminate
            label="正在载入知识网络"
            detail="文献较多时需要数秒。完成后会显示核心节点、待确认候选、支撑文献和下一步任务。"
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <PageHeader
        eyebrow="研究网络"
        title="知识网络"
        description="从一个节点进入：看支撑文献、原文证据、相邻理论与方法，再决定是否写入综述。"
        actions={
          <Button type="button" variant="secondary" onClick={() => setControlsOpen((open) => !open)} aria-expanded={controlsOpen}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {controlsOpen ? "收起整理工具" : "需要时筛选或补充"}
          </Button>
        }
      />

      {message ? <Panel className="p-3 text-sm leading-6 text-[#0f766e]">{message}</Panel> : null}

      {busy ? (
        <Panel className="border-[#b9ded6] bg-[var(--accent-soft)] px-4 py-3">
          <ProgressMeter
            indeterminate
            label="后台正在更新知识网络"
            detail="正在读取文献、生成候选节点或保存关系。完成后会刷新节点、证据和网络成熟度。"
          />
        </Panel>
      ) : null}

      <KnowledgeWorkflowGuide stats={stats} focusedNode={focusedNode} research={research} visibleNodeCount={visibleLitNodes.length} />

      <details className="lw-disclosure">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#344054]">查看网络统计与研究摘要</summary>
        <div className="space-y-4 border-t border-[#e4e7e2] p-4">
          <div className="grid gap-3 md:grid-cols-5">
            <Stat label="待确认" value={stats.suggested} tone="amber" />
            <Stat label="已点亮" value={stats.confirmed} tone="green" />
            <Stat label="高频节点" value={stats.frequent} tone="violet" />
            <Stat label="整理完成" value={stats.completed} tone="green" />
            <Stat label="已隐藏低质项" value={stats.hidden} tone="neutral" />
          </div>
          <KnowledgeNetworkOutcomePanel focusedNode={focusedNode} research={research} stats={stats} visibleNodeCount={visibleLitNodes.length} />
        </div>
      </details>

      <section className={`grid gap-4 ${controlsOpen ? "xl:grid-cols-[316px_minmax(0,1fr)]" : "grid-cols-1"}`}>
        <aside className={`space-y-4 xl:sticky xl:top-[72px] xl:self-start ${controlsOpen ? "block" : "hidden"}`}>
          <Panel id="knowledge-view-tabs" className="scroll-mt-6 p-4">
            <h2 className="text-base font-semibold text-[#18212f]">现在看什么</h2>
            <p className="mt-2 text-sm leading-6 text-[#667085]">
              {visibleLitNodes.length ? "先选一个核心节点，看它的支撑文献、证据句和关系；单篇线索与候选节点可以稍后再处理。" : "第一次使用只做一件事：确认 3 个真正有用的节点。其它入口先不用管。"}
            </p>
            <div className="mt-4 grid gap-2">
              {viewTabs.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setView(item.value)}
                  className={`rounded-md border px-3 py-3 text-left transition ${
                    view === item.value ? "border-[#99d6cd] bg-[#dff2ed] text-[#0f766e]" : "border-[#d9ded7] bg-white text-[#344054] hover:bg-[#f8faf7]"
                  }`}
                >
                  <span className="block text-sm font-semibold">{item.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-[#667085]">{item.description}</span>
                </button>
              ))}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="搜索和筛选" />
            <div className="space-y-3 p-4">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#667085]" aria-hidden />
                <Input value={query} onChange={(event) => { setLoading(true); setQuery(event.target.value); }} placeholder="搜索节点、理解或说明" className="pl-9" />
              </label>
              <Select value={type} onChange={(event) => { setLoading(true); setType(event.target.value); }}>
                <option value="">全部类型</option>
                {nodeTypes.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          </Panel>

          <details className="rounded-md border border-[#d9ded7] bg-white" onToggle={(event) => setManualPanelOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#1f2933]">手动创建节点</summary>
            {manualPanelOpen ? <form onSubmit={createNode} className="space-y-3 border-t border-[#e4e7e2] p-4">
              <Field label="节点标题">
                <Input name="title" required placeholder="例如：农业社会化服务" />
              </Field>
              <Field label="节点类型">
                <Select name="type" defaultValue="topic">
                  {nodeTypes.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="我的理解">
                <Textarea name="userNote" rows={3} />
              </Field>
              <Field label="适用写作位置">
                <Input name="writingUse" placeholder="引言 / 理论机制 / 文献综述" />
              </Field>
              <Button disabled={busy} className="w-full">
                <Plus className="h-4 w-4" aria-hidden />
                创建并点亮
              </Button>
            </form> : null}
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white" onToggle={(event) => setAiPanelOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#1f2933]">让 AI 建议节点（高级）</summary>
            {aiPanelOpen ? <div className="space-y-3 p-4">
              <Textarea value={suggestText} onChange={(event) => setSuggestText(event.target.value)} rows={4} placeholder="粘贴摘要、结论或你的研究问题" />
              <Button disabled={busy || !suggestText.trim()} variant="secondary" onClick={suggestNodes} className="w-full">
                <Sparkles className="h-4 w-4" aria-hidden />
                生成建议
              </Button>
              {suggestedNodes.map((node) => (
                <SuggestionCard key={`${node.nodeType}-${node.title}`} node={node} onConfirm={() => confirmSuggestion(node)} />
              ))}
            </div> : null}
          </details>

          <details className="rounded-md border border-[#d9ded7] bg-white" onToggle={(event) => setEvidencePanelOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#1f2933]">补充证据</summary>
            {evidencePanelOpen ? <form onSubmit={linkEvidence} className="space-y-3 border-t border-[#e4e7e2] p-4">
              <Field label="知识网络节点">
                <Select name="nodeId" required>
                  <option value="">选择节点</option>
                  {cleanNodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="关联文献">
                <Select name="paperId">
                  <option value="">不关联文献</option>
                  {papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="关联摘录">
                <Select name="excerptId">
                  <option value="">不关联摘录</option>
                  {excerpts.map((excerpt) => (
                    <option key={excerpt.id} value={excerpt.id}>
                      {excerpt.paper.title} · {excerpt.content.slice(0, 36)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="写作用途">
                <Select name="writingUse" defaultValue="文献综述">
                  <option>引言</option>
                  <option>文献综述</option>
                  <option>理论机制</option>
                  <option>方法说明</option>
                  <option>讨论部分</option>
                </Select>
              </Field>
              <Button variant="secondary" className="w-full">
                <Link2 className="h-4 w-4" aria-hidden />
                建立关联
              </Button>
            </form> : null}
          </details>
        </aside>

        <main className="space-y-5">
          {visibleLitNodes.length ? (
            <div id="knowledge-network-main" className="scroll-mt-6">
              <KnowledgeNetwork
                nodes={visibleLitNodes}
                focusedNode={focusedNode}
                onFocus={setFocusedNodeId}
                onReload={load}
              />
            </div>
          ) : null}

          <details id="pending-nodes" open={!visibleLitNodes.length} className="scroll-mt-6">
            <summary className="lw-disclosure flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#344054]">
              <span>{visibleLitNodes.length ? "候选节点收件箱" : "第一步：确认 3 个有用节点"}</span>
              <span className="text-xs font-normal text-[#667085]">{suggestedToConfirm.length} 个待确认</span>
            </summary>
          <Panel className="mt-2 p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#18212f]">{visibleLitNodes.length ? "候选节点收件箱" : "第一步：确认 3 个有用节点"}</h2>
                <p className="mt-1 text-sm text-[#667085]">
                  {visibleLitNodes.length
                    ? "这里放 AI 或文献库生成的候选节点。确认前不会进入正式网络；质量低、无来源或太泛的节点可以直接删除。"
                    : "节点只有确认后才会进入正式知识网络。无来源、太泛、像学校名或乱码的节点直接删除。"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hiddenNodes.length ? (
                  <Badge tone="neutral">
                    <EyeOff className="mr-1 h-3 w-3" aria-hidden />
                    已隐藏 {hiddenNodes.length} 个低质量节点
                  </Badge>
                ) : null}
                <Button variant="secondary" disabled={busy} onClick={rebuildKnowledgeTree}>
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  从文献库生成
                </Button>
              </div>
            </div>

            {suggestedToConfirm.length ? (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#667085]">
                  <Badge tone="amber">本轮只看 {visibleSuggested.length} 个</Badge>
                  {hiddenSuggestedCount ? <span>其余 {hiddenSuggestedCount} 个已收起，避免一次看到太多。</span> : null}
                  {hiddenSuggestedCount || showAllSuggested ? (
                    <button type="button" className="text-sm font-semibold text-[#0f766e] hover:underline" onClick={() => setShowAllSuggested((value) => !value)}>
                      {showAllSuggested ? "收起候选" : "展开全部候选"}
                    </button>
                  ) : null}
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {visibleSuggested.map((node) => (
                    <SuggestionNodeCard key={node.id} node={node} onConfirm={() => confirmExistingNode(node)} onDelete={() => deleteNode(node)} />
                  ))}
                </div>
              </>
            ) : (
              <div className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-4 text-sm leading-6 text-[#667085]">暂无待确认节点。上传文献或粘贴摘要后，系统会在这里给出候选。</div>
            )}
          </Panel>
          </details>

          {!visibleLitNodes.length ? (
            <div id="knowledge-network-main" className="scroll-mt-6">
              <Panel className="p-4 text-sm leading-6 text-[#667085]">
                这里会展示正式知识网络。请先在上方确认 1-3 个候选节点，或从文献库重新生成候选。
              </Panel>
            </div>
          ) : null}

          {research ? (
            <details className="lw-disclosure">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#344054]">
                <span>研究准备度与候选方向</span>
                <span className="text-xs font-normal text-[#667085]">{research.score} 分 · {research.opportunities.length} 个待核切口</span>
              </summary>
              <div className="border-t border-[#e4e7e2]">
                <KnowledgeResearchMap report={research} onFocusByTitle={(title) => { setLoading(true); setQuery(title); }} />
              </div>
            </details>
          ) : null}

          {visibleLitNodes.length ? (
            <details className="lw-disclosure">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#344054]">
                <span>结构整理提示</span>
                <span className="text-xs font-normal text-[#667085]">
                  {duplicateNodeGroups.length ? `${duplicateNodeGroups.length} 组可能重复，按需处理` : "暂未发现明显重复节点"}
                </span>
              </summary>
              <div className="border-t border-[#e4e7e2] p-3">
                <SimilarKnowledgeNodesPanel groups={duplicateNodeGroups} onFocus={setFocusedNodeId} />
              </div>
            </details>
          ) : null}

          <details id="confirmed-nodes" className="scroll-mt-6">
            <summary className="lw-disclosure flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#344054]">
              <span>浏览全部已点亮节点</span>
              <span className="text-xs font-normal text-[#667085]">{coreLitNodes.length} 个核心 · {detailLitNodes.length} 个待补</span>
            </summary>
          <Panel className="mt-2 p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#18212f]">已点亮节点</h2>
                <p className="mt-1 text-sm text-[#667085]">这些是已经确认的知识点，适合进入综述、理论框架和方法比较。</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="green">{coreLitNodes.length} 个核心节点</Badge>
                {detailLitNodes.length ? <Badge tone="neutral">{detailLitNodes.length} 个单篇/待补节点</Badge> : null}
              </div>
            </div>
            {visibleLitNodes.length ? (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[#667085]">
                  <Badge tone="neutral">默认展示 {visibleConfirmedCards.length} 个</Badge>
                  {hiddenConfirmedCount ? <span>其余 {hiddenConfirmedCount} 个单篇或待补证据节点已收起，不占据核心网络。</span> : null}
                  {hiddenConfirmedCount || showAllConfirmed ? (
                    <button type="button" className="font-semibold text-[#0f766e] hover:underline" onClick={() => setShowAllConfirmed((value) => !value)}>
                      {showAllConfirmed ? "只看核心节点" : "查看全部节点"}
                    </button>
                  ) : null}
                </div>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  {visibleConfirmedCards.map((node) => (
                    <NodeCard key={node.id} node={node} onFocus={() => setFocusedNodeId(node.id)} onDelete={() => deleteNode(node)} />
                  ))}
                </div>
              </>
            ) : (
              <div className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-4 text-sm leading-6 text-[#667085]">还没有正式点亮的节点。先从上方候选里确认 1 个即可开始。</div>
            )}
          </Panel>
          </details>

          {cleanNodes.length === 0 ? <KnowledgeStartChecklist /> : null}
        </main>
      </section>
    </div>
  );
}

function scrollToKnowledgeSection(id: string) {
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 80);
}

type WorkflowGuideStats = {
  suggested: number;
  confirmed: number;
  frequent: number;
  completed: number;
  hidden: number;
};

type WorkflowTask = {
  title: string;
  value: string;
  description: string;
  actionLabel: string;
  href: string;
  done: boolean;
  statusLabel?: string;
  tone: "green" | "amber" | "neutral";
  icon: ReactNode;
};

function KnowledgeWorkflowGuide({
  stats,
  focusedNode,
  research,
  visibleNodeCount,
}: {
  stats: WorkflowGuideStats;
  focusedNode?: KnowledgeNode;
  research: ResearchWorkspaceReport | null;
  visibleNodeCount: number;
}) {
  const focusedTitle = focusedNode?.title ?? "尚未选择节点";
  const query = focusedNode ? encodeURIComponent(focusedNode.title) : "";
  const firstPaperId = focusedNode?.papers?.[0]?.paper?.id;
  const readerHref = firstPaperId ? `/reader?paperId=${firstPaperId}&q=${query}` : query ? `/library?q=${query}` : "/library";
  const reviewHref = query ? `/review?q=${query}` : "/review";
  const recommendation = buildKnowledgeWorkflowRecommendation(stats, focusedNode, research, visibleNodeCount);
  const tasks: WorkflowTask[] = [
    {
      title: visibleNodeCount ? "候选收件箱" : "确认知识节点",
      value: stats.suggested ? (visibleNodeCount ? `${stats.suggested} 个稍后处理` : `${stats.suggested} 个待确认`) : `${stats.confirmed} 个已点亮`,
      description: stats.suggested
        ? visibleNodeCount
          ? "核心网络已经可用，候选节点放在后面慢慢清理，不影响当前阅读和综述。"
          : "先把 AI 候选筛成正式节点，低质、乱码和无来源内容不要进入网络。"
        : "候选已处理，可以围绕核心节点继续补文献和证据。",
      actionLabel: stats.suggested ? (visibleNodeCount ? "稍后整理候选" : "去确认候选") : "看核心节点",
      href: stats.suggested ? "#pending-nodes" : "#confirmed-nodes",
      done: visibleNodeCount > 0 || (stats.suggested === 0 && stats.confirmed > 0),
      statusLabel: stats.suggested && visibleNodeCount ? "已分流" : undefined,
      tone: stats.suggested && !visibleNodeCount ? "amber" : "green",
      icon: <ListChecks className="h-5 w-5" aria-hidden />,
    },
    {
      title: "查看支撑文献",
      value: focusedNode ? `${focusedNode.paperCount} 篇文献` : "先选节点",
      description: focusedNode ? `当前节点是“${focusedTitle}”，先确认哪些文献真正支撑它。` : "先点一个节点，系统会展示它背后的文献、证据和相邻关系。",
      actionLabel: focusedNode ? "查支撑文献" : "选择节点",
      href: focusedNode ? `/library?q=${query}` : "#knowledge-network-main",
      done: Boolean(focusedNode && focusedNode.paperCount > 0),
      tone: focusedNode?.paperCount ? "green" : "amber",
      icon: <BookOpen className="h-5 w-5" aria-hidden />,
    },
    {
      title: "补原文证据",
      value: focusedNode ? `${focusedNode.evidenceCount} 条摘录` : "未开始",
      description: "知识网络的可信度来自原文摘录。没有证据的节点只能作为线索，不能进入正式综述素材。",
      actionLabel: focusedNode?.evidenceCount ? "复核证据" : "去阅读页摘录",
      href: readerHref,
      done: Boolean(focusedNode && focusedNode.evidenceCount > 0),
      tone: focusedNode?.evidenceCount ? "green" : "amber",
      icon: <Target className="h-5 w-5" aria-hidden />,
    },
    {
      title: "生成综述素材",
      value: research ? `${research.score} 分` : "待评估",
      description: "有文献和原文证据后再进入矩阵核验；研究准备度达到 80 分才算完成，避免把候选素材当成成稿。",
      actionLabel: "去综述矩阵",
      href: reviewHref,
      done: Boolean(focusedNode && focusedNode.paperCount > 0 && focusedNode.evidenceCount > 0 && research && research.score >= 80),
      statusLabel: focusedNode?.paperCount && focusedNode.evidenceCount && (research?.score ?? 0) < 80 ? "待准备" : undefined,
      tone: focusedNode?.paperCount && focusedNode.evidenceCount ? "amber" : "neutral",
      icon: <FileText className="h-5 w-5" aria-hidden />,
    },
  ];
  const completedTaskCount = Math.max(0, tasks.filter((task) => task.done).length);
  const nextTask = tasks.find((task) => !task.done) ?? tasks[tasks.length - 1];

  return (
    <Panel className="lw-command-deck overflow-hidden">
      <div className="bg-[var(--accent-soft)] p-5 pl-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="lw-stage-dot text-[var(--accent)]" aria-hidden />
            <span className="text-[10px] font-bold uppercase text-[var(--muted)]">当前研究动作</span>
            <Badge tone={recommendation.tone}>{recommendation.label}</Badge>
            {focusedNode ? <Badge>{nodeTypeLabel(focusedNode.type)}</Badge> : null}
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[var(--foreground)]">{nextTask.title}</h2>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{recommendation.description}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <WorkflowTaskLink href={recommendation.href} className="bg-[#0f766e] text-white hover:bg-[#0b5f59]">
              {recommendation.actionLabel}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </WorkflowTaskLink>
          </div>
        </div>
      </div>

        <details className="border-t border-[var(--line)] bg-white">
          <summary className="flex cursor-pointer items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-[#18212f]">
            <span>查看完整四步路径</span>
            <Badge tone={completedTaskCount >= 4 ? "green" : "amber"}>{completedTaskCount} / 4</Badge>
          </summary>
          <div className="grid gap-x-4 border-t border-[var(--line)] px-5 pb-3 sm:grid-cols-2">
            {tasks.map((task, index) => (
              <div key={task.title} className="border-t border-[var(--line)] py-3 first:border-t-0 sm:[&:nth-child(2)]:border-t-0">
                <div className="flex items-start gap-3">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${task.done ? "border-[#b7e4d6] bg-[#e8f6f2] text-[var(--accent)]" : "border-[var(--line)] bg-[var(--panel-subtle)] text-[var(--muted)]"}`}>{task.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#667085]">{index + 1}</span>
                      <h3 className="text-sm font-semibold text-[#18212f]">{task.title}</h3>
                      <Badge tone={task.done ? "green" : task.tone}>{task.statusLabel ?? (task.done ? "完成" : "下一步")}</Badge>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[#667085]">{task.value}</p>
                    <WorkflowTaskLink href={task.href} className="mt-2 border border-[var(--line)] bg-white text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]">
                      {task.actionLabel}
                    </WorkflowTaskLink>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </details>
    </Panel>
  );
}

function WorkflowTaskLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const baseClass = `inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition ${className ?? ""}`;
  if (href.startsWith("#")) {
    return (
      <a href={href} className={baseClass}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={baseClass}>
      {children}
    </Link>
  );
}

function KnowledgeNetworkOutcomePanel({
  focusedNode,
  research,
  stats,
  visibleNodeCount,
}: {
  focusedNode?: KnowledgeNode;
  research: ResearchWorkspaceReport | null;
  stats: WorkflowGuideStats;
  visibleNodeCount: number;
}) {
  const focus = buildKnowledgeNetworkOutcomeFocus(focusedNode, research, stats, visibleNodeCount);
  const relatedPapers = focusedNode?.papers?.map((item) => item.paper).filter(Boolean) ?? [];
  const relatedExcerpts = focusedNode?.excerpts?.map((item) => item.excerpt).filter(Boolean) ?? [];
  const relatedNodes = uniqueEdgeNodes([
    ...(focusedNode?.outgoingEdges?.map((edge) => ({ ...edge.targetNode, relationType: edge.relationType, description: edge.description })) ?? []),
    ...(focusedNode?.incomingEdges?.map((edge) => ({ ...edge.sourceNode, relationType: edge.relationType, description: edge.description })) ?? []),
  ]).slice(0, 8);

  return (
    <Panel className="border-[#cfe5df] bg-[#fbfffd] p-4">
      <div className="grid gap-4 xl:grid-cols-[0.78fr_1.22fr]">
        <div className="rounded-md border border-[#bfe8d8] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={focus.tone}>{focus.badge}</Badge>
            {focusedNode ? <Badge>{nodeTypeLabel(focusedNode.type)}</Badge> : null}
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">这个知识网络现在能帮你做什么？</h2>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{focus.summary}</p>
          <div className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
            <div className="text-sm font-semibold text-[#18212f]">{focus.title}</div>
            <ul className="mt-2 space-y-1 text-sm leading-6 text-[#667085]">
              {focus.steps.map((item) => (
                <li key={item}>- {item}</li>
              ))}
            </ul>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <WorkflowTaskLink href={focus.primaryHref} className="bg-[#0f766e] text-white hover:bg-[#0b5f59]">
              {focus.primaryLabel}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </WorkflowTaskLink>
            <WorkflowTaskLink href="#knowledge-network-main" className="border border-[#d9ded7] bg-white text-[#344054] hover:bg-[#f8faf7]">
              看节点关系
            </WorkflowTaskLink>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          <NetworkOutcomeCard
            title="支撑文献"
            badge={`${Math.max(relatedPapers.length, focusedNode?.paperCount || 0)} 篇`}
            empty="还没有支撑文献，先去文献库搜索并关联。"
          >
            {relatedPapers.slice(0, 3).map((paper) => (
              <div key={paper.id} className="rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-sm">
                <Link href={`/reader?paperId=${paper.id}&q=${encodeURIComponent(focusedNode?.title ?? "")}`} className="block hover:text-[#0f766e]">
                  <span className="line-clamp-2 font-semibold text-[#18212f]">{paper.title}</span>
                  <span className="mt-1 block text-xs text-[#667085]">{paper.authorNames?.join("; ") || "作者待识别"}{paper.year ? ` · ${paper.year}` : ""}</span>
                </Link>
                <Link href={`/papers/${paper.id}#citation-discovery`} className="mt-2 inline-flex text-xs font-semibold text-[#0f766e] hover:underline">
                  沿这篇文献扩展引文
                </Link>
              </div>
            ))}
          </NetworkOutcomeCard>

          <NetworkOutcomeCard
            title="原文证据"
            badge={`${Math.max(relatedExcerpts.length, focusedNode?.evidenceCount || 0)} 条`}
            empty="还没有原文证据，先去阅读页保存关键句。"
          >
            {relatedExcerpts.slice(0, 3).map((excerpt) => (
              <Link key={excerpt.id} href={readerNodeHref(excerpt.paper?.id, excerpt.content, excerpt.pageNumber)} className="block rounded-md border-l-4 border-[#0f766e] bg-[#f8faf7] px-3 py-2 text-sm leading-6 text-[#344054] hover:bg-[#eef8f5]">
                <span className="line-clamp-3">{excerpt.content}</span>
                <span className="mt-1 block text-xs text-[#667085]">{excerpt.paper?.title || "来源文献待识别"}</span>
              </Link>
            ))}
          </NetworkOutcomeCard>

          <NetworkOutcomeCard
            title="相邻理论/方法"
            badge={`${focusedNode?.relationCount ?? relatedNodes.length} 个`}
            empty="还没有关系边。补关系后，网络才会从标签升级成研究结构。"
          >
            {relatedNodes.map((node, index) => (
              <a key={`${node.id}-${node.relationType || "related"}-${index}`} href={`#node-${node.id}`} className="block rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-sm hover:bg-[#f8faf7]">
                <span className="line-clamp-1 font-semibold text-[#18212f]">{node.title}</span>
                <span className="mt-1 block text-xs text-[#667085]">{nodeTypeLabel(node.type)}{node.relationType ? ` · ${node.relationType}` : ""}</span>
              </a>
            ))}
          </NetworkOutcomeCard>
        </div>
      </div>
    </Panel>
  );
}

function NetworkOutcomeCard({ title, badge, empty, children }: { title: string; badge: string; empty: string; children: ReactNode }) {
  const hasChildren = Boolean(children) && !(Array.isArray(children) && children.length === 0);
  return (
    <div className="rounded-md border border-[#d9ded7] bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-[#18212f]">{title}</h3>
        <Badge tone="green">{badge}</Badge>
      </div>
      <div className="mt-3 space-y-2">
        {hasChildren ? children : <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] px-3 py-2 text-sm leading-6 text-[#92400e]">{empty}</div>}
      </div>
    </div>
  );
}

function buildKnowledgeNetworkOutcomeFocus(
  focusedNode: KnowledgeNode | undefined,
  research: ResearchWorkspaceReport | null,
  stats: WorkflowGuideStats,
  visibleNodeCount: number,
): { tone: "green" | "amber" | "neutral"; badge: string; title: string; summary: string; steps: string[]; primaryLabel: string; primaryHref: string } {
  if (stats.suggested > 0) {
    return {
      tone: "amber",
      badge: `${stats.suggested} 个待确认`,
      title: "先把候选节点筛干净",
      summary: "当前最影响使用体验的是候选节点质量。先删除乱码、页眉、学校名、作者名，只点亮真正的主题、理论、方法、变量和结论。",
      steps: ["确认 3 个最有用的节点即可，不需要一次处理完。", "低质量节点不进入正式网络，避免后续综述和证据链被污染。", "确认后再看这些节点由哪些文献和原文证据支撑。"],
      primaryLabel: "处理待确认节点",
      primaryHref: "#pending-nodes",
    };
  }

  if (!visibleNodeCount) {
    return {
      tone: "amber",
      badge: "还没成网",
      title: "先生成一批可用知识节点",
      summary: "知识网络现在还不能支持研究判断。建议先从文献库生成候选，或手动创建一个核心研究主题。",
      steps: ["先选一个研究主题，例如“农业社会化服务与农民增收”。", "再让系统围绕主题生成理论、方法和变量节点。", "每个节点必须逐步补支撑文献和原文证据。"],
      primaryLabel: "从文献库生成",
      primaryHref: "#pending-nodes",
    };
  }

  if (!focusedNode) {
    return {
      tone: "neutral",
      badge: `${visibleNodeCount} 个节点`,
      title: "先选择一个节点作为研究入口",
      summary: "知识网络不是单纯展示图谱。选中一个节点后，系统会告诉你它能写在哪里、被哪些文献支持、缺什么证据。",
      steps: ["建议从高频主题或核心理论开始。", "节点详情会显示支撑文献、原文证据和相邻理论/方法。", "证据不足的节点只作为线索，不写入正式综述。"],
      primaryLabel: "选择节点",
      primaryHref: "#knowledge-network-main",
    };
  }

  const paperCount = focusedNode.paperCount || focusedNode.papers?.length || 0;
  const evidenceCount = focusedNode.evidenceCount || focusedNode.excerpts?.length || 0;
  const relationCount = focusedNode.relationCount ?? (focusedNode.outgoingEdges?.length ?? 0) + (focusedNode.incomingEdges?.length ?? 0);
  const query = encodeURIComponent(focusedNode.title);

  if (!paperCount) {
    return {
      tone: "amber",
      badge: "缺文献",
      title: `“${focusedNode.title}”还只是一个研究线索`,
      summary: "它尚未被任何文献支撑，不能作为正式知识节点参与综述或研究空白判断。",
      steps: ["先在文献库中搜索这个节点。", "找到相关文献后关联到节点。", "至少一篇文献支持后，节点才算真正出现。"],
      primaryLabel: "去找支撑文献",
      primaryHref: `/library?q=${query}`,
    };
  }

  if (!evidenceCount) {
    const firstPaperId = focusedNode.papers?.[0]?.paper?.id;
    return {
      tone: "amber",
      badge: "缺证据句",
      title: `“${focusedNode.title}”已有文献，但还缺原文证据`,
      summary: "节点被文献提到，不等于可以写进综述。需要保存能证明它的原文句，才能形成可追溯知识网络。",
      steps: ["打开支撑文献，选中最能说明该节点的原文句。", "保存为摘录或证据链。", "补中文解释和写作位置后再进入综述矩阵。"],
      primaryLabel: "去阅读并保存证据",
      primaryHref: firstPaperId ? `/reader?paperId=${firstPaperId}&q=${query}` : `/library?q=${query}`,
    };
  }

  if (!relationCount) {
    return {
      tone: "amber",
      badge: "缺关系",
      title: `“${focusedNode.title}”已经可用，但还没有形成网络`,
      summary: "它有文献和证据，但还没有说明它和理论、方法、变量、结论之间的关系，因此还难以启发研究空白。",
      steps: ["补一条关系：它属于哪个理论、影响哪个变量，或适合哪种方法。", "关系越清楚，越能形成可解释的研究网络。", "补完关系后再进入综述矩阵比较多篇文献。"],
      primaryLabel: "去节点工作台补关系",
      primaryHref: "#knowledge-network-main",
    };
  }

  return {
    tone: "green",
    badge: research ? `${research.score} 分` : "可进入写作",
    title: `“${focusedNode.title}”已经能作为综述入口`,
    summary: "这个节点已有支撑文献、原文证据和相邻关系，可以用来组织综述段落、比较方法或寻找研究空白。",
    steps: ["先在证据链中核对关键原文句。", "再进入文献矩阵比较相关文献。", "最后把它写成“已有研究-不足-你的切入点”的综述材料。"],
    primaryLabel: "去综述矩阵",
    primaryHref: `/review?q=${query}`,
  };
}

function buildKnowledgeWorkflowRecommendation(
  stats: WorkflowGuideStats,
  focusedNode: KnowledgeNode | undefined,
  research: ResearchWorkspaceReport | null,
  visibleNodeCount: number,
): { label: string; description: string; actionLabel: string; href: string; tone: "green" | "amber" | "neutral" } {
  if (!visibleNodeCount && stats.suggested > 0) {
    return {
      label: "先确认候选",
      description: `现在有 ${stats.suggested} 个 AI 候选节点。先筛掉乱码、学校名、孤立长句，只保留真正的主题、理论、方法、变量和观点。`,
      actionLabel: "处理待确认节点",
      href: "#pending-nodes",
      tone: "amber",
    };
  }
  if (!visibleNodeCount) {
    return {
      label: "先生成网络",
      description: "还没有可用的正式节点。建议从文献库生成候选，或手动创建 1 个研究主题节点，再补支撑文献。",
      actionLabel: "从文献库生成",
      href: "#pending-nodes",
      tone: "amber",
    };
  }
  if (!focusedNode) {
    return {
      label: "先选一个节点",
      description: "知识网络不是标签墙。先选择一个节点，系统会告诉你它由哪些文献和证据支撑，以及下一步该补什么。",
      actionLabel: "查看知识网络",
      href: "#knowledge-network-main",
      tone: "neutral",
    };
  }
  if (!focusedNode.paperCount) {
    return {
      label: "缺支撑文献",
      description: `“${focusedNode.title}”还没有支撑文献。先在文献库中检索相关论文，确认它不是孤立想法。`,
      actionLabel: "找相关文献",
      href: `/library?q=${encodeURIComponent(focusedNode.title)}`,
      tone: "amber",
    };
  }
  if (!focusedNode.evidenceCount) {
    const firstPaperId = focusedNode.papers?.[0]?.paper?.id;
    return {
      label: "缺原文证据",
      description: `“${focusedNode.title}”已有 ${focusedNode.paperCount} 篇文献支撑，但还缺摘录。下一步去阅读页保存能证明它的原文句子。`,
      actionLabel: "去阅读并摘录",
      href: firstPaperId ? `/reader?paperId=${firstPaperId}&q=${encodeURIComponent(focusedNode.title)}` : `/library?q=${encodeURIComponent(focusedNode.title)}`,
      tone: "amber",
    };
  }
  if (stats.suggested > 0) {
    return {
      label: "先用正式网络",
      description: `当前从 ${stats.confirmed} 个正式节点中筛出 ${visibleNodeCount} 个核心节点（按文献、原文证据和关系强度）。待确认候选和单篇线索不会占据核心图谱；现在先围绕“${focusedNode.title}”核对证据、关系和写作位置。`,
      actionLabel: "看当前节点",
      href: "#knowledge-network-main",
      tone: "green",
    };
  }
  if (research && research.score >= 90) {
    return {
      label: "可进入综述",
      description: `“${focusedNode.title}”已有文献和原文证据，可以进入文献矩阵，把它变成可复核的综述素材。`,
      actionLabel: "生成综述素材",
      href: `/review?q=${encodeURIComponent(focusedNode.title)}`,
      tone: "green",
    };
  }
  return {
    label: "继续补关系",
    description: `“${focusedNode.title}”已有基础证据。下一步补充它和理论、方法、变量、研究空白之间的关系，让网络能解释研究问题。`,
    actionLabel: "看相邻关系",
    href: "#knowledge-network-main",
    tone: "green",
  };
}

function KnowledgeResearchMap({ report, onFocusByTitle }: { report: ResearchWorkspaceReport; onFocusByTitle: (title: string) => void }) {
  return (
    <div className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={report.tone}>{report.score} 分</Badge>
            <Badge>{report.label}</Badge>
            <Badge tone={report.opportunities.length ? "amber" : "neutral"}>{report.opportunities.length} 个待核研究切口</Badge>
          </div>
          <h2 className="mt-3 text-lg font-semibold text-[#18212f]">知识网络现在能支持什么研究？</h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">{report.summary}</p>
          <p className="mt-1 text-sm leading-6 text-[#0f766e]">下一步：{report.nextAction}</p>
        </div>
        <Link href="/review" className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          去矩阵里比较
        </Link>
      </div>

      <ProgressMeter
        value={report.score}
        label="研究准备度"
        tone={report.tone}
        detail={report.nextAction}
        className="mt-4 max-w-4xl"
      />

      {(report.mentorChecklist?.length || report.writingRoutes?.length) ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-[0.92fr_1.08fr]">
          <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#18212f]">导师式检查</div>
                <p className="mt-1 text-xs leading-5 text-[#667085]">先看网络能不能支撑真正的研究判断，避免只堆标签。</p>
              </div>
              <Badge tone={report.score >= 85 ? "green" : report.score >= 65 ? "amber" : "red"}>{report.label}</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {(report.mentorChecklist ?? []).slice(0, 4).map((item) => (
                <div key={item.title} className="rounded-md border border-[#e4e7e2] bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#18212f]">{item.title}</div>
                    <Badge tone={item.tone}>{item.score}</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-[#667085]">{item.advice}</p>
                  <p className="mt-1 text-xs leading-5 text-[#0f766e]">下一步：{item.nextAction}</p>
                </div>
              ))}
              {!(report.mentorChecklist ?? []).length ? (
                <div className="rounded-md border border-[#e4e7e2] bg-white p-3 text-sm leading-6 text-[#667085]">还没有检查结果。先确认节点、补支撑文献和原文证据。</div>
              ) : null}
            </div>
          </div>

          <div className="rounded-md border border-[#d9ded7] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#18212f]">从网络推出的写作路径</div>
                <p className="mt-1 text-xs leading-5 text-[#667085]">每条路径都要回到文献、原文证据和方法设计，不会直接替你编结论。</p>
              </div>
              <Badge tone={(report.writingRoutes ?? []).length ? "green" : "amber"}>{(report.writingRoutes ?? []).length} 条路径</Badge>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {(report.writingRoutes ?? []).slice(0, 4).map((route) => (
                <div key={`${route.type}-${route.title}`} className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={route.tone}>{route.score} 分</Badge>
                    <Badge>{routeTypeLabel(route.type)}</Badge>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-[#18212f]">{route.title}</h3>
                  <p className="mt-2 text-xs leading-5 text-[#667085]">{route.why}</p>
                  <div className="mt-2 rounded-md border border-[#d7eee7] bg-[#f3fbf8] px-3 py-2 text-xs leading-5 text-[#315c59]">
                    <div className="font-semibold">可转成的问题</div>
                    <p className="mt-1">{route.question}</p>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[#92400e]">证据任务：{route.evidenceTask}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/review?q=${encodeURIComponent(route.title)}`} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0b5f59]">
                      去综述矩阵
                    </Link>
                    <Link href={`/library?q=${encodeURIComponent(route.title)}`} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-xs font-semibold text-[#344054] hover:bg-[#eef6f3]">
                      补文献
                    </Link>
                  </div>
                </div>
              ))}
              {!(report.writingRoutes ?? []).length ? (
                <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6 text-[#667085] md:col-span-2">暂时还推不出稳定写作路径。先补足主题、理论、方法和原文证据。</div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4">
          <div className="text-sm font-semibold text-[#18212f]">核心知识簇</div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {report.clusters.slice(0, 6).map((cluster) => (
              <button key={cluster.id} type="button" onClick={() => onFocusByTitle(cluster.label)} className="rounded-md border border-[#e4e7e2] bg-white p-3 text-left hover:bg-[#eef6f3]">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-[#18212f]">{cluster.label}</div>
                  <Badge tone={cluster.strength >= 80 ? "green" : cluster.strength >= 55 ? "amber" : "red"}>{cluster.strength}</Badge>
                </div>
                <div className="mt-1 text-xs leading-5 text-[#667085]">
                  {cluster.paperCount} 篇候选文献 · {cluster.evidenceCount} 条节点证据 · {cluster.confirmedPaperCount ?? 0} 篇精读确认 · {clusterTypeLabel(cluster.type)}
                </div>
                <p className="mt-2 text-xs leading-5 text-[#667085]">{cluster.nextAction}</p>
              </button>
            ))}
            {!report.clusters.length ? <div className="text-sm leading-6 text-[#667085] md:col-span-2">还没有核心知识簇。先确认主题、理论和方法节点。</div> : null}
          </div>
        </div>

        <div className="rounded-md border border-[#d9ded7] bg-white p-4">
          <div className="text-sm font-semibold text-[#18212f]">从网络生长出来的研究切口</div>
          <div className="mt-3 space-y-3">
            {report.opportunities.slice(0, 2).map((item) => (
              <div key={item.id} className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={item.tone}>{item.score} 分</Badge>
                  <Badge>{item.topic}</Badge>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-[#18212f]">{item.title}</h3>
                <p className="mt-2 text-xs leading-5 text-[#667085]">{item.gap}</p>
                <p className="mt-2 text-sm leading-6 text-[#344054]">{item.suggestedQuestion}</p>
                <p className="mt-2 text-xs leading-5 text-[#92400e]">{item.evidenceNeed}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/review?q=${encodeURIComponent(item.topic || item.title)}`} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0b5f59]">
                    进入综述比较
                  </Link>
                  <Link href={`/library?q=${encodeURIComponent(item.topic || item.title)}`} className="inline-flex min-h-8 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-xs font-semibold text-[#344054] hover:bg-[#eef6f3]">
                    补支撑文献
                  </Link>
                </div>
              </div>
            ))}
            {!report.opportunities.length ? <div className="text-sm leading-6 text-[#667085]">网络还不足以推断研究切口，请先补证据和关系边。</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function getInitialSearchParam(name: string) {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name) ?? "";
}

function uniqueKnowledgeNodes(items: KnowledgeNode[]) {
  const byId = new Map<string, KnowledgeNode>();
  for (const item of items) {
    if (!item?.id) continue;
    const previous = byId.get(item.id);
    if (!previous || knowledgeNodeCompleteness(item) > knowledgeNodeCompleteness(previous)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}

function knowledgeNodeCompleteness(node: KnowledgeNode) {
  return (
    Number(Boolean(node.confirmedByUser)) * 1000 +
    Number(Boolean(node.papers?.length)) * 200 +
    Number(Boolean(node.excerpts?.length)) * 200 +
    (node.paperCount || 0) * 10 +
    (node.evidenceCount || 0)
  );
}

function uniquePapersById(items: Paper[]) {
  const byId = new Map<string, Paper>();
  for (const item of items) {
    if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

function uniqueExcerptsById(items: Array<Excerpt & { paper: Paper }>) {
  const byId = new Map<string, Excerpt & { paper: Paper }>();
  for (const item of items) {
    if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

function uniqueEdgeNodes(items: KnowledgeEdgeNode[]) {
  const byKey = new Map<string, KnowledgeEdgeNode>();
  for (const item of items) {
    if (!item?.id) continue;
    const key = `${item.id}:${item.relationType || "related"}`;
    const previous = byKey.get(key);
    if (!previous || (item.description && !previous.description)) byKey.set(key, item);
  }
  return Array.from(byKey.values());
}

function knowledgeNeighborNodes(node?: KnowledgeNode) {
  if (!node) return [];
  return uniqueEdgeNodes(
    [
      ...(node.outgoingEdges ?? []).map((edge) => ({ ...edge.targetNode, relationType: edge.relationType, description: edge.description })),
      ...(node.incomingEdges ?? []).map((edge) => ({ ...edge.sourceNode, relationType: edge.relationType, description: edge.description })),
    ].filter(Boolean),
  ).filter((neighbor) => neighbor.id !== node.id);
}

function knowledgePriority(node: KnowledgeNode) {
  return knowledgeNodeSemanticPriority(node);
}

function SimilarKnowledgeNodesPanel({ groups, onFocus }: { groups: SimilarKnowledgeGroup[]; onFocus: (id: string) => void }) {
  const [openGroupId, setOpenGroupId] = useState("");
  const [organizedGroups, setOrganizedGroups] = useState<Record<string, boolean>>({});

  if (!groups.length) {
    return (
      <Panel className="p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#18212f]">结构整理提示</h2>
            <p className="mt-1 text-sm leading-6 text-[#667085]">暂未发现明显重复节点。继续上传文献后，系统会把相近的主题、理论或方法提示出来，方便合并成上位节点。</p>
          </div>
          <Badge tone="green">结构清爽</Badge>
        </div>
      </Panel>
    );
  }

  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#18212f]">结构整理提示</h2>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            这里解决的是“同一个意思被拆成很多标签”的问题。系统只给整理路线：保留一个主节点、把相近节点当作从属线索、继续补原文证据；不会自动删除或合并，避免误伤你的知识库。
          </p>
        </div>
        <Badge tone="amber">{groups.length} 组待整理</Badge>
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {groups.map((group) => {
          const isOpen = openGroupId === group.id;
          const isOrganized = organizedGroups[group.id];
          const plan = buildKnowledgeOrganizePlan(group);
          return (
            <div key={group.id} className={`rounded-md border p-4 ${isOrganized ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={isOrganized ? "green" : "amber"}>{isOrganized ? "已有整理方案" : "可能重复"}</Badge>
                <Badge>{nodeTypeLabel(group.type)}</Badge>
                <Badge>{group.paperCount} 篇文献</Badge>
                <Badge>{group.evidenceCount} 条摘录</Badge>
              </div>
              <h3 className="mt-2 text-base font-semibold text-[#18212f]">{group.label}</h3>
              <p className="mt-1 text-sm leading-6 text-[#667085]">{group.reason}</p>
              <div className="mt-3 space-y-2">
                {group.nodes.slice(0, 4).map((node, index) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => onFocus(node.id)}
                    className="block w-full rounded-md border border-[#e4e7e2] bg-white px-3 py-2 text-left text-sm leading-6 text-[#344054] hover:border-[#0f766e] hover:bg-[#eef8f5]"
                  >
                    <span className="font-semibold text-[#18212f]">{node.title}</span>
                    <span className="mt-1 block text-xs text-[#667085]">
                      {index === 0 ? "建议保留为主节点 · " : "建议并入主节点 · "}
                      {node.paperCount} 篇文献 · {node.evidenceCount} 条摘录
                    </span>
                  </button>
                ))}
              </div>

              {isOpen ? (
                <div className="mt-3 rounded-md border border-[#d9ded7] bg-white p-3 text-sm leading-6 text-[#475467]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="green">整理方案</Badge>
                    <span className="font-semibold text-[#18212f]">{plan.title}</span>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    <MiniStat label="保留主节点" value={1} />
                    <MiniStat label="并入节点" value={Math.max(group.nodes.length - 1, 0)} />
                    <MiniStat label="保留证据" value={group.evidenceCount} />
                  </div>
                  <div className="mt-3 space-y-2">
                    {plan.steps.map((step) => (
                      <div key={step} className="rounded-md bg-[#f8faf7] px-3 py-2 text-xs leading-5 text-[#475467]">
                        {step}
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 rounded-md border border-[#bfe8d8] bg-[#f0fbf6] px-3 py-2 text-xs leading-5 text-[#0f766e]">
                    <span className="font-semibold">整理后得到：</span>
                    {plan.outcome}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-[#667085]">
                    这里先做人工可控的整理：确认主节点、查看从属节点、补充证据。真正删除或改名仍由你手动完成。
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      onClick={() => {
                        setOrganizedGroups((current) => ({ ...current, [group.id]: true }));
                        onFocus(group.nodes[0].id);
                        scrollToKnowledgeSection("knowledge-network-main");
                      }}
                    >
                      <Check className="h-4 w-4" aria-hidden />
                      按方案进入主节点检查
                    </Button>
                    <Link href={`/library?q=${encodeURIComponent(group.label)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                      找支撑文献
                    </Link>
                  </div>
                </div>
              ) : null}

              {isOrganized ? (
                <div className="mt-3 rounded-md border border-[#bfe8d8] bg-white px-3 py-2 text-xs leading-5 text-[#0f766e]">
                  已进入主节点检查。下一步：核对主节点下的支撑文献、摘录和相邻理论/方法是否完整；确认无误后，再手动删除或改名多余节点。
                </div>
              ) : null}

              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setOpenGroupId(isOpen ? "" : group.id)}>
                  {isOpen ? "收起方案" : "生成整理方案"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    onFocus(group.nodes[0].id);
                    scrollToKnowledgeSection("knowledge-network-main");
                  }}
                >
                  查看主节点
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function buildKnowledgeOrganizePlan(group: SimilarKnowledgeGroup) {
  const main = group.nodes[0];
  const merged = group.nodes.slice(1).map((node) => node.title).filter(Boolean);
  const evidenceNeed =
    group.evidenceCount >= 3
      ? "证据密度已经不错，重点核对摘录是否都支持同一层级的概念。"
      : "证据偏少，先打开支撑文献补 2-3 条原文摘录，再进入综述写作。";
  return {
    title: `保留“${main.title}”作为主节点`,
    steps: [
      `1. 主节点：保留“${main.title}”，因为它的文献/摘录支撑最多，更适合作为网络入口。`,
      merged.length ? `2. 并入节点：${merged.slice(0, 4).join("；")}。这些节点不要再单独扩散，避免网络重复。` : "2. 暂无需要并入的从属节点。",
      `3. 证据动作：${evidenceNeed}`,
      `4. 写作用途：该组适合进入“${main.writingUse || "文献综述/理论机制"}”，但正式引用前仍需回到原文核对页码和语境。`,
    ],
    outcome: `一个更清楚的上位入口“${main.title}”，下面保留不同文献和摘录作为证据来源；后续综述会按主节点组织，不再让相近标签反复打断阅读。`,
  };
}

function findSimilarKnowledgeNodeGroups(nodes: KnowledgeNode[]) {
  const buckets = new Map<string, KnowledgeNode[]>();
  for (const node of nodes) {
    const key = knowledgeMergeKey(node);
    if (!key) continue;
    const bucket = buckets.get(key) ?? [];
    bucket.push(node);
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .filter(([, groupNodes]) => groupNodes.length >= 2)
    .map(([key, groupNodes]) => {
      const paperIds = new Set(groupNodes.flatMap((node) => (node.papers ?? []).map((item) => item.paper.id)));
      const evidenceCount = groupNodes.reduce((sum, node) => sum + node.evidenceCount, 0);
      const sortedNodes = [...groupNodes].sort((a, b) => b.paperCount - a.paperCount || b.evidenceCount - a.evidenceCount || knowledgePriority(b) - knowledgePriority(a));
      return {
        id: key,
        label: sortedNodes[0].title,
        type: sortedNodes[0].type,
        nodes: sortedNodes,
        paperCount: paperIds.size || sortedNodes.reduce((sum, node) => sum + node.paperCount, 0),
        evidenceCount,
        reason: "标题去掉“研究、机制、理论、路径”等泛词后高度接近，建议保留一个清晰主节点，把其余节点的文献和摘录并入。",
      };
    })
    .sort((a, b) => b.paperCount - a.paperCount || b.evidenceCount - a.evidenceCount)
    .slice(0, 4);
}

function knowledgeMergeKey(node: KnowledgeNode) {
  const title = normalizeKnowledgeTitleForDisplay(node.title).toLowerCase();
  if (!title || !isDisplayableKnowledgeTitle(title, node.type)) return "";
  const normalized = title
    .replace(/研究|理论|机制|路径|问题|影响|分析|基于|视角|对策|模式|方法|体系|发展|theory|mechanism|method|model|study|research|analysis/gi, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
  if (normalized.length < 3) return "";
  return `${node.type}:${normalized.slice(0, 28)}`;
}

function KnowledgeNetworkEmptyState() {
  return (
    <Panel className="p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="amber">尚未开始</Badge>
            <Badge>知识网络</Badge>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-[#18212f]">知识网络还没有开始</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#667085]">
            知识网络不是标签墙。它要把“研究主题、理论、方法、观点、原文证据、支撑文献”连起来，让你写综述时能直接回到来源。
          </p>
        </div>
        <Link href="/library" className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          去文献库生成
        </Link>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <KnowledgeEmptyStep
          icon={<Sparkles className="h-5 w-5" aria-hidden />}
          title="1. 从文献生成候选"
          body="先让系统根据已上传文献提出主题、理论、方法和观点候选；AI 只给建议，不会自动写入正式网络。"
          actionLabel="去上传与确认"
          href="/library"
        />
        <KnowledgeEmptyStep
          icon={<Check className="h-5 w-5" aria-hidden />}
          title="2. 确认点亮节点"
          body="确认一个节点后，它才进入正式知识网络。节点会显示支撑文献、摘录数量和下一步需要补什么。"
          actionLabel="查看候选节点"
          href="#pending-nodes"
        />
        <KnowledgeEmptyStep
          icon={<BookOpen className="h-5 w-5" aria-hidden />}
          title="3. 回到阅读页补证据"
          body="打开文献，选中原文关键句并保存为摘录。只有带原文证据的节点，才适合进入综述和论文写作。"
          actionLabel="从文献库阅读"
          href="/library"
        />
      </div>

      <div className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4 text-sm leading-6 text-[#475467]">
        <div className="font-semibold text-[#18212f]">建成后能看到什么？</div>
        <div className="mt-2 grid gap-2 md:grid-cols-4">
          <span className="rounded-md bg-white px-3 py-2">支撑文献</span>
          <span className="rounded-md bg-white px-3 py-2">原文证据句</span>
          <span className="rounded-md bg-white px-3 py-2">相关理论/方法</span>
          <span className="rounded-md bg-white px-3 py-2">可写综述段落</span>
        </div>
      </div>
    </Panel>
  );
}

function KnowledgeEmptyStep({ icon, title, body, actionLabel, href }: { icon: ReactNode; title: string; body: string; actionLabel: string; href: string }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-white p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#eef8f5] text-[#0f766e]">{icon}</div>
        <div>
          <h3 className="font-semibold text-[#18212f]">{title}</h3>
          <p className="mt-1 text-sm leading-6 text-[#667085]">{body}</p>
        </div>
      </div>
      <Link href={href} className="mt-3 inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
        {actionLabel}
      </Link>
    </div>
  );
}

function KnowledgeStartChecklist() {
  return (
    <Panel className="p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#18212f]">为什么现在还没有知识网络？</h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            目前还缺少正式确认的知识节点。请先从文献库生成候选，确认后再回到阅读页补原文证据。这样形成的是可追溯的研究网络，不是孤立标签。
          </p>
        </div>
        <Badge tone="amber">需要 1 个确认节点</Badge>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
          <div className="flex items-center gap-2 font-semibold text-[#18212f]">
            <Lightbulb className="h-4 w-4 text-[#0f766e]" aria-hidden />
            先有候选
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">AI 读文献后提出主题、理论、方法、观点和空白，但必须由用户确认。</p>
        </div>
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
          <div className="flex items-center gap-2 font-semibold text-[#18212f]">
            <GitBranch className="h-4 w-4 text-[#0f766e]" aria-hidden />
            再形成网络
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">确认后会显示节点和节点之间的关联，以及每个节点由哪些文献支持。</p>
        </div>
        <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
          <div className="flex items-center gap-2 font-semibold text-[#18212f]">
            <Link2 className="h-4 w-4 text-[#0f766e]" aria-hidden />
            最后补证据
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">保存原文摘录后，节点才能进入证据链、文献矩阵和综述素材。</p>
        </div>
      </div>
    </Panel>
  );
}

function KnowledgeNetwork({
  nodes,
  focusedNode,
  onFocus,
  onReload,
}: {
  nodes: KnowledgeNode[];
  focusedNode?: KnowledgeNode;
  onFocus: (id: string) => void;
  onReload?: () => Promise<void> | void;
}) {
  const [viewMode, setViewMode] = useState<KnowledgeNetworkView>("graph");
  const networkNodes = useMemo(() => uniqueKnowledgeNodes(nodes), [nodes]);
  const activeNode = focusedNode ? networkNodes.find((node) => node.id === focusedNode.id) ?? focusedNode : networkNodes[0];

  if (!networkNodes.length) {
    return <KnowledgeNetworkEmptyState />;
  }

  const relatedPapers = uniquePapersById((activeNode?.papers ?? []).map((item) => item.paper).filter(Boolean));
  const relatedExcerpts = uniqueExcerptsById((activeNode?.excerpts ?? []).map((item) => item.excerpt).filter(Boolean));
  const neighborNodes = knowledgeNeighborNodes(activeNode);
  const networkReport = analyzeKnowledgeNetwork(networkNodes);

  return (
    <Panel className="p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#18212f]">知识网络工作台</h2>
          <p className="mt-1 text-sm leading-6 text-[#667085]">选一个节点，先看它是什么意思、证据够不够、下一步做什么。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="知识网络视图">
          <GraphScopeButton active={viewMode === "graph"} onClick={() => setViewMode("graph")}>
            图谱视图
          </GraphScopeButton>
          <GraphScopeButton active={viewMode === "list"} onClick={() => setViewMode("list")}>
            列表+详情
          </GraphScopeButton>
          <Badge tone="green">{networkNodes.length} 个核心节点</Badge>
        </div>
      </div>

      {viewMode === "graph" ? (
        <KnowledgeGraphPreview nodes={networkNodes} focusedNode={activeNode} neighborNodes={neighborNodes} onFocus={onFocus} onReload={onReload} />
      ) : (
        <KnowledgeListDetailView
          nodes={networkNodes}
          focusedNode={activeNode}
          relatedPapers={relatedPapers}
          relatedExcerpts={relatedExcerpts}
          neighborNodes={neighborNodes}
          onFocus={onFocus}
        />
      )}

      <details className="mt-4 rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          查看节点完整解释与网络质量
        </summary>
        <div className="border-t border-[#e4e7e2] p-4">
          <KnowledgeNodeTypeLegend />
          <KnowledgeNetworkDiagnostic nodes={networkNodes} focusedNode={activeNode} neighborNodes={neighborNodes} />
          {activeNode ? (
            <FocusedNodeSummaryPanel
              node={activeNode}
              relatedPapers={relatedPapers}
              relatedExcerpts={relatedExcerpts}
              neighborNodes={neighborNodes}
            />
          ) : null}
        </div>
      </details>

      <details id="advanced-node-workbench" className="mt-4 scroll-mt-6 rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          高级整理：证据、关系和写作素材工作台
        </summary>
        <div className="border-t border-[#e4e7e2] p-4">
          <p className="mb-3 text-sm leading-6 text-[#667085]">
            默认界面只保留最重要的下一步。需要深度整理时，再在这里逐项核对原文证据、关系类型和综述素材。
          </p>
          {activeNode ? (
            <KnowledgeNodeWorkspace
              node={activeNode}
              nodes={networkNodes}
              relatedPapers={relatedPapers}
              relatedExcerpts={relatedExcerpts}
              neighborNodes={neighborNodes}
              onFocus={onFocus}
              onReload={onReload}
            />
          ) : null}
        </div>
      </details>

      <details className="mt-4 rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          查看网络成熟度统计
        </summary>
        <div className="border-t border-[#e4e7e2] p-4">
          <NetworkMaturityPanel report={networkReport} />
        </div>
      </details>

    </Panel>
  );
}

function KnowledgeNodeTypeLegend() {
  const items = [
    { type: "topic", title: "主题", text: "组织一组文献共同讨论的问题" },
    { type: "theory", title: "理论", text: "解释机制和概念来源" },
    { type: "method", title: "方法", text: "数据、模型和识别方式" },
    { type: "variable", title: "变量/结论", text: "指标、发现和可比较结果" },
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 text-xs leading-5 text-[#667085] sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.type} className={`rounded-md border px-3 py-2 ${graphNodeClass(item.type)}`}>
          <div className="font-semibold">{item.title}</div>
          <p className="mt-1 hidden opacity-80 md:block">{item.text}</p>
        </div>
      ))}
    </div>
  );
}

function NetworkMaturityPanel({ report }: { report: ReturnType<typeof analyzeKnowledgeNetwork> }) {
  const stats = [
    { label: "已确认", value: report.confirmedCount, text: "进入正式网络的节点" },
    { label: "高频节点", value: report.highFrequencyCount, text: "至少 3 篇文献支持" },
    { label: "已整理", value: report.completedCount, text: "已有文献、证据和用途" },
    { label: "关系边", value: report.edgeCount, text: "主题、理论、方法之间的连接" },
  ];

  return (
    <div className="mt-4 rounded-md border border-[#d9ded7] bg-[#fbfcf9] p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={report.tone}>{report.score} 分</Badge>
            <h3 className="text-base font-semibold text-[#18212f]">这个知识网络现在能做什么？</h3>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            {report.label}。{report.nextAction}
          </p>
        </div>
        <Link href="/review" className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          去综述素材验证
        </Link>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-4">
        {stats.map((item) => (
          <div key={item.label} className="rounded-md border border-[#e4e7e2] bg-white p-3">
            <div className="text-2xl font-semibold text-[#18212f]">{item.value}</div>
            <div className="mt-1 text-sm font-semibold text-[#344054]">{item.label}</div>
            <p className="mt-1 text-xs leading-5 text-[#667085]">{item.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function KnowledgeNetworkDiagnostic({ nodes, focusedNode, neighborNodes }: { nodes: KnowledgeNode[]; focusedNode?: KnowledgeNode; neighborNodes: KnowledgeEdgeNode[] }) {
  const confirmed = nodes.filter((node) => node.confirmedByUser).length;
  const supported = nodes.filter((node) => node.paperCount > 0).length;
  const evidenced = nodes.filter((node) => node.evidenceCount > 0).length;
  const relationCount = nodes.reduce((sum, node) => sum + (node.outgoingEdges?.length ?? 0), 0);
  const verifiedRelationCount = nodes.reduce(
    (sum, node) =>
      sum +
      (node.outgoingEdges ?? []).filter(
        (edge) => Number(edge.targetNode.sharedPaperCount ?? 0) > 0 || Number(edge.targetNode.sharedExcerptCount ?? 0) > 0,
      ).length,
    0,
  );
  const complete = nodes.filter(
    (node) =>
      node.paperCount >= 3 &&
      node.evidenceCount >= 2 &&
      Boolean(node.writingUse) &&
      [...(node.outgoingEdges ?? []).map((edge) => edge.targetNode), ...(node.incomingEdges ?? []).map((edge) => edge.sourceNode)].some(
        (neighbor) => Number(neighbor.sharedPaperCount ?? 0) > 0 || Number(neighbor.sharedExcerptCount ?? 0) > 0,
      ),
  ).length;
  const focusedPaperCount = focusedNode?.paperCount ?? 0;
  const focusedEvidenceCount = focusedNode?.evidenceCount ?? 0;
  const focusedRelationCount = neighborNodes.length;
  const focusedVerifiedRelationCount = neighborNodes.filter(
    (node) => Number(node.sharedPaperCount ?? 0) > 0 || Number(node.sharedExcerptCount ?? 0) > 0,
  ).length;
  const structureReadiness = Math.min(
    96,
    Math.round(
      Math.min(30, supported * 4) +
        Math.min(28, evidenced * 5) +
        Math.min(22, relationCount * 2) +
        Math.min(20, complete * 5),
    ),
  );
  const nodeCount = Math.max(nodes.length, 1);
  const relationDenominator = Math.max(relationCount, 1);
  const writingReadiness = Math.min(
    98,
    Math.round(
      (supported / nodeCount) * 18 +
        (evidenced / nodeCount) * 24 +
        (verifiedRelationCount / relationDenominator) * 26 +
        (complete / nodeCount) * 22 +
        (confirmed / nodeCount) * 10,
    ),
  );
  const canWrite = writingReadiness >= 75 && complete > 0;
  const tone: "green" | "amber" | "neutral" = canWrite ? "green" : structureReadiness >= 45 ? "amber" : "neutral";
  const title = canWrite ? "已有可进入综述的知识网络" : structureReadiness >= 45 ? "网络结构已成，关系证据仍需核对" : "现在还更像节点清单";
  const focusedAdvice = !focusedNode
    ? "先选择一个节点，页面会显示它的支撑文献、原文证据和关系。"
    : !focusedPaperCount
      ? `“${focusedNode.title}”还缺支撑文献，先去文献库检索并关联。`
      : !focusedEvidenceCount
        ? `“${focusedNode.title}”已有文献，但缺原文摘录，先去阅读页保存关键句。`
        : !focusedRelationCount
          ? `“${focusedNode.title}”已有证据，但还没连到理论、方法、变量或观点。`
          : !focusedVerifiedRelationCount
            ? `“${focusedNode.title}”已有 ${focusedRelationCount} 条关系边，但没有共同文献或共同摘录，先核对关系再进入综述。`
            : `“${focusedNode.title}”已有 ${focusedVerifiedRelationCount} 条可回溯关系，可以进入综述素材页比较文献差异。`;
  const primaryHref = !focusedNode
    ? "#confirmed-nodes"
    : !focusedPaperCount
      ? `/library?q=${encodeURIComponent(focusedNode.title)}`
      : !focusedEvidenceCount
        ? focusedNode.papers?.[0]?.paper?.id
          ? `/reader?paperId=${focusedNode.papers[0].paper.id}&q=${encodeURIComponent(focusedNode.title)}`
          : `/library?q=${encodeURIComponent(focusedNode.title)}`
        : !focusedVerifiedRelationCount
          ? "#knowledge-network-main"
          : `/review?q=${encodeURIComponent(focusedNode.title)}`;
  const primaryLabel = !focusedNode
    ? "选择节点"
    : !focusedPaperCount
      ? "找支撑文献"
      : !focusedEvidenceCount
        ? "去摘录证据"
        : !focusedVerifiedRelationCount
          ? focusedRelationCount ? "核对关系证据" : "补网络关系"
          : "进入综述素材";

  return (
    <div className={`mt-3 rounded-md border p-4 ${tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : tone === "amber" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#d9ded7] bg-[#fafbf8]"}`}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">结构覆盖 {structureReadiness}</Badge>
            <Badge tone={tone}>可写 {writingReadiness}</Badge>
            <Badge>{title}</Badge>
            <Badge tone={complete ? "green" : "amber"}>{complete} 个可写节点</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{focusedAdvice}</p>
          <p className="mt-1 hidden text-xs leading-5 text-[#667085] md:block">
            “结构覆盖”看节点和连线是否齐全，自动评估最高 96 分；“可写”只计算共同文献/共同摘录支持的关系。相邻节点自身文献再多，也不会把一条无共同来源的边判成强关系。
          </p>
        </div>
        <WorkflowTaskLink href={primaryHref} className="border border-[#0f766e] bg-[#0f766e] text-white hover:bg-[#0b5f59]">
          {primaryLabel}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </WorkflowTaskLink>
      </div>
      <div className="mt-3 hidden gap-2 lg:grid lg:grid-cols-5">
        <MiniStat label="正式节点" value={confirmed} />
        <MiniStat label="有文献" value={supported} />
        <MiniStat label="有证据" value={evidenced} />
        <MiniStat label="已核关系" value={`${verifiedRelationCount}/${relationCount}`} />
        <MiniStat label="可写节点" value={complete} />
      </div>
    </div>
  );
}

function KnowledgeListDetailView({
  nodes,
  focusedNode,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
  onFocus,
}: {
  nodes: KnowledgeNode[];
  focusedNode?: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
  onFocus: (id: string) => void;
}) {
  const displayNodes = nodes.filter(isDisplayableKnowledgeNode).sort((a, b) => knowledgePriority(b) - knowledgePriority(a)).slice(0, 18);
  const current = focusedNode ?? displayNodes[0];
  const strength = current ? buildNodeNetworkStrength(current, relatedPapers, relatedExcerpts, neighborNodes) : null;
  const role = current ? buildKnowledgeNodeRole(current, relatedPapers, relatedExcerpts, neighborNodes) : null;

  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="rounded-md border border-[#d9ded7] bg-white p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#18212f]">节点清单</div>
          <Badge>{displayNodes.length} 个</Badge>
        </div>
        <p className="mt-1 text-xs leading-5 text-[#667085]">适合逐个检查：这个节点是什么、证据够不够、下一步该补文献还是补摘录。</p>
        <div className="mt-3 max-h-[520px] space-y-2 overflow-auto pr-1">
          {displayNodes.map((node) => (
            <button
              key={node.id}
              type="button"
              onClick={() => onFocus(node.id)}
              className={`w-full rounded-md border px-3 py-2 text-left transition ${
                current?.id === node.id ? "border-[#0f766e] bg-[#e6f5f1]" : "border-[#e4e7e2] bg-[#fafbf8] hover:bg-[#eef8f5]"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="line-clamp-1 text-sm font-semibold text-[#18212f]">{node.title}</span>
                <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold ${graphNodeClass(node.type)}`}>{nodeTypeLabel(node.type)}</span>
              </span>
              <span className="mt-1 block text-xs text-[#667085]">{node.paperCount} 文献 · {node.evidenceCount} 证据 · {knowledgeNeighborNodes(node).length} 关系</span>
            </button>
          ))}
        </div>
      </aside>

      <section className="rounded-md border border-[#cfe5df] bg-white p-4">
        {current && strength && role ? (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="green">当前节点</Badge>
                  <Badge>{nodeTypeLabel(current.type)}</Badge>
                  <Badge tone={strength.tone}>{strength.label}</Badge>
                </div>
                <h3 className="mt-2 text-xl font-semibold text-[#18212f]">{current.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#667085]">{role.role}</p>
              </div>
              <div className="grid min-w-[320px] grid-cols-3 gap-2 text-center text-xs text-[#667085] max-lg:min-w-0">
                <MiniStat label="文献" value={Math.max(relatedPapers.length, current.paperCount || 0)} />
                <MiniStat label="证据" value={Math.max(relatedExcerpts.length, current.evidenceCount || 0)} />
                <MiniStat label="关系" value={neighborNodes.length} />
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <NetworkUseCard title="能解决什么" value={role.shortRole} text={role.writing} tone="neutral" />
              <NetworkUseCard title="现在缺什么" value={strength.missingLabel} text={strength.nextAction} tone={strength.score >= 82 ? "green" : "amber"} />
              <NetworkUseCard title="可写位置" value={current.writingUse || role.writingUse} text="只有文献、证据和关系都够时，才建议写入正式综述。" tone="neutral" />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={relatedPapers[0] ? `/reader?paperId=${relatedPapers[0].id}&q=${encodeURIComponent(current.title)}` : `/library?q=${encodeURIComponent(current.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                {relatedPapers[0] ? "打开原文核对" : "寻找支撑文献"}
              </Link>
              <Link href={`/evidence?topic=${encodeURIComponent(current.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                整理证据链
              </Link>
              <Link href={`/review?q=${encodeURIComponent(current.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                进入综述矩阵
              </Link>
            </div>
          </>
        ) : (
          <p className="text-sm leading-6 text-[#667085]">暂无可查看节点。请先从文献详情页确认知识点。</p>
        )}
      </section>
    </div>
  );
}

function FocusedNodeSummaryPanel({
  node,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
}: {
  node: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
}) {
  const profile = buildCleanNodeProfile(node, relatedPapers, relatedExcerpts, neighborNodes);
  const strength = buildNodeNetworkStrength(node, relatedPapers, relatedExcerpts, neighborNodes);
  const material = buildCleanWritingMaterial(node, relatedPapers, relatedExcerpts, neighborNodes);
  const firstPaper = relatedPapers[0];
  const firstExcerpt = relatedExcerpts[0];
  const readerHref = firstExcerpt
    ? readerNodeHref(firstExcerpt.paper?.id, firstExcerpt.content, firstExcerpt.pageNumber)
    : firstPaper
      ? `/reader?paperId=${firstPaper.id}&q=${encodeURIComponent(node.title)}`
      : `/library?q=${encodeURIComponent(node.title)}`;
  const relationText = neighborNodes.slice(0, 4).map((item) => `${item.title}（${nodeTypeLabel(item.type)}）`).join("、") || "还没有关系边";
  const readyForReview = Math.max(relatedPapers.length, node.paperCount || 0) >= 2 && Math.max(relatedExcerpts.length, node.evidenceCount || 0) >= 1;
  const evidenceText = relatedExcerpts[0]?.content
    ? cleanNodeMaterialText(relatedExcerpts[0].content, 220)
    : relatedPapers.length
      ? "已有支撑文献，但还缺句级原文证据。请打开文献保存关键句。"
      : "还没有支撑文献，不能进入正式综述判断。";

  return (
    <div className="mt-4 rounded-md border border-[#cfe5df] bg-[#fbfffd] p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">当前节点摘要</Badge>
            <Badge>{nodeTypeLabel(node.type)}</Badge>
            <Badge tone={strength.tone}>{strength.label}</Badge>
          </div>
          <h3 className="mt-2 text-xl font-semibold leading-8 text-[#18212f]">{node.title}</h3>
          <p className="mt-2 max-w-5xl text-sm leading-6 text-[#667085]">
            这个面板只回答一个问题：它现在能不能帮助你写综述或找选题。下面先给简洁判断，需要深度整理时再展开高级工作台。
          </p>
        </div>
        <div className="grid min-w-[360px] grid-cols-4 gap-2 text-center text-xs text-[#667085] max-xl:min-w-0">
          <MiniStat label="成熟度" value={strength.score} />
          <MiniStat label="文献" value={Math.max(relatedPapers.length, node.paperCount || 0)} />
          <MiniStat label="证据" value={Math.max(relatedExcerpts.length, node.evidenceCount || 0)} />
          <MiniStat label="关系" value={neighborNodes.length} />
        </div>
      </div>

      <div className="mt-4 border-l-2 border-[#0f766e] bg-white px-4 py-3">
        <div className="text-xs font-semibold text-[#0f766e]">AI 学术判断</div>
        <p className="mt-2 text-sm leading-7 text-[#344054]">{profile.academicJudgment}</p>
        <p className="mt-2 text-sm leading-6 text-[#667085]">
          <span className="font-semibold text-[#18212f]">可写入位置：</span>
          {node.writingUse || profile.writingUse}。{profile.writeDecision}
        </p>
      </div>

      <p className="mt-3 text-sm leading-6 text-[#667085]">
        <span className="font-semibold text-[#18212f]">下一步：</span>{strength.nextAction}
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={readyForReview ? `/review?q=${encodeURIComponent(node.title)}` : readerHref} className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          {readyForReview ? "进入综述比较" : relatedPapers.length || relatedExcerpts.length ? "打开原文核对" : "寻找支撑文献"}
        </Link>
        <Link href={readyForReview ? readerHref : `/review?q=${encodeURIComponent(node.title)}`} className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-4 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          {readyForReview ? "回原文核对" : "查看综述准备度"}
        </Link>
      </div>

      <details className="group mt-4 border-t border-[#d9ded7] pt-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[#344054]">
          <span>查看完整依据与写作素材</span>
          <span className="text-xs font-normal text-[#667085]">{Math.max(relatedPapers.length, node.paperCount || 0)} 篇文献 · {Math.max(relatedExcerpts.length, node.evidenceCount || 0)} 条证据 · {neighborNodes.length} 条关系</span>
        </summary>
        <div className="mt-3 grid border-y border-[#e4e7e2] bg-white lg:grid-cols-3 lg:divide-x lg:divide-[#e4e7e2]">
          <section className="p-4">
            <div className="text-xs font-semibold text-[#667085]">原文依据</div>
            <p className="mt-2 text-sm leading-7 text-[#344054]">{evidenceText}</p>
            <div className="mt-3 space-y-2">
              {relatedPapers.slice(0, 3).map((paper) => (
                <Link key={paper.id} href={`/reader?paperId=${paper.id}&q=${encodeURIComponent(node.title)}`} className="block border-l-2 border-[#cfe5df] px-3 py-1 text-xs leading-5 text-[#475467] hover:bg-[#eef8f5]">
                  <span className="line-clamp-1 font-semibold text-[#18212f]">{paper.title}</span>
                  <span>{paper.authorNames?.join("; ") || "作者待识别"}{paper.year ? ` · ${paper.year}` : ""}</span>
                </Link>
              ))}
            </div>
          </section>
          <section className="border-t border-[#e4e7e2] p-4 lg:border-t-0">
            <div className="text-xs font-semibold text-[#667085]">关系解释</div>
            <p className="mt-2 text-sm leading-7 text-[#344054]">
              {neighborNodes.length
                ? `它目前连接到：${relationText}。这些关系决定它更适合放在理论机制、方法比较、结论比较还是研究空白中。`
                : "它还没有连接到理论、方法、变量或结论，所以现在更像一个孤立标签。"}
            </p>
          </section>
          <section className="border-t border-[#e4e7e2] p-4 lg:border-t-0">
            <div className="text-xs font-semibold text-[#0f766e]">可写素材</div>
            <p className="mt-2 line-clamp-5 text-sm leading-7 text-[#344054]">{material.paragraph}</p>
            <p className="mt-3 text-xs leading-5 text-[#92400e]">这是可编辑草稿，正式写作前仍需核对原文、页码和引用格式。</p>
          </section>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/evidence?topic=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">整理证据链</Link>
          <a href="#advanced-node-workbench" className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-1.5 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">打开高级整理</a>
        </div>
      </details>
    </div>
  );
}

type NodeWorkspaceMode = "overview" | "evidence" | "relation" | "writing";
type KnowledgeNetworkView = "graph" | "list";

function KnowledgeNodeWorkspace({
  node,
  nodes,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
  onFocus,
  onReload,
}: {
  node: KnowledgeNode;
  nodes: KnowledgeNode[];
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
  onFocus: (id: string) => void;
  onReload?: () => Promise<void> | void;
}) {
  const strength = buildNodeNetworkStrength(node, relatedPapers, relatedExcerpts, neighborNodes);
  const recommendedMode = recommendedNodeWorkspaceMode(strength);
  const [modeState, setModeState] = useState<{ nodeId: string; mode: NodeWorkspaceMode }>({ nodeId: node.id, mode: recommendedMode });
  const mode = modeState.nodeId === node.id ? modeState.mode : recommendedMode;
  const setMode = (nextMode: NodeWorkspaceMode) => setModeState({ nodeId: node.id, mode: nextMode });
  const modes: Array<{ value: NodeWorkspaceMode; title: string; description: string; badge: string }> = [
    { value: "overview", title: "先看概览", description: "判断这个节点有没有研究价值", badge: `${strength.score} 分` },
    { value: "evidence", title: "查证据", description: "看支撑文献和原文摘录", badge: `${Math.max(relatedExcerpts.length, node.evidenceCount || 0)} 条` },
    { value: "relation", title: "看关系", description: "理解它连接哪些理论、方法和观点", badge: `${neighborNodes.length} 个` },
    { value: "writing", title: "写作素材", description: "整理成可复核的综述草稿", badge: strength.score >= 82 ? "可写" : "待补" },
  ];

  return (
    <div className="mt-4 rounded-md border border-[#cfe5df] bg-[#fbfffd] p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">节点工作台</Badge>
            <Badge>{nodeTypeLabel(node.type)}</Badge>
            <Badge tone={strength.tone}>{strength.label}</Badge>
          </div>
          <h3 className="mt-2 text-xl font-semibold text-[#18212f]">{node.title}</h3>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            这里只处理一个问题：这个知识点能不能帮助你读懂文献、组织观点、写进综述。先看概览，再查证据和关系，最后生成可复核的写作素材。
          </p>
        </div>
        <div className="grid min-w-[320px] grid-cols-3 gap-2 text-center text-xs text-[#667085] max-xl:min-w-0">
          <MiniStat label="文献" value={Math.max(relatedPapers.length, node.paperCount || 0)} />
          <MiniStat label="证据" value={Math.max(relatedExcerpts.length, node.evidenceCount || 0)} />
          <MiniStat label="关系" value={neighborNodes.length} />
        </div>
      </div>

      <NodeCommandStrip
        node={node}
        strength={strength}
        relatedPapers={relatedPapers}
        relatedExcerpts={relatedExcerpts}
        neighborNodes={neighborNodes}
        mode={mode}
        onSelectMode={setMode}
      />

      {node.type === "gap" ? (
        <GapNodeMissionPanel
          node={node}
          relatedPapers={relatedPapers}
          relatedExcerpts={relatedExcerpts}
          neighborNodes={neighborNodes}
          onSelectMode={setMode}
        />
      ) : null}

      <div className="mt-4 grid gap-3 xl:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="space-y-3">
          <div className="rounded-md border border-[#d9ded7] bg-white p-3">
            <div className="text-sm font-semibold text-[#18212f]">切换节点</div>
            <div className="mt-3 space-y-2">
              {nodes.slice(0, 10).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onFocus(item.id)}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm transition ${
                    node.id === item.id ? "border-[#99d6cd] bg-[#dff2ed] text-[#0f766e]" : "border-[#d9ded7] bg-white text-[#344054] hover:bg-[#f8faf7]"
                  }`}
                >
                  <span className="block line-clamp-1 font-semibold">{item.title}</span>
                  <span className="mt-1 block text-xs text-[#667085]">
                    {nodeTypeLabel(item.type)} · {item.paperCount} 文献 · {item.evidenceCount} 证据
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-[#d9ded7] bg-white p-3">
            <div className="text-sm font-semibold text-[#18212f]">我现在要做什么</div>
            <p className="mt-2 text-sm leading-6 text-[#667085]">{strength.nextAction}</p>
            <div className="mt-3 flex flex-col gap-2">
              <Link href={relatedPapers[0] ? `/reader?paperId=${relatedPapers[0].id}&q=${encodeURIComponent(node.title)}` : `/library?q=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
                {relatedPapers[0] ? "打开文献核对" : "寻找支撑文献"}
              </Link>
              <Link href={`/review?q=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-white px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
                进入综述矩阵
              </Link>
            </div>
          </div>
        </aside>

        <section>
          <div className="grid gap-2 md:grid-cols-4">
            {modes.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setMode(item.value)}
                className={`rounded-md border p-3 text-left transition ${
                  mode === item.value ? "border-[#0f766e] bg-[#e6f5f1]" : "border-[#d9ded7] bg-white hover:bg-[#f8faf7]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[#18212f]">{item.title}</span>
                  <Badge tone={mode === item.value ? "green" : "neutral"}>{item.badge}</Badge>
                </div>
                <p className="mt-1 text-xs leading-5 text-[#667085]">{item.description}</p>
              </button>
            ))}
          </div>

          {mode === "overview" ? (
            <NodeOverviewPanel node={node} relatedPapers={relatedPapers} relatedExcerpts={relatedExcerpts} neighborNodes={neighborNodes} />
          ) : null}

          {mode === "evidence" ? <NodeEvidenceVault node={node} relatedPapers={relatedPapers} relatedExcerpts={relatedExcerpts} neighborNodes={neighborNodes} /> : null}

          {mode === "relation" ? <NodeRelationLab node={node} neighborNodes={neighborNodes} onFocus={onFocus} onReload={onReload} /> : null}

          {mode === "writing" ? (
            <NodeWritingStudio node={node} relatedPapers={relatedPapers} relatedExcerpts={relatedExcerpts} neighborNodes={neighborNodes} onReload={onReload} />
          ) : null}
        </section>
      </div>
    </div>
  );
}

function recommendedNodeWorkspaceMode(strength: ReturnType<typeof buildNodeNetworkStrength>): NodeWorkspaceMode {
  if (strength.missingLabel === "原文摘录" || strength.missingLabel === "支撑文献") return "evidence";
  if (strength.missingLabel === "关系边") return "relation";
  if (strength.score >= 82) return "writing";
  return "overview";
}

function NodeCommandStrip({
  node,
  strength,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
  mode,
  onSelectMode,
}: {
  node: KnowledgeNode;
  strength: ReturnType<typeof buildNodeNetworkStrength>;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
  mode: NodeWorkspaceMode;
  onSelectMode: (mode: NodeWorkspaceMode) => void;
}) {
  const firstPaper = relatedPapers[0];
  const firstExcerpt = relatedExcerpts[0];
  const gateItems = [
    { label: "文献支撑", ok: relatedPapers.length > 0 || node.paperCount > 0, value: `${Math.max(relatedPapers.length, node.paperCount || 0)} 篇` },
    { label: "原文证据", ok: relatedExcerpts.length > 0 || node.evidenceCount > 0, value: `${Math.max(relatedExcerpts.length, node.evidenceCount || 0)} 条` },
    { label: "网络关系", ok: neighborNodes.length > 0, value: `${neighborNodes.length} 条` },
    { label: "写作位置", ok: Boolean(node.writingUse), value: node.writingUse || "待定" },
  ];
  const readerHref = firstExcerpt
    ? readerNodeHref(firstExcerpt.paper?.id, firstExcerpt.content, firstExcerpt.pageNumber)
    : firstPaper
      ? `/reader?paperId=${firstPaper.id}&q=${encodeURIComponent(node.title)}`
      : `/library?q=${encodeURIComponent(node.title)}`;
  const primary =
    strength.missingLabel === "支撑文献"
      ? { label: "先找支撑文献", href: `/library?q=${encodeURIComponent(node.title)}`, mode: null as NodeWorkspaceMode | null }
      : strength.missingLabel === "原文摘录"
        ? { label: "去阅读页补摘录", href: readerHref, mode: null as NodeWorkspaceMode | null }
        : strength.missingLabel === "关系边"
          ? { label: "去确认关系", href: "", mode: "relation" as NodeWorkspaceMode }
          : strength.score >= 82
            ? { label: "进入综述素材", href: `/review?q=${encodeURIComponent(node.title)}`, mode: null as NodeWorkspaceMode | null }
            : { label: "看节点概览", href: "", mode: "overview" as NodeWorkspaceMode };

  return (
    <div className="mt-4 rounded-md border border-[#bfe8d8] bg-[#f0fbf6] p-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={strength.tone}>当前推荐</Badge>
            <span className="text-sm font-semibold text-[#18212f]">{strength.nextAction}</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">
            系统按“支撑文献 → 原文证据 → 网络关系 → 写作位置”四道门判断节点成熟度。没有过门的内容，只作为线索，不进入正式综述结论。
          </p>
        </div>
        {primary.mode ? (
          <Button type="button" onClick={() => onSelectMode(primary.mode!)}>{primary.label}</Button>
        ) : (
          <Link href={primary.href} className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
            {primary.label}
          </Link>
        )}
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-4">
        {gateItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              if (item.label === "原文证据" || item.label === "文献支撑") onSelectMode("evidence");
              if (item.label === "网络关系") onSelectMode("relation");
              if (item.label === "写作位置") onSelectMode("writing");
            }}
            className={`rounded-md border px-3 py-2 text-left transition ${item.ok ? "border-[#bfe8d8] bg-white" : "border-[#f0d698] bg-[#fffaf0]"} ${mode === "evidence" && (item.label === "原文证据" || item.label === "文献支撑") ? "ring-2 ring-[#0f766e] ring-offset-1" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#667085]">{item.label}</span>
              <Badge tone={item.ok ? "green" : "amber"}>{item.ok ? "通过" : "待补"}</Badge>
            </div>
            <div className="mt-1 line-clamp-1 text-sm font-semibold text-[#18212f]">{item.value}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function GapNodeMissionPanel({
  node,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
  onSelectMode,
}: {
  node: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
  onSelectMode: (mode: NodeWorkspaceMode) => void;
}) {
  const supportCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const evidenceCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const relationCount = neighborNodes.length;
  const hasQuestion = Boolean((node.researchQuestion || node.description || node.title).trim());
  const firstPaper = relatedPapers[0];
  const canWrite = hasQuestion && supportCount >= 2 && evidenceCount >= 1 && relationCount >= 1;
  const gapProgress = [hasQuestion, supportCount >= 2, evidenceCount >= 1, relationCount >= 1].filter(Boolean).length * 25;
  const question = node.researchQuestion || node.description || node.title;

  return (
    <div className="mt-4 rounded-md border border-[#f0d698] bg-[#fffaf0] p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={canWrite ? "green" : "amber"}>{canWrite ? "可进入综述验证" : "研究空白待补强"}</Badge>
            <Badge>空白节点</Badge>
          </div>
          <h4 className="mt-2 text-base font-semibold text-[#18212f]">这个空白要先证明三件事</h4>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">
            研究空白不是“系统说有空白”就能写。它需要先变成一个清楚的问题，再用多篇文献和原文证据证明：已有研究做到了哪里、还没有解释什么、你准备从哪里推进。
          </p>
        </div>
        <Link
          href={`/review?q=${encodeURIComponent(node.title)}`}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]"
        >
          去综述里比较
        </Link>
      </div>

      <ProgressMeter
        value={gapProgress}
        label="研究空白论证完成度"
        tone={canWrite ? "green" : gapProgress >= 50 ? "amber" : "red"}
        detail="按问题是否清楚、是否有至少两篇支撑文献、是否有原文证据、是否连接理论或方法四项计算。"
        className="mt-4"
      />

      <div className="mt-4 grid gap-3 md:grid-cols-4">
        <CompletionGate label="问题是否清楚" ok={hasQuestion} value={hasQuestion ? "已有候选问题" : "需要补问题"} />
        <CompletionGate label="支撑文献" ok={supportCount >= 2} value={`${supportCount} 篇`} />
        <CompletionGate label="原文证据" ok={evidenceCount >= 1} value={`${evidenceCount} 条`} />
        <CompletionGate label="理论/方法关系" ok={relationCount >= 1} value={`${relationCount} 条`} />
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-md border border-[#f0d698] bg-white p-3">
          <div className="text-xs font-semibold text-[#92400e]">当前候选问题</div>
          <p className="mt-2 text-sm leading-6 text-[#344054]">{question}</p>
          {node.userNote ? <p className="mt-2 whitespace-pre-wrap rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-xs leading-5 text-[#667085]">{node.userNote}</p> : null}
        </div>
        <div className="rounded-md border border-[#e4e7e2] bg-white p-3">
          <div className="text-sm font-semibold text-[#18212f]">下一步只做一件事</div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            {!supportCount
              ? "先找至少两篇能支撑或反驳这个空白的文献。"
              : !evidenceCount
                ? "打开支撑文献，保存能证明这个空白的原文句。"
                : !relationCount
                  ? "把这个空白连到相关理论、方法、变量或结论。"
                  : "进入综述页，把它和相邻主题比较，判断能否发展成选题。"}
          </p>
          <div className="mt-3 grid gap-2">
            <Link href={firstPaper ? `/reader?paperId=${firstPaper.id}&q=${encodeURIComponent(node.title)}` : `/library?q=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              {firstPaper ? "打开原文补证据" : "去文献库找文献"}
            </Link>
            <Button type="button" variant="secondary" onClick={() => onSelectMode(relationCount ? "writing" : "relation")}>
              {relationCount ? "整理写作素材" : "补理论/方法关系"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NodeEvidenceVault({
  node,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
}: {
  node: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
}) {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <NetworkColumn title="支撑文献" empty="还没有支撑文献。先从文献库或阅读页把相关论文关联到这个节点。">
        {relatedPapers.slice(0, 6).map((paper) => (
          <Link key={paper.id} href={`/reader?paperId=${paper.id}&q=${encodeURIComponent(node.title)}`} className="block rounded-md border border-[#e4e7e2] bg-white p-3 text-sm hover:bg-[#f8faf7]">
            <span className="line-clamp-2 font-semibold text-[#18212f]">{paper.title}</span>
            <span className="mt-1 block text-xs text-[#667085]">
              {paper.authorNames?.join("; ") || "作者待识别"} {paper.year ? ` · ${paper.year}` : ""}
            </span>
          </Link>
        ))}
      </NetworkColumn>

      <NetworkColumn title="原文证据与相邻节点" empty="还没有原文证据。去阅读页选中关键句并保存为摘录，证据会自动出现在这里。">
        {relatedExcerpts.slice(0, 4).map((excerpt) => (
          <Link key={excerpt.id} href={readerNodeHref(excerpt.paper?.id, excerpt.content, excerpt.pageNumber)} className="block rounded-md border-l-4 border-[#0f766e] bg-[#f8faf7] px-3 py-2 text-sm leading-6 text-[#344054] hover:bg-[#eef8f5]">
            <span className="line-clamp-4">{excerpt.content}</span>
            <span className="mt-1 block text-xs text-[#667085]">{excerpt.paper?.title}</span>
          </Link>
        ))}
        {neighborNodes.length ? (
          <div className="rounded-md border border-[#e4e7e2] bg-white p-3">
            <div className="mb-2 text-xs font-semibold text-[#667085]">相邻节点</div>
            <div className="flex flex-wrap gap-2">
              {neighborNodes.slice(0, 12).map((item, index) => (
                <span key={`${item.id}-${item.relationType || "related"}-${index}`} className="rounded bg-[#eef8f5] px-2 py-1 text-xs text-[#0f766e]">
                  {item.title}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </NetworkColumn>
    </div>
  );
}

function NodeOverviewPanel({
  node,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
}: {
  node: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
}) {
  const profile = buildCleanNodeProfile(node, relatedPapers, relatedExcerpts, neighborNodes);
  const strength = buildNodeNetworkStrength(node, relatedPapers, relatedExcerpts, neighborNodes);
  const checklist = buildCleanNodeChecklist(node, relatedPapers, relatedExcerpts, neighborNodes);

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-3 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="rounded-md border border-[#d7eee7] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">研究判断</Badge>
            <Badge tone={strength.tone}>{strength.score} 分</Badge>
            <Badge>{profile.roleLabel}</Badge>
          </div>
          <h4 className="mt-3 text-lg font-semibold text-[#18212f]">{profile.question}</h4>
          <p className="mt-2 text-sm leading-6 text-[#475467]">{profile.academicUse}</p>
          <div className="mt-3 rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6 text-[#344054]">
            <span className="font-semibold text-[#18212f]">能不能写进论文：</span>
            {profile.writeDecision}
          </div>
        </div>

        <div className="rounded-md border border-[#d9ded7] bg-white p-4">
          <div className="text-sm font-semibold text-[#18212f]">证据状态</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs text-[#667085]">
            <MiniStat label="支撑文献" value={Math.max(relatedPapers.length, node.paperCount || 0)} />
            <MiniStat label="原文摘录" value={Math.max(relatedExcerpts.length, node.evidenceCount || 0)} />
            <MiniStat label="相邻关系" value={neighborNodes.length} />
          </div>
          <p className="mt-3 text-sm leading-6 text-[#667085]">{profile.evidenceJudgment}</p>
          <div className="mt-3 rounded-md border border-[#f0d698] bg-[#fffaf0] p-3 text-sm leading-6 text-[#92400e]">
            下一步：{profile.nextAction}
          </div>
        </div>
      </div>

      <div className="rounded-md border border-[#d9ded7] bg-[#fbfcf9] p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h4 className="text-base font-semibold text-[#18212f]">进入综述前的检查清单</h4>
            <p className="mt-1 text-sm leading-6 text-[#667085]">绿色代表可以使用，黄色代表仍是线索。缺证据的节点不会被当作可靠结论。</p>
          </div>
          <Badge tone={checklist.every((item) => item.done) ? "green" : "amber"}>
            {checklist.filter((item) => item.done).length}/{checklist.length} 已完成
          </Badge>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {checklist.map((item) => (
            <div key={item.title} className={`rounded-md border p-3 ${item.done ? "border-[#bfe8d8] bg-white" : "border-[#f0d698] bg-[#fffaf0]"}`}>
              <div className="flex items-start justify-between gap-2">
                <h5 className="text-sm font-semibold text-[#18212f]">{item.title}</h5>
                <Badge tone={item.done ? "green" : "amber"}>{item.done ? "通过" : "待补"}</Badge>
              </div>
              <p className="mt-2 text-xs leading-5 text-[#667085]">{item.text}</p>
              {item.href && item.actionLabel ? (
                <Link
                  href={item.href}
                  className={`mt-3 inline-flex min-h-8 items-center justify-center rounded-md border px-3 py-1.5 text-xs font-semibold ${
                    item.done ? "border-[#d9ded7] bg-white text-[#344054] hover:bg-[#eef6f3]" : "border-[#0f766e] bg-[#0f766e] text-white hover:bg-[#0b5f59]"
                  }`}
                >
                  {item.actionLabel}
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function NodeRelationLab({
  node,
  neighborNodes,
  onFocus,
  onReload,
}: {
  node: KnowledgeNode;
  neighborNodes: KnowledgeEdgeNode[];
  onFocus: (id: string) => void;
  onReload?: () => Promise<void> | void;
}) {
  const rows = uniqueGraphNodes(neighborNodes)
    .sort((a, b) => relationStrengthScore(b) - relationStrengthScore(a) || String(a.title).localeCompare(String(b.title)))
    .slice(0, 12);
  const groups = [
    { key: "theory", title: "理论/概念", nodes: rows.filter((item) => item.type === "theory" || item.type === "concept") },
    { key: "method", title: "方法/数据/变量", nodes: rows.filter((item) => ["method", "data", "variable"].includes(item.type)) },
    { key: "argument", title: "观点/结论/空白", nodes: rows.filter((item) => !["theory", "concept", "method", "data", "variable"].includes(item.type)) },
  ];
  const [adoptedRelations, setAdoptedRelations] = useState<Record<string, string>>({});
  const [relationMessage, setRelationMessage] = useState("");

  async function adoptRelation(item: KnowledgeEdgeNode, relationType: string) {
    setRelationMessage("");
    const response = await fetch(`/api/knowledge-nodes/${node.id}/link-node`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetNodeId: item.id,
        relationType,
        description: buildCleanRelationExplanation(node, item),
      }),
    });
    if (response.ok) {
      setAdoptedRelations((current) => ({ ...current, [item.id]: relationType }));
      await onReload?.();
      setRelationMessage(`已把“${item.title}”保存为“${relationTypeLabel(relationType)}”。`);
    } else {
      const data = await response.json().catch(() => ({}));
      setRelationMessage(data.error || "关系保存失败，请稍后重试。");
    }
  }

  return (
    <div className="mt-4 rounded-md border border-[#cfe5df] bg-white p-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">关系实验室</Badge>
            <h4 className="text-base font-semibold text-[#18212f]">这些节点为什么连在一起？</h4>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#667085]">
            这里把“关系图”解释成研究语言：它是理论解释、方法支撑、变量入口、已有结论，还是研究空白。用户可以据此决定补文献、补摘录、还是写进综述。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={rows.length ? "green" : "amber"}>{rows.length} 条关系</Badge>
          {relationMessage ? <Badge tone={relationMessage.includes("失败") ? "red" : "green"}>{relationMessage}</Badge> : null}
        </div>
      </div>

      {rows.length ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          {groups.map((group) => (
            <div key={group.key} className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-3">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-sm font-semibold text-[#18212f]">{group.title}</h5>
                <Badge tone={group.nodes.length ? "green" : "neutral"}>{group.nodes.length}</Badge>
              </div>
              <div className="mt-3 space-y-3">
                {group.nodes.length ? (
                  group.nodes.map((item) => (
                    <div key={item.id} className="rounded-md border border-[#e4e7e2] bg-white p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{nodeTypeLabel(item.type)}</Badge>
                        <Badge tone={relationStrengthScore(item) >= 6 ? "green" : "amber"}>{relationStrengthScore(item) >= 6 ? "强关系" : "待补强"}</Badge>
                      </div>
                      <button type="button" onClick={() => onFocus(item.id)} className="mt-2 line-clamp-2 text-left text-sm font-semibold text-[#18212f] hover:text-[#0f766e]">
                        {item.title}
                      </button>
                      <p className="mt-2 text-xs leading-5 text-[#667085]">{buildCleanRelationExplanation(node, item)}</p>
                      <p className="mt-2 rounded-md bg-[#eef8f5] px-2 py-1 text-xs leading-5 text-[#0f766e]">下一步：{relationNextAction(item)}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {buildRelationChoices(item).map((choice) => (
                          <Button key={choice.type} type="button" variant="secondary" onClick={() => adoptRelation(item, choice.type)}>
                            {adoptedRelations[item.id] === choice.type ? "已采用" : choice.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="rounded-md border border-dashed border-[#d9ded7] bg-white p-3 text-xs leading-5 text-[#667085]">这一类关系还没有形成。继续从阅读页保存摘录，或在文献详情里补充对应字段。</p>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 rounded-md border border-dashed border-[#cfd7ce] bg-[#fafbf8] p-4 text-sm leading-6 text-[#667085]">
          这个节点还没有关系边。它现在更像一个孤立标签，还不能说明研究网络。建议先打开支撑文献，保存能证明它的原文摘录，再把它连接到相关理论、方法、变量、结论或研究空白。
        </div>
      )}
    </div>
  );
}

function NodeWritingStudio({
  node,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
  onReload,
}: {
  node: KnowledgeNode;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
  onReload?: () => Promise<void> | void;
}) {
  const material = buildCleanWritingMaterial(node, relatedPapers, relatedExcerpts, neighborNodes);
  const profile = buildCleanNodeProfile(node, relatedPapers, relatedExcerpts, neighborNodes);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const paperCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const excerptCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const verifiedNeighborCount = neighborNodes.filter(isRelationEvidenceBacked).length;
  const canComplete = paperCount > 0 && excerptCount > 0 && verifiedNeighborCount > 0;

  async function completeNode() {
    if (!canComplete) {
      setMessage("还不能标记完成：请先补齐支撑文献、原文证据和至少一条网络关系。");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/knowledge-nodes/${node.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "completed",
          confirmedByUser: true,
          writingUse: node.writingUse || profile.writingUse,
          userNote: node.userNote || material.paragraph,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "节点保存失败");
      setMessage("已标记为整理完成。这个节点现在会进入知识网络成熟度统计，并可用于综述素材。");
      await onReload?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "节点保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="rounded-md border border-[#cfe5df] bg-white p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">综述素材工作台</Badge>
              <h4 className="text-base font-semibold text-[#18212f]">把节点变成能读、能查、能改的综述材料</h4>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#667085]">
              这里不会替你直接写论文，而是生成可复核的材料单元：学术判断、证据来源、关系解释、可写段落和仍需补强的位置。
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={() => copyText(material.fullText)}>
            <Copy className="h-4 w-4" aria-hidden />
            复制素材
          </Button>
        </div>

        <div className="mt-4 rounded-md border border-[#d9ded7] bg-[#fafbf8] p-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="text-sm font-semibold text-[#18212f]">完成这个节点需要什么？</div>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                至少有 1 篇支撑文献、1 条原文摘录、1 条网络关系，并且明确写作位置。达到后点击确认，节点才算“已整理完成”。
              </p>
            </div>
            <Button type="button" onClick={completeNode} disabled={saving}>
              <Check className="h-4 w-4" aria-hidden />
              {saving ? "正在保存" : node.status === "completed" ? "已整理完成" : "确认节点完成"}
            </Button>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-4">
            <CompletionGate label="支撑文献" ok={paperCount > 0} value={`${paperCount} 篇`} />
            <CompletionGate label="原文证据" ok={excerptCount > 0} value={`${excerptCount} 条`} />
            <CompletionGate label="已核关系" ok={verifiedNeighborCount > 0} value={`${verifiedNeighborCount}/${neighborNodes.length} 条`} />
            <CompletionGate label="写作位置" ok={Boolean(node.writingUse || profile.writingUse)} value={node.writingUse || profile.writingUse} />
          </div>
          {message ? <p className="mt-3 text-sm leading-6 text-[#0f766e]">{message}</p> : null}
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {material.cards.map((card) => (
            <div key={card.title} className={`rounded-md border p-3 ${card.tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : "border-[#f0d698] bg-[#fffaf0]"}`}>
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-sm font-semibold text-[#18212f]">{card.title}</h5>
                <Badge tone={card.tone}>{card.badge}</Badge>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#344054]">{card.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-3">
          <div className="text-sm font-semibold text-[#18212f]">可编辑综述段落草稿</div>
          <textarea className="mt-3 min-h-56 w-full rounded-md border border-[#cbd5d1] bg-white p-3 text-sm leading-7 text-[#344054]" defaultValue={material.paragraph} />
          <p className="mt-2 text-xs leading-5 text-[#92400e]">提示：这只是综述素材草稿，不会生成新引用。正式写作前请回到原文核对语境、页码和引用格式。</p>
        </div>
      </div>
    </div>
  );
}

function buildCleanNodeProfile(
  node: KnowledgeNode,
  relatedPapers: Paper[],
  relatedExcerpts: Array<Excerpt & { paper: Paper }>,
  neighborNodes: KnowledgeEdgeNode[],
) {
  const paperCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const excerptCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const verifiedNeighbors = neighborNodes.filter(isRelationEvidenceBacked);
  const typeMap: Record<string, { roleLabel: string; question: string; use: string; writingUse: string }> = {
    topic: { roleLabel: "研究主题", question: `围绕“${node.title}”，现有文献主要在回答什么问题？`, use: "适合用来组织一个综述小节，承接理论、方法、结论和研究空白。", writingUse: "文献综述/引言" },
    theory: { roleLabel: "理论机制", question: `“${node.title}”如何解释研究现象？`, use: "适合放在理论基础或机制分析中，用来说明为什么会发生、通过什么路径发生。", writingUse: "理论基础/机制分析" },
    method: { roleLabel: "研究方法", question: `哪些文献用“${node.title}”来证明问题？`, use: "适合用于方法比较，判断不同文献的识别策略、数据适配和可信度差异。", writingUse: "方法比较" },
    variable: { roleLabel: "变量/指标", question: `“${node.title}”如何被测量或进入模型？`, use: "适合用于变量设计、指标体系比较和机制链条说明。", writingUse: "变量设计/机制分析" },
    finding: { roleLabel: "研究结论", question: `“${node.title}”是否已经形成稳定结论？`, use: "适合用于结论比较，但必须有多篇文献和原文证据支撑。", writingUse: "研究结论比较" },
    gap: { roleLabel: "研究空白", question: `“${node.title}”是否能发展成新的研究切口？`, use: "适合用于问题提出和未来方向，但需要明确已有文献没有解决什么。", writingUse: "研究空白/未来方向" },
  };
  const base = typeMap[node.type] ?? { roleLabel: nodeTypeLabel(node.type), question: `“${node.title}”在当前文献网络中承担什么作用？`, use: "适合作为知识线索继续补充证据、文献和相邻关系。", writingUse: node.writingUse || "文献综述" };
  const enough = paperCount >= 3 && excerptCount >= 1 && verifiedNeighbors.length > 0;
  const writeDecision = enough
    ? `可以作为“${base.writingUse}”的候选素材，但正式写入前仍需核对原文语境。`
    : paperCount && excerptCount
      ? "可以作为候选判断继续追踪，还不宜写成领域共识。"
      : "目前只能当作线索，不能直接写进正式综述。";
  const evidenceJudgment = paperCount
    ? `已有 ${paperCount} 篇支撑文献、${excerptCount} 条原文摘录。${excerptCount ? "证据可以回到原文核对。" : "还缺原文句级证据。"}`
    : "还没有支撑文献，当前节点只是待验证线索。";
  const academicJudgment = buildNodeAcademicJudgment({ node, roleLabel: base.roleLabel, paperCount, excerptCount, neighborCount: verifiedNeighbors.length, writingUse: base.writingUse });
  const nextAction = !paperCount
    ? "先在文献库中查找并关联至少一篇支撑文献。"
    : !excerptCount
      ? "打开支撑文献，选中能证明该节点的关键原文句并保存为摘录。"
      : verifiedNeighbors.length < 1
        ? neighborNodes.length
          ? "已有关系标签，但缺少共同文献或共同摘录。先核对关系证据。"
          : "继续补充它与理论、方法、变量、观点或研究空白之间的关系。"
        : "可以进入综述素材视图，把它整理成可复核段落。";
  return { ...base, academicUse: base.use, academicJudgment, writeDecision, evidenceJudgment, nextAction };
}

function buildNodeAcademicJudgment(input: { node: KnowledgeNode; roleLabel: string; paperCount: number; excerptCount: number; neighborCount: number; writingUse: string }) {
  const { node, roleLabel, paperCount, excerptCount, neighborCount, writingUse } = input;
  if (paperCount >= 3 && excerptCount > 0 && neighborCount > 0) {
    return `围绕“${node.title}”，当前网络已经具备多篇文献、原文摘录和相邻关系支撑，可作为${roleLabel}进入“${node.writingUse || writingUse}”。写作时应先说明共同问题，再比较相邻理论、方法或变量，最后回到原文页码限定结论边界。`;
  }
  if (paperCount >= 3 && excerptCount === 0) {
    return `“${node.title}”已有多篇文献共同出现，但缺少句级原文证据。它现在适合做阅读导航，不适合直接写成综述判断；下一步应为代表文献补摘录。`;
  }
  if (paperCount > 0 && excerptCount > 0) {
    return `“${node.title}”已有初步文献和原文证据，可作为候选${roleLabel}继续追踪。由于支撑文献还不够厚，正式写作时只能写成“有研究关注/有文献提示”，不能写成领域共识。`;
  }
  if (paperCount > 0) {
    return `“${node.title}”已经找到相关文献，但还缺可追溯证据。它能帮助你定位阅读对象，暂不能帮助你形成可靠学术判断。`;
  }
  return `“${node.title}”目前只是一个知识线索。请先关联支撑文献，再保存原文摘录，否则不会进入正式综述材料。`;
}

function buildCleanNodeChecklist(
  node: KnowledgeNode,
  relatedPapers: Paper[],
  relatedExcerpts: Array<Excerpt & { paper: Paper }>,
  neighborNodes: KnowledgeEdgeNode[],
): NodeChecklistItem[] {
  const paperCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const excerptCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const verifiedNeighborCount = neighborNodes.filter(isRelationEvidenceBacked).length;
  const firstPaper = relatedPapers[0];
  const firstExcerpt = relatedExcerpts[0];
  const readerHref = firstExcerpt ? readerNodeHref(firstExcerpt.paper?.id, firstExcerpt.content, firstExcerpt.pageNumber) : firstPaper ? `/reader?paperId=${firstPaper.id}&q=${encodeURIComponent(node.title)}` : `/library?q=${encodeURIComponent(node.title)}`;
  return [
    { title: "有支撑文献", status: paperCount ? "通过" : "待补", done: paperCount > 0, tone: paperCount ? "green" : "amber", text: paperCount ? `已有 ${paperCount} 篇文献支撑。` : "还没有文献支撑，不能进入正式材料。", href: `/library?q=${encodeURIComponent(node.title)}`, actionLabel: paperCount ? "查看文献" : "找文献" },
    { title: "有原文证据", status: excerptCount ? "通过" : "待补", done: excerptCount > 0, tone: excerptCount ? "green" : "amber", text: excerptCount ? `已有 ${excerptCount} 条摘录可回到原文。` : "缺少句级证据，容易变成空泛概括。", href: readerHref, actionLabel: excerptCount ? "核对证据" : "去摘录" },
    { title: "有网络关系", status: verifiedNeighborCount ? "通过" : neighborNodes.length ? "待核" : "待补", done: verifiedNeighborCount > 0, tone: verifiedNeighborCount ? "green" : "amber", text: verifiedNeighborCount ? `${verifiedNeighborCount}/${neighborNodes.length} 条关系有共同文献或共同摘录。` : neighborNodes.length ? `已有 ${neighborNodes.length} 条关系标签，但尚无共同来源。` : "还没有连接理论、方法、变量或观点。", href: `/knowledge?q=${encodeURIComponent(node.title)}`, actionLabel: "看关系" },
    { title: "有交叉验证", status: paperCount >= 3 ? "通过" : "继续补", done: paperCount >= 3, tone: paperCount >= 3 ? "green" : "amber", text: paperCount >= 3 ? "已有多篇文献，可比较共识和分歧。" : "文献数量不足，暂不宜写成领域共识。", href: `/library?q=${encodeURIComponent(node.title)}`, actionLabel: "补文献" },
    { title: "可写入位置明确", status: node.writingUse ? "通过" : "待标注", done: Boolean(node.writingUse), tone: node.writingUse ? "green" : "amber", text: node.writingUse ? `适合放在：${node.writingUse}` : "还未标明适合引言、综述、理论机制还是讨论。", href: `/evidence?topic=${encodeURIComponent(node.title)}`, actionLabel: "去标注" },
    { title: "可进入综述", status: paperCount >= 3 && excerptCount > 0 && verifiedNeighborCount > 0 ? "可用" : "候选", done: paperCount >= 3 && excerptCount > 0 && verifiedNeighborCount > 0, tone: paperCount >= 3 && excerptCount > 0 && verifiedNeighborCount > 0 ? "green" : "amber", text: "同时满足多篇文献、原文证据和至少一条有共同来源的关系后，才适合进入正式综述素材。", href: "/review", actionLabel: "去综述" },
  ];
}

function buildCleanRelationExplanation(center: KnowledgeNode, neighbor: KnowledgeEdgeNode) {
  if (neighbor.description?.trim()) return neighbor.description.trim();
  if (neighbor.type === "theory" || neighbor.type === "concept") return `它为“${center.title}”提供解释框架，回答为什么会发生、通过什么机制发生。`;
  if (["method", "data", "variable"].includes(neighbor.type)) return `它说明“${center.title}”如何被证明、测量或进入模型。`;
  if (neighbor.type === "finding") return `它可能是关于“${center.title}”的已有结论，需要更多文献交叉验证。`;
  if (neighbor.type === "gap" || neighbor.type === "debate") return `它提示“${center.title}”仍存在争议或未解决问题，可能发展为研究切口。`;
  return `它与“${center.title}”属于相邻知识点，需要继续核对支撑文献和原文摘录。`;
}

function buildCleanWritingMaterial(
  node: KnowledgeNode,
  relatedPapers: Paper[],
  relatedExcerpts: Array<Excerpt & { paper: Paper }>,
  neighborNodes: KnowledgeEdgeNode[],
) {
  const profile = buildCleanNodeProfile(node, relatedPapers, relatedExcerpts, neighborNodes);
  const paperText = relatedPapers
    .slice(0, 4)
    .map((paper) => `${paper.authorNames?.[0] || paper.title}${paper.year ? `（${paper.year}）` : ""}`)
    .join("、") || "待补充支撑文献";
  const evidenceText = relatedExcerpts
    .slice(0, 2)
    .map((excerpt) => cleanNodeMaterialText(excerpt.content, 160))
    .join("；") || "待从阅读页保存原文摘录";
  const verifiedNeighbors = neighborNodes.filter(isRelationEvidenceBacked);
  const relationText = verifiedNeighbors.length
    ? verifiedNeighbors.slice(0, 4).map((item) => `${item.title}（${Number(item.sharedExcerptCount ?? 0) ? `${item.sharedExcerptCount} 条共同摘录` : `${item.sharedPaperCount} 篇共同文献`}）`).join("、")
    : neighborNodes.length
      ? `已有 ${neighborNodes.length} 条待核关系，但尚未找到共同文献或共同摘录`
      : "待补充相邻理论、方法或观点";
  const paragraph = buildNodeReviewParagraph({ node, profile, paperText, evidenceText, relationText, relatedPapers, relatedExcerpts, neighborNodes });
  const cards = [
    { title: "1. 学术判断", badge: profile.roleLabel, tone: "green" as const, text: profile.academicJudgment },
    { title: "2. 证据来源", badge: relatedExcerpts.length ? "可追溯" : "待补证据", tone: relatedExcerpts.length ? ("green" as const) : ("amber" as const), text: evidenceText },
    { title: "3. 关系解释", badge: verifiedNeighbors.length ? "来源可回溯" : neighborNodes.length ? "关系待核" : "待连接", tone: verifiedNeighbors.length ? ("green" as const) : ("amber" as const), text: relationText },
    { title: "4. 写作边界", badge: relatedPapers.length >= 3 && relatedExcerpts.length && verifiedNeighbors.length ? "可写" : "候选", tone: relatedPapers.length >= 3 && relatedExcerpts.length && verifiedNeighbors.length ? ("green" as const) : ("amber" as const), text: profile.writeDecision },
  ];
  return {
    cards,
    paragraph,
    fullText: [`## ${node.title}`, "", ...cards.map((card) => `### ${card.title}\n${card.text}`), "", "### 可编辑段落", paragraph].join("\n\n"),
  };
}

function buildNodeReviewParagraph({
  node,
  profile,
  paperText,
  evidenceText,
  relationText,
  relatedPapers,
  relatedExcerpts,
  neighborNodes,
}: {
  node: KnowledgeNode;
  profile: ReturnType<typeof buildCleanNodeProfile>;
  paperText: string;
  evidenceText: string;
  relationText: string;
  relatedPapers: Paper[];
  relatedExcerpts: Array<Excerpt & { paper: Paper }>;
  neighborNodes: KnowledgeEdgeNode[];
}) {
  if (relatedPapers.length >= 3 && relatedExcerpts.length > 0 && neighborNodes.some(isRelationEvidenceBacked)) {
    return `围绕“${node.title}”，当前文献网络已经可以形成一个可复核的综述单元。首先，${paperText}等文献共同支撑这一${profile.roleLabel}，说明它不是孤立标签；其次，已有原文证据可回到文献核对，例如：${evidenceText}；再次，它还与${relationText}等相邻节点发生关系，适合进一步比较理论解释、方法证据或变量设定。正式写作时，可以把它放入${node.writingUse || profile.writingUse}，但仍需逐条核对页码和语境。`;
  }
  if (relatedPapers.length >= 3) {
    return `围绕“${node.title}”，已有多篇文献线索，包括：${paperText}。不过当前缺少足够原文摘录，材料还停留在“文献共同出现”层面。下一步应优先打开代表性文献，保存能说明该节点含义、机制或结论的原文句，再生成正式综述段落。`;
  }
  if (relatedPapers.length > 0) {
    return `“${node.title}”目前可以作为阅读线索使用。已有支撑文献包括：${paperText}，但文献数量和证据厚度还不足。写作时只能表述为“部分研究关注这一问题”，不能直接写成“已有研究普遍认为”。`;
  }
  return `“${node.title}”暂时还不能生成可靠综述段落。请先从文献库关联支撑文献，再到阅读页保存原文证据，最后补充它和理论、方法或变量之间的关系。`;
}

function KnowledgeGraphPreview({
  nodes,
  focusedNode,
  neighborNodes,
  onFocus,
  onReload,
}: {
  nodes: KnowledgeNode[];
  focusedNode?: KnowledgeNode;
  neighborNodes: KnowledgeEdgeNode[];
  onFocus: (id: string) => void;
  onReload?: () => Promise<void> | void;
}) {
  const [scope, setScope] = useState<GraphScope>("related");
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const center = focusedNode ?? nodes[0];
  const visibleIds = new Set(nodes.map((node) => node.id));
  const rankedNodes = nodes.filter((node) => node.id !== center.id).sort((a, b) => knowledgePriority(b) - knowledgePriority(a));
  const scopeNodes =
    scope === "related"
      ? [...neighborNodes, ...rankedNodes.filter((node) => node.paperCount || node.evidenceCount)]
      : rankedNodes;
  const ringNodes = uniqueGraphNodes(scopeNodes).slice(0, scope === "all" ? 10 : 6) as GraphNodeLike[];
  const selectedNode = ringNodes.find((node) => node.id === selectedNodeId) ?? ringNodes[0];
  const graphStats = buildGraphMapStats(center, ringNodes);
  const points = [
    { x: 50, y: 16 },
    { x: 82, y: 32 },
    { x: 78, y: 72 },
    { x: 50, y: 86 },
    { x: 22, y: 72 },
    { x: 18, y: 32 },
    { x: 35, y: 9 },
    { x: 68, y: 11 },
    { x: 90, y: 53 },
    { x: 10, y: 53 },
  ];

  return (
    <div className="mt-4 rounded-md border border-[#d9ded7] bg-[#fbfcf9] p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-sm font-semibold text-[#18212f]">当前节点的核心关联</div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">点一个相邻节点，右侧只解释关系、依据和下一步。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GraphScopeButton active={scope === "related"} onClick={() => setScope("related")}>
            核心关系
          </GraphScopeButton>
          <GraphScopeButton active={scope === "all"} onClick={() => setScope("all")}>
            显示更多
          </GraphScopeButton>
        </div>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_380px]">
      <div className="relative min-h-[360px] overflow-hidden rounded-md border border-[#e4e7e2] bg-white sm:min-h-[420px]">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {ringNodes.map((node, index) => {
            const point = points[index] ?? points[0];
            const strength = graphRelationStrength(center, node);
            return <line key={node.id} x1="50" y1="50" x2={point.x} y2={point.y} stroke={strength.stroke} strokeWidth={strength.strokeWidth} strokeDasharray={strength.level === "strong" || strength.level === "medium" ? "0" : "2 2"} />;
          })}
        </svg>

        <button
          type="button"
          onClick={() => onFocus(center.id)}
          className="absolute left-1/2 top-1/2 z-10 w-[168px] -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-[#0f766e] bg-[#e6f5f1] px-3 py-3 text-center shadow-sm sm:w-[190px]"
        >
          <span className="block text-xs font-medium text-[#0f766e]">{nodeTypeLabel(center.type)}</span>
          <span className="mt-1 block line-clamp-2 text-sm font-semibold text-[#18212f]">{center.title}</span>
          <span className="mt-1 block text-xs text-[#667085]">
            {center.paperCount} 文献 · {center.evidenceCount} 摘录
          </span>
        </button>

        {ringNodes.map((node, index) => {
          const point = points[index] ?? points[0];
          const clickable = visibleIds.has(node.id);
          const strength = graphRelationStrength(center, node);
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setSelectedNodeId(node.id)}
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
              className={`absolute z-10 w-[126px] -translate-x-1/2 -translate-y-1/2 rounded-md border px-2.5 py-2 text-left shadow-sm transition sm:w-[150px] ${graphNodeClass(node.type)} ${
                clickable ? "hover:-translate-y-[52%] hover:shadow-md" : "opacity-80"
              } ${selectedNode?.id === node.id ? "ring-2 ring-[#0f766e] ring-offset-2" : ""}`}
            >
              <span className="flex items-center justify-between gap-1 text-[11px] font-medium">
                <span>{nodeTypeLabel(node.type)}</span>
                <span className={`rounded px-1.5 py-0.5 ${strength.badgeClass}`}>{strength.label}</span>
              </span>
              <span className="mt-1 block line-clamp-2 text-sm font-semibold">{node.title}</span>
              {"paperCount" in node || "evidenceCount" in node ? (
                <span className="mt-1 block text-[11px] opacity-75">
                  {Number("paperCount" in node ? node.paperCount : 0)} 文献 · {Number("evidenceCount" in node ? node.evidenceCount : 0)} 证据
                </span>
              ) : null}
              <span className="mt-1 block text-[11px] opacity-75">
                {node.relationType ? relationTypeLabel(node.relationType) : clickable ? "可切换查看" : "当前筛选外"}
              </span>
            </button>
          );
        })}

        {!ringNodes.length ? (
          <div className="absolute inset-x-6 bottom-6 rounded-md border border-dashed border-[#cfd7ce] bg-[#fafbf8] p-3 text-center text-sm leading-6 text-[#667085]">
            这个节点还没有形成网络。先给它关联文献、摘录或相近理论，网络会自动变得更清楚。
          </div>
        ) : null}
      </div>
      <GraphMapInsightPanel center={center} selectedNode={selectedNode} onFocus={onFocus} onReload={onReload} />
      </div>
      <details className="mt-3 rounded-md border border-[#e4e7e2] bg-white px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-[#344054]">需要时查看关系线规则与网络统计</summary>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MiniStat label="强关系" value={graphStats.strong} />
          <MiniStat label="可写节点" value={graphStats.writable} />
          <MiniStat label="待补证据" value={graphStats.needEvidence} />
          <MiniStat label="当前视图" value={ringNodes.length} />
        </div>
        <div className="mt-2 grid gap-2 text-xs leading-5 text-[#667085] md:grid-cols-2 xl:grid-cols-4">
          <GraphLegend tone="strong" title="共同证据强" text="至少 2 条共同原文，或 1 条共同原文加 2 篇共同文献，可优先进入综述比较。" />
          <GraphLegend tone="medium" title="有共同原文" text="已有 1 条原文同时连接两个节点，但还要补第二来源判断是否稳定。" />
          <GraphLegend tone="weak" title="仅有共同文献" text="文献同时提到两个节点，不等于已经论证两者关系；需要补关系原句。" />
          <GraphLegend tone="weak" title="已连待核/候选" text="只有关系标签或相似主题，没有共同来源，不建议直接写成论文判断。" />
        </div>
      </details>
    </div>
  );
}

function GraphMapInsightPanel({
  center,
  selectedNode,
  onFocus,
  onReload,
}: {
  center: KnowledgeNode;
  selectedNode?: GraphNodeLike;
  onFocus: (id: string) => void;
  onReload?: () => Promise<void> | void;
}) {
  const [message, setMessage] = useState("");

  if (!selectedNode) {
    return (
      <aside className="rounded-md border border-[#d9ded7] bg-white p-4">
        <div className="text-sm font-semibold text-[#18212f]">先点一个相邻节点</div>
        <p className="mt-2 text-sm leading-6 text-[#667085]">
          点击左侧地图里的任意节点，这里会解释它与当前节点的关系、证据强度、写作价值和下一步操作。
        </p>
      </aside>
    );
  }

  const insight = buildGraphNodeInsight(center, selectedNode);
  const firstPaperId = selectedNode.papers?.[0]?.paper?.id;
  const selectedPaperCount = Number(selectedNode.paperCount ?? 0);
  const primaryHref = insight.tone === "green"
    ? `/review?q=${encodeURIComponent(selectedNode.title)}`
    : firstPaperId
      ? `/reader?paperId=${firstPaperId}&q=${encodeURIComponent(selectedNode.title)}`
      : `/library?q=${encodeURIComponent(selectedNode.title)}`;
  const primaryLabel = insight.tone === "green"
    ? "放入综述比较"
    : selectedPaperCount > 0
      ? "查看支撑文献"
      : "寻找支撑文献";

  async function adoptRelation(relationType: string) {
    if (!selectedNode) return;
    setMessage("");
    const response = await fetch(`/api/knowledge-nodes/${center.id}/link-node`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetNodeId: selectedNode.id,
        relationType,
        description: buildGraphRelationMeaning(center, selectedNode),
      }),
    });
    if (response.ok) {
      await onReload?.();
      setMessage(`已保存为“${relationTypeLabel(relationType)}”。`);
    } else {
      const data = await response.json().catch(() => ({}));
      setMessage(data.error || "关系保存失败，请稍后重试。");
    }
  }

  return (
    <aside className="rounded-md border border-[#cfe5df] bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={insight.tone}>{insight.strengthLabel}</Badge>
        <Badge>{nodeTypeLabel(selectedNode.type)}</Badge>
        {selectedNode.relationType ? <Badge tone="green">{relationTypeLabel(selectedNode.relationType)}</Badge> : <Badge tone="amber">待确认关系</Badge>}
      </div>
      <h4 className="mt-3 text-lg font-semibold leading-7 text-[#18212f]">{selectedNode.title}</h4>

      <div className="mt-4 space-y-3">
        <InsightBlock title="它是什么" text={insight.summary} />
        <InsightBlock title="凭什么" text={insight.evidenceText} />
        <InsightBlock title="下一步" text={insight.nextAction} tone={insight.tone === "green" ? "green" : "amber"} />
      </div>

      <div className="mt-4 grid gap-2">
        <Link href={primaryHref} className="inline-flex min-h-10 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          {primaryLabel}
        </Link>
        <details className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-3">
          <summary className="cursor-pointer text-xs font-semibold text-[#18212f]">深入整理关系、证据和综述位置</summary>
          <div className="mt-3">
          <div className="text-xs font-semibold text-[#18212f]">可写位置</div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">{insight.writingText}</p>
          <div className="mt-3 text-xs font-semibold text-[#18212f]">确认这条关系</div>
          <p className="mt-1 text-xs leading-5 text-[#667085]">如果这条线符合你的判断，就把它保存成正式关系。后续综述矩阵会按关系类型组织素材。</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {buildRelationChoices(selectedNode).map((choice) => (
              <Button key={choice.type} type="button" variant={selectedNode.relationType === choice.type ? "secondary" : "ghost"} onClick={() => adoptRelation(choice.type)}>
                {selectedNode.relationType === choice.type ? "已采用" : choice.label}
              </Button>
            ))}
          </div>
          {message ? <p className="mt-2 text-xs leading-5 text-[#0f766e]">{message}</p> : null}
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          <Button type="button" variant="secondary" onClick={() => onFocus(selectedNode.id)}>切换到这个节点</Button>
          <Link href={`/evidence?topic=${encodeURIComponent(selectedNode.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
            整理证据
          </Link>
          <Link href={`/review?q=${encodeURIComponent(selectedNode.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3] sm:col-span-2 xl:col-span-1 2xl:col-span-2">
            放入综述矩阵
          </Link>
          </div>
        </div>
        </details>
      </div>
    </aside>
  );
}

function InsightBlock({ title, text, tone = "neutral" }: { title: string; text: string; tone?: "neutral" | "green" | "amber" }) {
  const style = tone === "green" ? "border-[#bfe8d8] bg-[#f0fbf6]" : tone === "amber" ? "border-[#f0d698] bg-[#fffaf0]" : "border-[#e4e7e2] bg-[#fbfcf9]";
  return (
    <div className={`rounded-md border p-3 ${style}`}>
      <div className="text-xs font-semibold text-[#18212f]">{title}</div>
      <p className="mt-1 text-sm leading-6 text-[#475467]">{text}</p>
    </div>
  );
}

function GraphLegend({ tone, title, text }: { tone: "strong" | "medium" | "weak"; title: string; text: string }) {
  const style =
    tone === "strong"
      ? "border-[#0f766e] bg-[#e6f5f1] text-[#0f766e]"
      : tone === "medium"
        ? "border-[#f0d698] bg-[#fff8e6] text-[#92400e]"
        : "border-[#d9ded7] bg-white text-[#667085]";
  return (
    <div className={`rounded-md border px-3 py-2 ${style}`}>
      <div className="font-semibold">{title}</div>
      <p className="mt-1">{text}</p>
    </div>
  );
}

function GraphScopeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
        active ? "border-[#0f766e] bg-[#0f766e] text-white" : "border-[#cbd5d1] bg-white text-[#344054] hover:bg-[#f3f5f2]"
      }`}
    >
      {children}
    </button>
  );
}

function uniqueGraphNodes<T extends { id: string; title: string; type: string }>(nodes: T[]) {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    if (!node || seen.has(node.id) || !isDisplayableKnowledgeTitle(node.title, node.type)) return false;
    seen.add(node.id);
    return true;
  });
}

function graphRelationStrength(center: GraphNodeLike, node: GraphNodeLike) {
  const support = graphSharedSupport(center, node);
  if (support.sharedExcerptCount >= 2 || (support.sharedExcerptCount >= 1 && support.sharedPaperCount >= 2)) {
    return { level: "strong" as const, label: "共同证据强", stroke: "#0f766e", strokeWidth: "1.2", badgeClass: "bg-[#dff2ed] text-[#0f766e]", ...support };
  }
  if (support.sharedExcerptCount >= 1) {
    return { level: "medium" as const, label: "有共同原文", stroke: "#d6a536", strokeWidth: "0.85", badgeClass: "bg-[#fff1c2] text-[#92400e]", ...support };
  }
  if (support.sharedPaperCount >= 1) {
    return { level: "weak" as const, label: "仅有共同文献", stroke: "#cbd5d1", strokeWidth: "0.65", badgeClass: "bg-[#f3f5f2] text-[#667085]", ...support };
  }
  if (node.relationType) {
    return { level: "pending" as const, label: "已连待核", stroke: "#94a3b8", strokeWidth: "0.7", badgeClass: "bg-[#eef2f1] text-[#475467]", ...support };
  }
  return { level: "weak" as const, label: "候选关系", stroke: "#cbd5d1", strokeWidth: "0.55", badgeClass: "bg-[#f3f5f2] text-[#667085]", ...support };
}

function graphSharedSupport(center: GraphNodeLike, node: GraphNodeLike) {
  if (typeof node.sharedPaperCount === "number" || typeof node.sharedExcerptCount === "number") {
    return {
      sharedPaperCount: Number(node.sharedPaperCount ?? 0),
      sharedExcerptCount: Number(node.sharedExcerptCount ?? 0),
    };
  }
  const centerPaperIds = new Set((center.papers ?? []).map((item) => item.paper?.id).filter(Boolean));
  const nodePaperIds = new Set((node.papers ?? []).map((item) => item.paper?.id).filter(Boolean));
  const centerExcerptIds = new Set((center.excerpts ?? []).map((item) => item.excerpt?.id).filter(Boolean));
  const nodeExcerptIds = new Set((node.excerpts ?? []).map((item) => item.excerpt?.id).filter(Boolean));
  return {
    sharedPaperCount: setIntersectionSize(centerPaperIds, nodePaperIds),
    sharedExcerptCount: setIntersectionSize(centerExcerptIds, nodeExcerptIds),
  };
}

function setIntersectionSize(left: Set<string>, right: Set<string>) {
  let count = 0;
  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
  for (const value of smaller) {
    if (larger.has(value)) count += 1;
  }
  return count;
}

function buildGraphMapStats(center: KnowledgeNode, nodes: GraphNodeLike[]) {
  return {
    strong: nodes.filter((node) => graphRelationStrength(center, node).level === "strong").length,
    writable: nodes.filter((node) => ["strong", "medium"].includes(graphRelationStrength(center, node).level)).length,
    needEvidence: nodes.filter((node) => ["pending", "weak"].includes(graphRelationStrength(center, node).level)).length,
  };
}

function buildGraphNodeInsight(center: KnowledgeNode, node: GraphNodeLike): {
  tone: "green" | "amber" | "neutral";
  strengthLabel: string;
  summary: string;
  relationText: string;
  evidenceText: string;
  writingText: string;
  nextAction: string;
} {
  const paperCount = Number(node.paperCount ?? 0);
  const evidenceCount = Number(node.evidenceCount ?? 0);
  const strength = graphRelationStrength(center, node);
  const tone: "green" | "amber" | "neutral" = strength.level === "strong" ? "green" : strength.level === "medium" || strength.level === "pending" ? "amber" : "neutral";
  const relationText = buildGraphRelationMeaning(center, node);
  const evidenceText = strength.sharedExcerptCount
    ? `这条关系已有 ${strength.sharedExcerptCount} 条共同原文摘录、${strength.sharedPaperCount} 篇共同文献直接支撑。相邻节点自身共有 ${paperCount} 篇文献、${evidenceCount} 条摘录；正式写作前仍要核对共同摘录的语境和页码。`
    : strength.sharedPaperCount
      ? `这条关系由 ${strength.sharedPaperCount} 篇共同文献连接，但还没有同一条原文摘录同时关联两个节点。请从共同文献中保存能直接说明两者关系的原句。`
      : node.relationType
        ? `系统中已有“${relationTypeLabel(node.relationType)}”关系边，但尚未找到共同文献或共同原文摘录。它只能算待核关系，不能因为相邻节点自身文献多就判为强关系。`
        : "目前没有共同文献、共同摘录或已确认关系边，只能作为候选连接。";
  const writingText =
    strength.level === "strong" || strength.level === "medium"
      ? `可以作为“${node.writingUse || inferWritingUseFromNode(node)}”的候选材料，但正式写作前仍需回到原文确认页码、语境和引用格式。`
      : `暂时更适合放在待整理清单中。先补原文摘录和支撑文献，再进入“${inferWritingUseFromNode(node)}”。`;
  const nextAction =
    strength.sharedPaperCount === 0
      ? "先找一篇同时讨论两个节点的文献，再保存能说明二者关系的原文句。"
      : strength.sharedExcerptCount === 0
        ? "打开共同文献，保存一条直接说明两个节点关系的原文句，并同时关联到两个节点。"
        : strength.sharedPaperCount < 2
          ? "再补一篇共同支撑文献，判断这条关系是稳定机制还是单篇个案。"
          : "可以进入综述矩阵，把这条关系与相邻理论、方法和相反证据一起比较。";
  return {
    tone,
    strengthLabel: strength.label,
    summary: `它和“${center.title}”的关系不是普通标签，而是一个可验证的研究连接：${relationText}`,
    relationText,
    evidenceText,
    writingText,
    nextAction,
  };
}

function buildGraphRelationMeaning(center: KnowledgeNode, node: GraphNodeLike) {
  if (node.description?.trim()) return node.description.trim();
  if (node.type === "theory" || node.type === "concept" || node.relationType === "theory_to_topic") {
    return `它更像理论解释，用来回答“为什么 ${center.title} 会发生、通过什么机制发生”。`;
  }
  if (node.type === "method" || node.type === "data" || node.relationType === "method_to_topic") {
    return `它更像方法支撑，用来说明关于“${center.title}”的研究如何取数、识别和验证。`;
  }
  if (node.type === "variable" || node.relationType === "variable_to_topic") {
    return `它更像变量入口，用来把“${center.title}”落到可观察指标、模型设定或机制变量上。`;
  }
  if (node.type === "finding" || node.relationType === "finding_to_topic") {
    return `它更像已有结论，用来判断“${center.title}”在文献中形成了共识、分歧还是尚未稳定。`;
  }
  if (node.type === "gap" || node.type === "debate" || node.relationType === "gap_to_topic") {
    return `它更像研究空白，用来提示“${center.title}”仍有哪些争议、缺口或未来可发展的方向。`;
  }
  return `它是相邻知识点，需要继续用文献和原文摘录确认与“${center.title}”之间的真实关系。`;
}

function inferWritingUseFromNode(node: { type: string; writingUse?: string | null }) {
  if (node.writingUse) return node.writingUse;
  if (node.type === "theory" || node.type === "concept") return "理论基础或机制分析";
  if (node.type === "method" || node.type === "data" || node.type === "variable") return "方法比较或变量设计";
  if (node.type === "finding") return "研究结论比较";
  if (node.type === "gap" || node.type === "debate") return "研究不足与未来方向";
  return "文献综述";
}

function relationTypeLabel(type?: string | null) {
  const map: Record<string, string> = {
    supports: "支撑关系",
    related: "相关关系",
    relates_to: "相关关系",
    uses_theory: "使用理论",
    uses_method: "使用方法",
    uses_data: "使用数据",
    measures_variable: "测量变量",
    reports_finding: "支撑结论",
    theory_to_topic: "理论解释",
    method_to_topic: "方法支撑",
    variable_to_topic: "变量关联",
    finding_to_topic: "结论支撑",
    gap_to_topic: "空白线索",
  };
  return type ? (map[type] ?? type) : "";
}

function buildRelationChoices(node: KnowledgeEdgeNode) {
  if (node.type === "theory" || node.type === "concept") {
    return [{ type: "theory_to_topic", label: "采用为理论解释" }];
  }
  if (node.type === "method" || node.type === "data") {
    return [{ type: "method_to_topic", label: "采用为方法支撑" }];
  }
  if (node.type === "variable") {
    return [{ type: "variable_to_topic", label: "采用为变量入口" }];
  }
  if (node.type === "finding") {
    return [{ type: "finding_to_topic", label: "采用为结论证据" }];
  }
  if (node.type === "gap" || node.type === "debate") {
    return [{ type: "gap_to_topic", label: "采用为研究空白" }];
  }
  return [{ type: "related", label: "采用为相关节点" }];
}

function relationStrengthScore(node: KnowledgeEdgeNode) {
  return Number(node.paperCount ?? 0) * 2 + Number(node.evidenceCount ?? 0) * 3 + (node.relationType ? 1 : 0);
}

function relationNextAction(node: KnowledgeEdgeNode) {
  const paperCount = Number(node.paperCount ?? 0);
  const evidenceCount = Number(node.evidenceCount ?? 0);
  if (!paperCount) return "先找至少一篇支撑文献";
  if (!evidenceCount) return "去阅读页补原文摘录";
  if (paperCount < 3) return "再补交叉文献";
  return "可进入综述或证据链整理";
}







function NetworkUseCard({
  title,
  value,
  text,
  tone,
}: {
  title: string;
  value: string;
  text: string;
  tone: "green" | "amber" | "neutral";
}) {
  const className =
    tone === "green"
      ? "border-[#bfe8d8] bg-[#f0fbf6]"
      : tone === "amber"
        ? "border-[#f0d698] bg-[#fffaf0]"
        : "border-[#e4e7e2] bg-[#fafbf8]";
  return (
    <div className={`rounded-md border p-3 ${className}`}>
      <div className="text-xs font-semibold text-[#667085]">{title}</div>
      <div className="mt-1 text-base font-semibold text-[#18212f]">{value}</div>
      <p className="mt-1 text-xs leading-5 text-[#667085]">{text}</p>
    </div>
  );
}

function CompletionGate({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <div className={`rounded-md border px-3 py-2 ${ok ? "border-[#bfe8d8] bg-white" : "border-[#f0d698] bg-[#fffaf0]"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#667085]">{label}</span>
        <Badge tone={ok ? "green" : "amber"}>{ok ? "通过" : "待补"}</Badge>
      </div>
      <div className="mt-1 line-clamp-1 text-sm font-semibold text-[#18212f]">{value}</div>
    </div>
  );
}

function buildKnowledgeNodeRole(
  node: KnowledgeNode,
  relatedPapers: Paper[],
  relatedExcerpts: Array<Excerpt & { paper: Paper }>,
  neighborNodes: KnowledgeEdgeNode[],
) {
  const paperCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const excerptCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const verifiedNeighbors = neighborNodes.filter(isRelationEvidenceBacked);
  const hasTheory = verifiedNeighbors.some((item) => item.type === "theory" || item.type === "concept");
  const hasMethod = verifiedNeighbors.some((item) => item.type === "method" || item.type === "data" || item.type === "variable");
  const hasIdea = verifiedNeighbors.some((item) => ["finding", "gap", "debate", "topic", "subtopic"].includes(item.type));
  const typeLabel = nodeTypeLabel(node.type);

  const roleMap: Record<string, { shortRole: string; role: string; writingUse: string; writing: string }> = {
    topic: {
      shortRole: "研究主题",
      role: `“${node.title}”适合作为综述章节或研究问题的入口，用来组织相关理论、方法、结论和研究空白。`,
      writingUse: "引言/文献综述",
      writing: "可以写成一个主题综述小节：先说明研究对象，再比较不同文献如何解释这一问题。",
    },
    subtopic: {
      shortRole: "子主题",
      role: `“${node.title}”更适合作为主题下的二级问题，帮助把大主题拆成可阅读、可比较的方向。`,
      writingUse: "文献综述",
      writing: "可以写成主题综述中的一个分段，用来说明某个细分机制或情境。",
    },
    theory: {
      shortRole: "理论框架",
      role: `“${node.title}”应回答“为什么会发生”，它需要连接研究问题、机制变量和原文证据。`,
      writingUse: "理论机制",
      writing: "可以写成理论基础段：说明理论核心命题、适用边界，以及哪些文献用它解释问题。",
    },
    concept: {
      shortRole: "核心概念",
      role: `“${node.title}”用于统一概念口径，避免不同文献对同一概念的定义混用。`,
      writingUse: "概念界定/文献综述",
      writing: "可以写成概念界定段：比较不同文献的定义、测度或使用场景。",
    },
    method: {
      shortRole: "研究方法",
      role: `“${node.title}”用于回答“作者如何证明”，需要连接数据来源、变量和识别策略。`,
      writingUse: "方法比较",
      writing: "可以写成方法比较材料：哪些文献用了这个方法，它解决了什么问题，还有什么局限。",
    },
    data: {
      shortRole: "数据来源",
      role: `“${node.title}”用于判断研究证据的来源和可信度，应连接样本、年份、地区和方法。`,
      writingUse: "数据说明/方法比较",
      writing: "可以写成数据来源比较：不同文献使用哪些数据，样本覆盖和可信度有什么差异。",
    },
    variable: {
      shortRole: "变量/指标",
      role: `“${node.title}”用于回答“研究测量了什么”，最好连接理论机制和实证方法。`,
      writingUse: "变量设计/机制分析",
      writing: "可以写成变量设计素材：变量含义、测度方式、与理论机制的关系。",
    },
    finding: {
      shortRole: "研究结论",
      role: `“${node.title}”代表已有文献中的结论线索，需要多篇文献交叉验证后才能写成共识。`,
      writingUse: "结论比较/文献综述",
      writing: "可以写成结论比较段：哪些研究支持、哪些研究有差异，以及差异可能来自哪里。",
    },
    debate: {
      shortRole: "研究争议",
      role: `“${node.title}”代表文献之间的不一致，适合发展成研究动机或研究空白。`,
      writingUse: "研究争议/问题提出",
      writing: "可以写成争议段：不同结论为什么冲突，现有解释还缺什么证据。",
    },
    gap: {
      shortRole: "研究空白",
      role: `“${node.title}”用于发现下一篇论文可以切入的不足，必须有原文证据或多篇文献比较支撑。`,
      writingUse: "研究空白/未来方向",
      writing: "可以写成研究空白段：已有研究做了什么，还没解释什么，你的研究准备补哪里。",
    },
    quote: {
      shortRole: "可引用语句",
      role: `“${node.title}”是可回到原文核对的引用素材，不应脱离页码和上下文单独使用。`,
      writingUse: "引言/综述引用",
      writing: "可以作为直接或间接引用素材，但正式写作前必须核对原文页码和语境。",
    },
    representative_paper: {
      shortRole: "代表文献",
      role: `“${node.title}”用于定位该领域的关键文献，应继续补它关联的理论、方法和核心结论。`,
      writingUse: "代表性文献说明",
      writing: "可以写成代表性文献介绍：该文回答什么问题、使用什么方法、贡献和局限是什么。",
    },
  };

  const base = roleMap[node.type] ?? {
    shortRole: typeLabel,
    role: `“${node.title}”是一个已确认知识点，适合继续连接文献、摘录、理论和方法。`,
    writingUse: node.writingUse || "文献综述",
    writing: "可以作为综述素材，但需要先补足支撑文献和原文证据。",
  };
  const evidence =
    paperCount >= 3 && excerptCount >= 1
      ? `已有 ${paperCount} 篇文献和 ${excerptCount} 条原文摘录，具备初步交叉验证。`
      : paperCount >= 1 && excerptCount >= 1
        ? `已有 ${paperCount} 篇文献和 ${excerptCount} 条摘录，能作为候选判断，但还不宜写成领域共识。`
        : paperCount >= 1
          ? `已有 ${paperCount} 篇文献，但缺少原文摘录。当前只能说明“文献涉及它”，还不能说明“证据支持它”。`
          : "暂缺支撑文献和原文摘录，只能作为待补线索。";
  const relationHint =
    hasTheory && hasMethod && hasIdea
      ? "理论、方法和观点关系已经较完整，可以进入综述比较。"
      : hasTheory || hasMethod || hasIdea
        ? "已有部分关系边，下一步补齐理论、方法或观点连接。"
        : neighborNodes.length
          ? `已有 ${neighborNodes.length} 条关系标签，但尚无共同文献或共同摘录，下一步先核对关系证据。`
          : "还没有关系边，下一步要把它连到相关理论、方法、变量、结论或空白。";
  const nextAction =
    !paperCount
      ? "先搜索并关联至少一篇支撑文献。"
      : !excerptCount
        ? "打开支撑文献，选中能证明该节点的关键原文句并保存为摘录。"
        : !(hasTheory || hasMethod || hasIdea)
          ? "把该节点连接到相关理论、方法、变量或结论，避免它停留在孤立标签。"
          : paperCount < 3
            ? "继续补到至少三篇文献，再判断它是否是高频节点或领域共识。"
            : "可以进入综述素材，但正式写作前仍要核对页码、语境和引用格式。";

  return {
    ...base,
    evidence: `${evidence}${relationHint}`,
    nextAction,
  };
}

function buildNodeNetworkStrength(
  node: KnowledgeNode,
  relatedPapers: Paper[],
  relatedExcerpts: Array<Excerpt & { paper: Paper }>,
  neighborNodes: KnowledgeEdgeNode[],
) {
  const paperCount = Math.max(relatedPapers.length, node.paperCount || 0);
  const excerptCount = Math.max(relatedExcerpts.length, node.evidenceCount || 0);
  const verifiedNeighbors = neighborNodes.filter(isRelationEvidenceBacked);
  const excerptBackedRelations = verifiedNeighbors.filter((item) => Number(item.sharedExcerptCount ?? 0) > 0).length;
  const paperBackedRelations = verifiedNeighbors.filter((item) => Number(item.sharedPaperCount ?? 0) > 0).length;
  const theoryCount = verifiedNeighbors.filter((item) => item.type === "theory" || item.type === "concept").length;
  const methodCount = verifiedNeighbors.filter((item) => item.type === "method" || item.type === "data" || item.type === "variable").length;
  const ideaCount = verifiedNeighbors.filter((item) => ["finding", "gap", "debate", "claim", "topic"].includes(item.type)).length;
  const paperScore = Math.min(22, paperCount * 8);
  const evidenceScore = excerptCount >= 3 ? 24 : excerptCount === 2 ? 19 : excerptCount === 1 ? 12 : 0;
  const relationScore = Math.min(12, excerptBackedRelations * 6) + Math.min(6, Math.max(0, paperBackedRelations - excerptBackedRelations) * 2);
  const confirmationScore = node.confirmedByUser ? 10 : 0;
  const noteScore = node.description || (node.userNote && !/^系统整理状态：/.test(node.userNote)) ? 4 : 0;
  const writingScore = node.writingUse ? 8 : 0;
  const crossValidationScore = paperCount >= 3 && excerptCount >= 2 ? (excerptBackedRelations ? 10 : 6) : paperCount >= 2 && excerptCount >= 1 ? 4 : 0;
  const score = Math.min(96, paperScore + evidenceScore + relationScore + confirmationScore + noteScore + writingScore + crossValidationScore);
  const tone: "green" | "amber" | "neutral" = score >= 88 ? "green" : score >= 62 ? "amber" : "neutral";
  const label = score >= 88 ? "可进入综述核验" : score >= 62 ? "可作为候选节点" : "还只是线索";
  const relationLabel = [
    theoryCount ? `${theoryCount} 个理论/概念` : "",
    methodCount ? `${methodCount} 个方法/变量` : "",
    ideaCount ? `${ideaCount} 个观点/空白` : "",
  ]
    .filter(Boolean)
    .join("，") || "关系待补";
  const missingLabel =
    !paperCount
      ? "支撑文献"
      : paperCount < 3
        ? "交叉文献"
        : excerptCount < 2
          ? "原文摘录"
          : !verifiedNeighbors.length
            ? "关系边"
            : !excerptBackedRelations
              ? "关系证据"
              : !node.writingUse
                ? "写作位置"
                : "反向证据";
  const nextAction =
    missingLabel === "支撑文献"
      ? "先从文献库搜索相关文献并关联到这个节点。"
      : missingLabel === "交叉文献"
        ? "再补至少两篇同主题文献，避免把单篇发现误写成领域共识。"
      : missingLabel === "原文摘录"
        ? "打开支撑文献，在阅读页选中关键原文句并保存为摘录。"
        : missingLabel === "关系边"
          ? "把它连接到相关理论、方法、变量、结论或研究空白。"
          : missingLabel === "关系证据"
            ? "从共同文献中保存能直接说明两个节点关系的原文句。"
          : missingLabel === "写作位置"
            ? "标注它适合放在引言、文献综述、理论机制、方法或讨论。"
            : "补一条反向、边界条件或不显著证据，再决定能否写成稳定判断。";
  const explanation = `${paperCount} 篇有效支撑文献、${excerptCount} 条可读摘录、${verifiedNeighbors.length}/${neighborNodes.length} 条关系有共同来源，其中 ${excerptBackedRelations} 条有共同原文。自动成熟度最高为 96 分；正式写作仍需人工核对语境、页码和反向证据。`;
  return { score, tone, label, relationLabel, missingLabel, nextAction, explanation };
}

function buildNodeSystemSummary(
  node: KnowledgeNode,
  maturity: ReturnType<typeof buildNodeNetworkStrength>,
  neighborNodes: KnowledgeEdgeNode[],
) {
  const validRelations = neighborNodes.filter(isRelationEvidenceBacked).length;
  if (!node.paperCount) return "尚无通过语义核验的支撑文献，当前只是一条知识线索。";
  if (!node.evidenceCount) return `已有 ${node.paperCount} 篇有效支撑文献，但缺少可回原文的句级证据，暂不进入正式综述。`;
  if (maturity.score >= 88) {
    return `已有 ${node.paperCount} 篇有效支撑文献、${node.evidenceCount} 条可读摘录和 ${validRelations} 条可回溯关系，可进入综述核验；写入正文前仍要核对代表性原文、页码与反向证据。`;
  }
  return `已有 ${node.paperCount} 篇有效支撑文献、${node.evidenceCount} 条可读摘录和 ${validRelations} 条可回溯关系。当前仍是候选综述单元，下一步：${maturity.nextAction}`;
}

function NetworkColumn({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  return (
    <div>
      <div className="mb-2 text-xs font-semibold text-[#667085]">{title}</div>
      <div className="space-y-2">{hasChildren ? children : <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 text-sm leading-6 text-[#667085]">{empty}</div>}</div>
    </div>
  );
}

function SuggestionNodeCard({ node, onConfirm, onDelete }: { node: KnowledgeNode; onConfirm: () => void; onDelete: () => void }) {
  return (
    <div className="rounded-md border border-[#f0d698] bg-[#fffaf0] p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge tone="amber">AI 建议</Badge>
        <Badge>{nodeTypeLabel(node.type)}</Badge>
      </div>
      <div className="text-base font-semibold text-[#18212f]">{node.title}</div>
      {node.description ? <p className="mt-2 line-clamp-3 text-sm leading-6 text-[#667085]">{node.description}</p> : null}
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" variant="secondary" onClick={onConfirm}>
          <Check className="h-4 w-4" aria-hidden />
          确认点亮
        </Button>
        <Button variant="ghost" onClick={onDelete} title="删除这个候选节点">
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function NodeCard({ node, onFocus, onDelete }: { node: KnowledgeNode; onFocus: () => void; onDelete: () => void }) {
  const relatedPapers = (node.papers ?? []).map((item) => item.paper).filter(Boolean);
  const relatedExcerpts = (node.excerpts ?? []).map((item) => item.excerpt).filter(Boolean);
  const neighborNodes = uniqueEdgeNodes([
    ...(node.outgoingEdges ?? []).map((edge) => ({ ...edge.targetNode, relationType: edge.relationType, description: edge.description })),
    ...(node.incomingEdges ?? []).map((edge) => ({ ...edge.sourceNode, relationType: edge.relationType, description: edge.description })),
  ]);
  const maturity = buildNodeNetworkStrength(node, relatedPapers, relatedExcerpts, neighborNodes);
  const systemSummary = buildNodeSystemSummary(node, maturity, neighborNodes);
  const userNote = node.userNote && !/^系统整理状态：/.test(node.userNote) ? node.userNote : "";
  const firstPaper = relatedPapers[0];
  return (
    <div id={`node-${node.id}`} className="scroll-mt-6 rounded-md border border-[#e4e7e2] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone={node.confirmedByUser ? "green" : "amber"}>{node.confirmedByUser ? "已点亮" : "待确认"}</Badge>
        <Badge>{nodeTypeLabel(node.type)}</Badge>
        <Badge tone={statusTone(node.status)}>{statusLabel(node.status)}</Badge>
      </div>
      <h2 className="text-lg font-semibold text-[#18212f]">{node.title}</h2>
      <p className="mt-2 text-sm leading-6 text-[#667085]">已确认这是可用知识点。先看文献数和摘录数，再决定补证据还是进入综述。</p>
      {node.description ? <p className="mt-2 line-clamp-3 text-sm leading-6 text-[#667085]">{node.description}</p> : null}
      <div className="mt-3 rounded-md border border-[#d7eee7] bg-[#f3fbf8] p-3 text-sm leading-6 text-[#315c59]">
        <span className="font-semibold">当前判断：</span>{systemSummary}
      </div>
      {userNote ? (
        <div className="mt-3 rounded-md bg-[#fafbf8] p-3 text-sm leading-6 text-[#344054]">
          <Lightbulb className="mr-1 inline h-4 w-4 text-[#b45309]" aria-hidden />
          {userNote}
        </div>
      ) : null}
      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs text-[#667085]">
        <MiniStat label="文献" value={node.paperCount} />
        <MiniStat label="摘录" value={node.evidenceCount} />
        <MiniStat label="网络" value={<GitBranch className="mx-auto h-5 w-5" aria-hidden />} />
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
        <button
          type="button"
          onClick={onFocus}
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]"
        >
          查看网络
        </button>
        {firstPaper ? (
          <Link href={`/reader?paperId=${firstPaper.id}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
            阅读支撑文献
          </Link>
        ) : null}
        <Link href={`/library?q=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#d9ded7] bg-[#fafbf8] px-3 py-2 text-sm font-semibold text-[#344054] hover:bg-[#eef6f3]">
          搜索更多文献
        </Link>
        <Link href={`/evidence?topic=${encodeURIComponent(node.title)}`} className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
          整理证据链
        </Link>
      </div>

      <details className="mt-4 rounded-md border border-[#e4e7e2] bg-[#fafbf8]">
        <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-[#344054]">查看支撑材料</summary>
        <div className="space-y-3 border-t border-[#e4e7e2] p-3">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#18212f]">
            <BookOpen className="h-4 w-4 text-[#0f766e]" aria-hidden />
            关联文献
          </div>
          {relatedPapers.length ? (
            <div className="space-y-2">
              {relatedPapers.slice(0, 3).map((paper) => (
                <div key={paper.id} className="flex items-start justify-between gap-3 text-sm leading-6">
                  <Link href={`/papers/${paper.id}`} className="min-w-0 flex-1 text-[#344054] hover:text-[#0f766e]">
                    <span className="line-clamp-2">{paper.title}</span>
                  </Link>
                  <Link href={`/reader?paperId=${paper.id}`} className="shrink-0 text-xs font-semibold text-[#0f766e] hover:underline">
                    阅读
                  </Link>
                </div>
              ))}
              {relatedPapers.length > 3 ? <div className="text-xs text-[#667085]">还有 {relatedPapers.length - 3} 篇文献与该节点相关。</div> : null}
            </div>
          ) : (
            <div className="text-sm leading-6 text-[#667085]">还没有关联文献。可以从下方“关联文献/摘录”补上支撑来源。</div>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#18212f]">
            <Link2 className="h-4 w-4 text-[#0f766e]" aria-hidden />
            可用摘录
          </div>
          {relatedExcerpts.length ? (
            <div className="space-y-2 text-sm leading-6 text-[#344054]">
              {relatedExcerpts.slice(0, 2).map((excerpt) => (
                <blockquote key={excerpt.id} className="border-l-2 border-[#0f766e] pl-3">
                  <span className="line-clamp-3">{excerpt.content}</span>
                  <span className="mt-1 block text-xs text-[#667085]">{excerpt.paper?.title}</span>
                </blockquote>
              ))}
            </div>
          ) : (
            <div className="text-sm leading-6 text-[#667085]">还没有摘录证据。建议打开关联文献，选中关键句后保存为摘录并关联到该节点。</div>
          )}
        </div>
        </div>
      </details>

      <div className="mt-4">
        <div className="mb-1 flex justify-between text-xs text-[#667085]">
          <span>可追溯成熟度</span>
          <span>{maturity.score}%</span>
        </div>
        <div className="h-2 rounded-full bg-[#e4e7e2]">
          <div className="h-2 rounded-full bg-[#0f766e]" style={{ width: `${maturity.score}%` }} />
        </div>
        <p className="mt-2 text-xs leading-5 text-[#667085]">{maturity.explanation}</p>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-[#98a2b3]">
        <span>最近更新：{new Date(node.updatedAt).toLocaleString()}</span>
        <Button variant="ghost" onClick={onDelete} title="删除这个知识节点">
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function SuggestionCard({ node, onConfirm }: { node: SuggestedNode; onConfirm: () => void }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-[#18212f]">{node.title}</div>
          <div className="mt-1 text-xs text-[#667085]">{node.reason}</div>
          {node.confidence ? <div className="mt-1 text-xs text-[#98a2b3]">置信度：{Math.round(node.confidence * 100)}%</div> : null}
        </div>
        <Button variant="secondary" onClick={onConfirm}>
          确认
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: "amber" | "green" | "violet" | "neutral" }) {
  return (
    <Panel className="p-4">
      <div className="text-2xl font-semibold text-[#18212f]">{value}</div>
      <div className="mt-2">
        <Badge tone={tone}>{label}</Badge>
      </div>
    </Panel>
  );
}

function MiniStat({ label, value }: { label: string; value: number | ReactNode }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-2">
      <div className="text-lg font-semibold text-[#18212f]">{value}</div>
      {label}
    </div>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("复制失败，可以手动复制这段内容：", text);
  }
}

function readerNodeHref(paperId?: string | null, query?: string | null, pageNumber?: number | null) {
  if (!paperId) return "/library";
  const cleaned = cleanNodeMaterialText(query, 80);
  const params = new URLSearchParams({ paperId });
  if (pageNumber) params.set("page", String(pageNumber));
  if (cleaned) params.set("q", cleaned);
  return `/reader?${params.toString()}`;
}

function cleanNodeMaterialText(value?: string | null, max = 180) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function graphNodeClass(type: string) {
  if (type === "theory" || type === "concept") return "border-[#b9d6ff] bg-[#eef5ff] text-[#1d4f91]";
  if (type === "method" || type === "data") return "border-[#c7dfc9] bg-[#f0f8ef] text-[#2f6b35]";
  if (type === "variable" || type === "finding") return "border-[#f1d29b] bg-[#fff8e8] text-[#8a5a10]";
  if (type === "gap" || type === "debate") return "border-[#f3b7b2] bg-[#fff4f2] text-[#a43d33]";
  return "border-[#bfe8d8] bg-[#eef8f5] text-[#0f766e]";
}

function nodeTypeLabel(type: string) {
  return nodeTypes.find(([value]) => value === type)?.[1] ?? type;
}

function clusterTypeLabel(type: string) {
  return (
    {
      topic: "主题簇",
      theory: "理论簇",
      method: "方法簇",
      variable: "变量簇",
      gap: "空白簇",
    }[type] ?? type
  );
}

function routeTypeLabel(type: ResearchWritingRoute["type"]) {
  return (
    {
      review: "综述型",
      empirical: "实证型",
      theory: "理论型",
      data: "数据型",
    }[type] ?? "研究路径"
  );
}

function statusLabel(status: string) {
  return (
    {
      draft: "草稿",
      suggested: "AI 建议",
      lit: "已点亮",
      appeared: "已出现",
      frequent: "高频节点",
      completed: "整理完成",
    }[status] ?? status
  );
}

function statusTone(status: string): "neutral" | "green" | "amber" | "red" | "violet" {
  if (status === "completed") return "green";
  if (status === "frequent") return "violet";
  if (status === "appeared" || status === "lit") return "amber";
  return "neutral";
}

function isDisplayableKnowledgeNode(node: KnowledgeNode) {
  return assessKnowledgeNodeQuality(node).displayable;
}

function isDisplayableKnowledgeTitle(value?: string | null, type = "") {
  if (!assessKnowledgeNodeQuality({ title: value, type }).displayable) return false;
  const rawTitle = String(value || "").replace(/\s+/g, "").trim();
  if (/^(?:19|20)\d{2}[A-Za-z]/.test(rawTitle)) return false;
  const title = normalizeKnowledgeTitleForDisplay(value);
  if (!title) return false;
  if (title.length < 2 || title.length > 58) return false;
  if (isLikelyBadEncoding(title)) return false;
  if (badKnowledgeTitlePatterns.some((pattern) => pattern.test(title))) return false;

  const compact = title.replace(/\s/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  if (letters < 2) return false;
  if (digits / Math.max(compact.length, 1) > 0.24) return false;

  const isLongSentence = title.length > 28 && /[，。；：“”"']|指出|近年来|基于|本文|研究发现|结果表明/.test(title);
  if (isLongSentence) return false;
  if (type === "variable" && /^(变量|指标|核心变量|变量，而是)$/i.test(title)) return false;
  if (type === "topic" && /^(研究|论文|文章|综述|分析|Study\s*&\s*Exploration)$/i.test(title)) return false;
  return true;
}

function normalizeKnowledgeTitleForDisplay(value?: string | null) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[\d\s.,;:：()[\]【】]+/, "")
    .replace(/[\s.,;:：()[\]【】]+$/, "")
    .trim();
}

function isLikelyBadEncoding(value: string) {
  if (/[\uFFFD锟�]/.test(value)) return true;
  if (/(?:Ã|Â|â|å|æ|ç){2,}/i.test(value)) return true;
  return false;
}

const badKnowledgeTitlePatterns = [
  /大学|学院|研究所|研究中心|实验室|课题组|作者简介|通讯作者|基金项目/,
  /学报|电子政务|经济纵横|管理世界|中国农村经济|Study\s*&\s*Exploration|Journal\s+homepage|ScienceDirect/i,
  /第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.?\s*\d+|No\.?\s*\d+|ISSN|CN\s*\d+/i,
  /摘要|关键词|中图分类号|文献标识码|文章编号|参考文献|References|Abstract|Keywords/i,
  /感谢|致谢|鸣谢|问卷设计|数据收集|作者贡献|基金资助|Acknowledg|funding|author contributions?/i,
  /指标分组|指标体系|根据变量线索生成|根据标题\/摘要生成|未识别|待识别|文本质量不足/,
  /these missing data|not included in this|2006Fafchamps|变量，而是/i,
];
