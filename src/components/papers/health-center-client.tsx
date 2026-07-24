"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, BookOpen, CheckCircle2, FileText, GitBranch, Network, RefreshCw, ShieldCheck, Wrench } from "lucide-react";
import { Badge, Button, PageHeader, Panel, PanelHeader, ProgressMeter } from "@/components/ui";
import { refreshBackgroundTasks, startBackgroundTask } from "@/lib/background-task-client";
import type { PaperHealthCheck, PaperHealthReport, ResearchWorkspaceReport, Tone } from "@/lib/research-intelligence";

type PaperSummary = {
  id?: string | null;
  title?: string | null;
  journal?: string | null;
  year?: number | string | null;
  updatedAt?: string | Date | null;
  authorNames?: string[];
};

type HealthItem = {
  paper: PaperSummary;
  health: PaperHealthReport;
  failedChecks: PaperHealthCheck[];
  primaryFailure: string;
};

type FailedCheckCount = {
  id: string;
  label: string;
  count: number;
  action: string;
};

type RegressionCheck = {
  id: string;
  label: string;
  description: string;
  passed: number;
  total: number;
  passRate: number;
  ok: boolean;
};

type HealthResponse = {
  summary: {
    total: number;
    averageScore: number;
    rawAverageScore?: number;
    targetScore: number;
    usableScore: number;
    ready: number;
    usable: number;
    excellent: number;
    needsPolish: number;
    needsRepair: number;
    critical: number;
    canEnterMatrix: number;
    canEnterEvidence: number;
    canEnterKnowledgeNetwork: number;
    failedCheckCounts: FailedCheckCount[];
    regression: RegressionCheck[];
    workspaceReport: ResearchWorkspaceReport;
  };
  items: HealthItem[];
};

type RepairResponse = {
  repairedCount: number;
  results: Array<{
    paperId: string;
    title: string;
    scoreBefore: number;
    scoreAfter?: number;
    fixed: string[];
    warnings: string[];
  }>;
  reviewReminder: string;
};

type CleanupResponse = {
  applied: boolean;
  summary: {
    total: number;
    paperFields: number;
    tags: number;
    knowledgeNodes: number;
    aiSuggestions: number;
  };
  issues: Array<{
    type: "paper_field" | "tag" | "knowledge_node" | "ai_suggestion";
    id: string;
    label: string;
    reason: string;
    action: "clear_field" | "delete" | "reject";
    field?: string;
  }>;
  reviewReminder: string;
};

type RebuildKeyInfoResponse = {
  processed: number;
  rebuilt: number;
  skipped: number;
  nextOffset: number | null;
  results: Array<{
    paperId: string;
    title: string;
    status: "rebuilt" | "skipped";
    reason: string;
    extractionId?: string;
  }>;
  reviewReminder: string;
};

type TaskMetricsResponse = {
  summary: {
    runCount: number;
    operationalRunCount: number;
    completeTaskSuccessRate: number;
    recentRunCount: number;
    recentTaskSuccessRate: number;
    currentVersionRunCount: number;
    currentVersionTaskSuccessRate: number;
    currentVersion: {
      taskType: string;
      provider: string;
      model: string;
      skillName: string;
      skillVersion: string;
      promptVersion: string;
    } | null;
    currentVersionsByTask: Array<{
      taskType: string;
      runCount: number;
      successRate: number;
      provider: string;
      model: string;
      skillName: string;
      skillVersion: string;
      promptVersion: string;
      workflowVersion: string;
      unitCostMicros: number | null;
      averageDurationMs: number | null;
      lastRunAt: string | null;
    }>;
    itemSuccessRate: number;
    humanReviewedItems: number;
    humanCorrections: number;
    humanCorrectionRate: number | null;
    totalTokens: number;
    totalCostMicros: number;
    unitTaskCostMicros: number | null;
    averageDurationMs: number | null;
    byTask: Array<{ taskType: string; runCount: number; successRate: number; correctionRate: number | null; unitCostMicros: number | null }>;
  };
  versions: Array<{
    skillName: string;
    skillVersion: string;
    workflowVersion: string;
    promptVersion: string;
    provider: string;
    model: string;
    lastRunAt: string;
  }>;
  pricing: { configured: boolean; currency: string; reminder: string };
  privacy: string;
};

export function HealthCenterClient() {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [taskMetrics, setTaskMetrics] = useState<TaskMetricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const repairing = false;
  const [cleaning, setCleaning] = useState(false);
  const [deepAi, setDeepAi] = useState(true);
  const [showReady, setShowReady] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const repairResult: RepairResponse | null = null;
  const [cleanupResult, setCleanupResult] = useState<CleanupResponse | null>(null);
  const [rebuildingKeyInfo, setRebuildingKeyInfo] = useState(false);
  const [rebuildResult, setRebuildResult] = useState<RebuildKeyInfoResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadHealth();
  }, []);

  const qualityTarget = data?.summary.targetScore ?? 95;
  const repairQueue = useMemo(() => data?.items.filter((item) => item.health.score < qualityTarget) ?? [], [data, qualityTarget]);
  const autoRepairQueue = useMemo(() => repairQueue.filter(canAutoRepairItem), [repairQueue]);
  const visibleItems = showReady ? data?.items ?? [] : repairQueue;
  const nextHealthTask = repairQueue[0] ?? null;
  const selectedCount = selectedIds.size;

  async function loadHealth() {
    setLoading(true);
    setError(null);
    try {
      const [response, metricsResponse] = await Promise.all([
        fetch("/api/research/health", { cache: "no-store" }),
        fetch("/api/metrics/research?days=30", { cache: "no-store" }),
      ]);
      if (!response.ok) throw new Error("体检数据读取失败");
      const nextData = (await response.json()) as HealthResponse;
      setData(nextData);
      if (metricsResponse.ok) setTaskMetrics((await metricsResponse.json()) as TaskMetricsResponse);
      setSelectedIds((current) => new Set([...current].filter((id) => nextData.items.some((item) => item.paper.id === id))));
    } catch (err) {
      setError(err instanceof Error ? err.message : "体检中心暂时不可用");
    } finally {
      setLoading(false);
    }
  }

  async function runRepair(mode: "selected" | "lowScore") {
    if (!data || repairing || cleaning) return;
    const sourceItems =
      mode === "selected"
        ? data.items.filter((item) => item.paper.id && selectedIds.has(item.paper.id))
        : autoRepairQueue.slice(0, deepAi ? 5 : 12);
    const repairableItems = sourceItems.filter(canAutoRepairItem);
    const firstPaperId = repairableItems.find((item) => item.paper.id)?.paper.id;
    if (!firstPaperId) {
      setError(mode === "selected" ? "选中的文献主要需要人工阅读确认，不能由自动修复代替。请点击“阅读核对”。" : "当前低于 95 分的主要原因是待人工确认；请进入阅读页核对后标记已读。");
      return;
    }

    setError("已切换为逐篇修复流程：先打开最需要处理的文献，生成/采用建议并保存检查。批量自动修复暂时关闭，避免长任务卡住工作台。");
    window.location.href = `/papers/${firstPaperId}#metadata-review`;
  }

  async function runCleanup(apply: boolean) {
    if (cleaning) return;
    setCleaning(true);
    setError(null);
    try {
      const response = await fetch("/api/research/cleanup", {
        method: apply ? "POST" : "GET",
        headers: apply ? { "Content-Type": "application/json" } : undefined,
        body: apply ? JSON.stringify({ apply: true }) : undefined,
      });
      if (!response.ok) throw new Error(apply ? "清理低质候选失败" : "扫描低质候选失败");
      const result = (await response.json()) as CleanupResponse;
      setCleanupResult(result);
      if (apply) await loadHealth();
    } catch (err) {
      setError(err instanceof Error ? err.message : "坏数据清理暂时不可用，请稍后重试。");
    } finally {
      setCleaning(false);
    }
  }

  async function runRebuildKeyInfo(mode: "selected" | "lowScore") {
    if (!data || rebuildingKeyInfo || cleaning) return;
    const sourceItems =
      mode === "selected"
        ? data.items.filter((item) => item.paper.id && selectedIds.has(item.paper.id))
        : autoRepairQueue.slice(0, deepAi ? 5 : 10);
    const paperIds = sourceItems.map((item) => item.paper.id).filter((id): id is string => Boolean(id));
    if (!paperIds.length) {
      setError(mode === "selected" ? "请先选中需要重建 AI 精读卡片的文献。" : "当前没有适合批量重建精读的文献。");
      return;
    }

    setRebuildingKeyInfo(true);
    setError(null);
    try {
      const backgroundTaskId = await startBackgroundTask({
        kind: "ai_analysis",
        title: `重建 ${paperIds.length} 篇 AI 精读候选`,
        totalItems: paperIds.length,
        resultUrl: "/health",
      });
      const response = await fetch("/api/research/rebuild-key-info", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(backgroundTaskId ? { "x-background-task-id": backgroundTaskId } : {}),
        },
        body: JSON.stringify({ paperIds, clearOld: true, limit: paperIds.length }),
      });
      const result = (await response.json()) as RebuildKeyInfoResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || "重建 AI 精读候选失败。");
      setRebuildResult(result);
      await loadHealth();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重建 AI 精读候选失败，请稍后重试。");
    } finally {
      setRebuildingKeyInfo(false);
      refreshBackgroundTasks();
    }
  }

  function toggleSelected(id?: string | null) {
    if (!id) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectVisibleRepairItems() {
    setSelectedIds(new Set(visibleItems.filter((item) => item.paper.id && item.health.score < qualityTarget).map((item) => String(item.paper.id))));
  }

  function openNextHealthTask() {
    if (!nextHealthTask) return;
    window.location.href = primaryHealthRepairTarget(nextHealthTask).href;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="质量控制"
        title="文献体检"
        description="集中修复乱码、题录缺失、精读不稳和证据不足，只把必须判断的内容留给你。"
        actions={
          <>
            <Button onClick={openNextHealthTask} disabled={repairing || !nextHealthTask}>
              <Wrench className="h-4 w-4" aria-hidden />
              处理下一篇
            </Button>
            <details className="group relative">
              <summary className="lw-button lw-button-secondary cursor-pointer">批量工具</summary>
              <div className="absolute right-0 top-12 z-30 w-72 space-y-1 rounded-[7px] border border-[var(--line)] bg-white p-2 shadow-[var(--shadow-md)]">
                <label className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]"><input type="checkbox" checked={deepAi} onChange={(event) => setDeepAi(event.target.checked)} />真实 AI 精读补全（最多 5 篇）</label>
                <button type="button" onClick={() => void loadHealth()} disabled={loading || repairing} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]"><RefreshCw className="h-4 w-4" aria-hidden />刷新体检</button>
                <button type="button" onClick={() => void runCleanup(false)} disabled={cleaning} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]"><ShieldCheck className="h-4 w-4" aria-hidden />扫描坏数据</button>
                <button type="button" onClick={() => void runRebuildKeyInfo("lowScore")} disabled={rebuildingKeyInfo || cleaning || !autoRepairQueue.length} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]"><RefreshCw className={`h-4 w-4 ${rebuildingKeyInfo ? "animate-spin" : ""}`} aria-hidden />重建一批精读</button>
              </div>
            </details>
          </>
        }
      />

      {error ? (
        <div className="rounded-md border border-[#fed7aa] bg-[#fff7ed] px-4 py-3 text-sm text-[#9a3412]">
          <AlertTriangle className="mr-2 inline h-4 w-4" aria-hidden />
          {error}
        </div>
      ) : null}

      {loading && !data ? <LoadingState /> : null}
      {!loading && data?.summary.total === 0 ? <EmptyState /> : null}
      {data?.summary.total ? (
        <>
          <NextHealthTaskPanel item={nextHealthTask} summary={data.summary} />
          <CleanupResultPanel result={cleanupResult} cleaning={cleaning} onApply={() => void runCleanup(true)} onPreview={() => void runCleanup(false)} />
          <RebuildKeyInfoResultPanel result={rebuildResult} />
          <RepairResultPanel result={repairResult} />
          <details className="group border-t border-[var(--line)] pt-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md px-1 py-2 text-sm font-semibold text-[var(--foreground)]">
              <span>查看全库质量报告与批量队列</span>
              <Badge tone={repairQueue.length ? "amber" : "green"}>{repairQueue.length ? `${repairQueue.length} 篇待处理` : "全部通过"}</Badge>
            </summary>
            <div className="mt-4 space-y-5">
              <SummaryBoard data={data} />
              <TaskMetricsPanel data={taskMetrics} />
              <WorkflowGuidePanel data={data} />
              <RegressionPanel checks={data.summary.regression} />
              <RepairQueuePanel
                items={visibleItems}
                repairQueueCount={repairQueue.length}
                qualityTarget={qualityTarget}
                showReady={showReady}
                setShowReady={setShowReady}
                selectedIds={selectedIds}
                selectedCount={selectedCount}
                repairing={repairing}
                rebuildingKeyInfo={rebuildingKeyInfo}
                onSelectVisible={selectVisibleRepairItems}
                onToggle={toggleSelected}
                onRepairSelected={() => void runRepair("selected")}
                onRebuildSelected={() => void runRebuildKeyInfo("selected")}
              />
            </div>
          </details>
        </>
      ) : null}
    </div>
  );
}

function NextHealthTaskPanel({ item, summary }: { item: HealthItem | null; summary: HealthResponse["summary"] }) {
  if (!item) {
    return (
      <Panel className="border-[#b7e2d4] bg-[#f2fbf7] p-5">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 text-[#0f766e]" aria-hidden />
          <div>
            <h2 className="font-semibold text-[#18212f]">当前没有必须修复的文献</h2>
            <p className="mt-1 text-sm leading-6 text-[#667085]">可以进入阅读、证据链或综述矩阵；正式写作前仍需核对原文和引用。</p>
          </div>
        </div>
      </Panel>
    );
  }
  const paperId = String(item.paper.id ?? "");
  const target = primaryHealthRepairTarget(item);
  const firstFailed = item.failedChecks[0];
  const explanation = firstFailed ? explainFailedCheck(firstFailed) : null;
  return (
    <Panel className="overflow-hidden">
      <div className="border-b border-[var(--line)] bg-[var(--panel-subtle)] px-5 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="amber">现在只处理这一篇</Badge>
              <Badge tone={scoreTone(item.health.score)}>{item.health.score} 分</Badge>
              {firstFailed ? <Badge tone="amber">{firstFailed.label}</Badge> : null}
            </div>
            <h2 className="mt-2 text-lg font-semibold leading-7 text-[#18212f]">{item.paper.title || "题名待识别"}</h2>
            <p className="mt-1 text-sm leading-6 text-[#667085]">全库严格完成度 {summary.averageScore}%；当前先解决最影响引用、精读或综述的一项，不需要浏览整张问题清单。</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href={target.href} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              {target.label}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            {paperId && !target.href.startsWith("/reader") ? (
              <Link href={`/reader?paperId=${paperId}`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[var(--line-strong)] bg-white px-4 py-2 text-sm font-semibold text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]">
                先阅读
              </Link>
            ) : null}
          </div>
        </div>
      </div>
      <div className="grid gap-3 p-5 md:grid-cols-3">
        <div>
          <div className="text-xs font-semibold text-[#667085]">当前问题</div>
          <p className="mt-1 text-sm leading-6 text-[#344054]">{firstFailed?.detail || item.health.summary}</p>
        </div>
        <div>
          <div className="text-xs font-semibold text-[#667085]">为什么先做</div>
          <p className="mt-1 text-sm leading-6 text-[#344054]">{explanation?.problem || "这一步会直接影响后续矩阵、证据链或引用质量。"}</p>
        </div>
        <div>
          <div className="text-xs font-semibold text-[#667085]">完成后</div>
          <p className="mt-1 text-sm leading-6 text-[#344054]">{explanation?.after || "处理后刷新体检，系统会自动给出下一项。"}</p>
        </div>
      </div>
      <div className="border-t border-[var(--line)] px-5 py-3">
        <ProgressMeter value={item.health.score} label="这篇文献的完成度" tone={item.health.tone} compact detail={`距离精品目标还差 ${Math.max(0, summary.targetScore - item.health.score)} 分。`} />
      </div>
    </Panel>
  );
}

function canAutoRepairItem(item: HealthItem) {
  return item.failedChecks.some((check) => check.id !== "reviewed");
}

function TaskMetricsPanel({ data }: { data: TaskMetricsResponse | null }) {
  if (!data) {
    return (
      <Panel>
        <PanelHeader title="任务质量与成本" />
        <div className="p-4 text-sm leading-6 text-[#667085]">还没有可统计的任务运行记录。下一次 AI 精读、翻译或综述完成后会自动开始计量。</div>
      </Panel>
    );
  }

  const unitCost = data.summary.unitTaskCostMicros === null
    ? "待计价"
    : `${data.pricing.currency} ${(data.summary.unitTaskCostMicros / 1_000_000).toFixed(4)}`;
  const primaryCurrentVersion =
    data.summary.currentVersionsByTask.find((item) => item.taskType === "top_journal_literature_review") ??
    data.summary.currentVersionsByTask[0] ??
    null;
  const currentVersionSuccessRate = primaryCurrentVersion?.successRate ?? data.summary.currentVersionTaskSuccessRate;
  const currentVersionRunCount = primaryCurrentVersion?.runCount ?? data.summary.currentVersionRunCount;
  const currentVersionLabel = primaryCurrentVersion ? taskTypeLabel(primaryCurrentVersion.taskType) : "最近任务";
  return (
    <Panel>
      <PanelHeader title="任务质量与成本" action={<Badge>{data.summary.runCount} 次运行</Badge>} />
      <div className="grid gap-4 p-4 lg:grid-cols-3">
        <ProgressMeter
          value={currentVersionSuccessRate}
          label={`${currentVersionLabel}当前版本成功率`}
          tone={currentVersionSuccessRate >= 90 ? "green" : currentVersionSuccessRate >= 70 ? "amber" : "red"}
          detail={`当前版本 ${currentVersionRunCount} 次；全部历史任务为 ${data.summary.completeTaskSuccessRate}%。失败记录会保留，不会被新成功任务覆盖。`}
        />
        <ProgressMeter
          value={data.summary.itemSuccessRate}
          label="处理项目成功率"
          tone={data.summary.itemSuccessRate >= 90 ? "green" : data.summary.itemSuccessRate >= 70 ? "amber" : "red"}
          detail="按成功处理的文献、卡片或输出项目计算。"
        />
        {data.summary.humanReviewedItems > 0 ? (
          <ProgressMeter
            value={Math.max(0, 100 - (data.summary.humanCorrectionRate ?? 0))}
            label="首次结果无需改正率"
            tone={(data.summary.humanCorrectionRate ?? 0) <= 10 ? "green" : (data.summary.humanCorrectionRate ?? 0) <= 30 ? "amber" : "red"}
            detail={`已审核 ${data.summary.humanReviewedItems} 项，其中 ${data.summary.humanCorrections} 项被人工改正；纠错率 ${data.summary.humanCorrectionRate}%。`}
          />
        ) : (
          <div className="border-l-2 border-[#e4c66a] pl-3">
            <div className="text-sm font-semibold text-[#18212f]">人工纠错率：待建立样本</div>
            <p className="mt-1 text-sm leading-6 text-[#667085]">新版本还没有真实的“采用或修改”记录，系统不会把空样本显示成 100 分。</p>
          </div>
        )}
      </div>
      <div className="grid gap-3 border-t border-[#e4e7e2] px-4 py-3 sm:grid-cols-3">
        <div><div className="text-xs text-[#667085]">单位成功任务成本</div><div className="mt-1 text-base font-semibold text-[#18212f]">{unitCost}</div></div>
        <div><div className="text-xs text-[#667085]">近 30 天 Token</div><div className="mt-1 text-base font-semibold text-[#18212f]">{data.summary.totalTokens.toLocaleString("zh-CN")}</div></div>
        <div><div className="text-xs text-[#667085]">平均耗时</div><div className="mt-1 text-base font-semibold text-[#18212f]">{data.summary.averageDurationMs ? `${(data.summary.averageDurationMs / 1000).toFixed(1)} 秒` : "暂无"}</div></div>
      </div>
      <details className="border-t border-[#e4e7e2] px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold text-[#0f766e]">查看模型、Skill 与工作流版本</summary>
        {data.summary.currentVersionsByTask.length ? (
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {data.summary.currentVersionsByTask.map((item) => (
              <div key={`${item.taskType}-${item.skillVersion}-${item.promptVersion}`} className="rounded-md border border-[#e4e7e2] bg-[#fafbf9] p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-[#18212f]">{taskTypeLabel(item.taskType)}</span>
                  <Badge>{item.successRate}% · {item.runCount} 次</Badge>
                </div>
                <p className="mt-2 text-xs leading-5 text-[#667085]">
                  {item.provider} · {item.model || "未记录模型"} · {item.skillName} {item.skillVersion} · 提示版本 {item.promptVersion}
                </p>
              </div>
            ))}
          </div>
        ) : null}
        <div className="mt-3 divide-y divide-[#e4e7e2]">
          {data.versions.length ? data.versions.slice(0, 12).map((version) => (
            <div key={`${version.skillName}-${version.skillVersion}-${version.model}`} className="grid gap-1 py-2 lg:grid-cols-[1.3fr_0.8fr_1fr_1.2fr]">
              <span className="font-semibold text-[#18212f]">{version.skillName} {version.skillVersion}</span>
              <span>{version.provider} · {version.model}</span>
              <span>提示版本 {version.promptVersion}</span>
              <span>工作流 {version.workflowVersion}</span>
            </div>
          )) : <div className="py-2 text-[#667085]">尚无版本记录。</div>}
        </div>
        <p className="mt-3 text-xs leading-5 text-[#667085]">{data.pricing.reminder} {data.privacy}</p>
      </details>
    </Panel>
  );
}

function WorkflowGuidePanel({ data }: { data: HealthResponse }) {
  const { summary } = data;
  const failed = (id: string) => summary.failedCheckCounts.find((item) => item.id === id)?.count ?? 0;
  const metadataGap = ["title", "authors", "journal", "year", "abstract"].reduce((sum, id) => sum + failed(id), 0);
  const textGap = failed("text");
  const keyInfoGap = failed("keyInfo");
  const reviewedGap = failed("reviewed");
  const evidenceGap = failed("evidence");
  const knowledgeGap = failed("knowledge");
  const matrixGap = Math.max(0, summary.total - summary.canEnterMatrix);
  const stages = [
    {
      title: "1. 先让文献可引用",
      purpose: "解决题名、作者、期刊、年份和摘要问题，避免后面矩阵和引用一起出错。",
      count: metadataGap,
      href: "/health#repair-queue",
      action: metadataGap ? `处理 ${metadataGap} 个基础信息缺口` : "基础信息已基本通过",
      icon: <FileText className="h-4 w-4" aria-hidden />,
    },
    {
      title: "2. 再让正文可阅读",
      purpose: "处理 OCR、表格混入、乱码和断段，让用户能真的读下去并保存证据。",
      count: textGap,
      href: "/health#repair-queue",
      action: textGap ? `处理 ${textGap} 篇正文问题` : "可读文本已基本通过",
      icon: <BookOpen className="h-4 w-4" aria-hidden />,
    },
    {
      title: "3. 形成导师式精读卡",
      purpose: "把原文证据、AI 概括、中文解释和可写入位置分开，不再把原文截图当建议。",
      count: keyInfoGap,
      href: "/health#repair-queue",
      action: keyInfoGap ? `确认 ${keyInfoGap} 篇精读建议` : "关键字段已基本通过",
      icon: <ShieldCheck className="h-4 w-4" aria-hidden />,
    },
    {
      title: "4. 人工确认核心文献",
      purpose: "自动解析只能做初筛。挑核心文献进入阅读页，核对摘要、结论和关键证据，再标记为已读。",
      count: reviewedGap,
      href: "/health#repair-queue",
      action: reviewedGap ? `确认 ${reviewedGap} 篇自动解析结果` : "人工确认已基本通过",
      icon: <CheckCircle2 className="h-4 w-4" aria-hidden />,
    },
    {
      title: "5. 补证据链",
      purpose: "把观点绑定到原文句子和来源文献，保证综述素材能回到原文核对。",
      count: evidenceGap,
      href: "/evidence",
      action: evidenceGap ? `给 ${evidenceGap} 篇补原文证据` : "证据链已基本通过",
      icon: <GitBranch className="h-4 w-4" aria-hidden />,
    },
    {
      title: "6. 进入知识网络和矩阵",
      purpose: "把主题、理论、方法、变量、结论和空白连成网络，再进入综述矩阵。",
      count: Math.max(knowledgeGap, matrixGap),
      href: "/knowledge",
      action: knowledgeGap ? `连接 ${knowledgeGap} 篇到知识网络` : matrixGap ? `还有 ${matrixGap} 篇暂不适合进矩阵` : "可以推进综述矩阵",
      icon: <Network className="h-4 w-4" aria-hidden />,
    },
  ];
  const current = stages.find((stage) => stage.count > 0) ?? stages[stages.length - 1];

  return (
    <Panel id="workflow-guide">
      <PanelHeader title="按这条路线把文献推进到精品档" action={<Badge tone={summary.averageScore >= summary.targetScore ? "green" : "amber"}>当前平均 {summary.averageScore} 分</Badge>} />
      <div className="space-y-4 p-4">
        <div className="border-l-[3px] border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3">
          <div className="mb-1 text-sm font-semibold text-[#0f766e]">现在优先做：{current.title}</div>
          <p className="text-sm leading-6 text-[#475467]">
            {current.purpose} 下一步点击：{current.action}。处理完回到这里刷新体检。
          </p>
        </div>
        <div className="grid gap-x-4 md:grid-cols-2 xl:grid-cols-3">
          {stages.map((stage) => {
            const done = stage.count === 0;
            return (
              <Link
                key={stage.title}
                href={stage.href}
                className="block border-t border-[var(--line)] py-4 transition hover:bg-[var(--panel-subtle)]"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${done ? "border-[#b7e2d4] bg-[#eaf7f2] text-[var(--accent)]" : "border-[#f0d698] bg-[var(--warning-soft)] text-[var(--warning)]"}`}>{stage.icon}</span>
                  <Badge tone={done ? "green" : "amber"}>{done ? "通过" : `${stage.count} 项`}</Badge>
                </div>
                <div className="font-semibold text-[#18212f]">{stage.title}</div>
                <p className="mt-2 line-clamp-3 text-xs leading-5 text-[#667085]">{stage.purpose}</p>
                <div className="mt-3 text-sm font-medium text-[#0f766e]">{stage.action}</div>
              </Link>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}

function SummaryBoard({ data }: { data: HealthResponse }) {
  const { summary } = data;
  const citationGapCount = summary.failedCheckCounts
    .filter((item) => item.id === "journal" || item.id === "year")
    .reduce((sum, item) => sum + item.count, 0);
  const cards = [
    { label: "全库精品度", value: `${summary.averageScore}`, suffix: `目标 ${summary.targetScore}`, tone: scoreTone(summary.averageScore), progress: summary.averageScore, detail: "这个分数受人工精读确认强约束。自动解析再完整，也不会直接算成精品库。" },
    { label: "字段完整度", value: `${summary.rawAverageScore ?? summary.averageScore}`, suffix: "自动解析", tone: scoreTone(summary.rawAverageScore ?? summary.averageScore), progress: summary.rawAverageScore ?? summary.averageScore, detail: "只看题录、正文、精读字段、证据和知识节点是否齐全；它不代表已经能直接写论文。" },
    { label: "精品文献", value: `${summary.excellent}`, suffix: "篇", tone: summary.excellent ? "green" : "amber", detail: `达到 ${summary.targetScore} 分，基础信息、正文、关键字段、证据和知识网络均可交付。` },
    { label: "引用前待补", value: `${citationGapCount}`, suffix: "项", tone: citationGapCount ? "amber" : "green", detail: "只统计期刊、年份等引用元数据缺口；不影响阅读、精读、证据链和知识网络使用。" },
  ] as const;

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <Panel key={card.label} className="p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="text-sm font-medium text-[#667085]">{card.label}</div>
            <Badge tone={card.tone as Tone}>{card.suffix}</Badge>
          </div>
          <div className="text-3xl font-semibold text-[#18212f]">{card.value}</div>
          {"progress" in card ? <ProgressMeter value={card.progress} tone={card.tone as Tone} compact showValue={false} className="mt-3" /> : null}
          <p className="mt-3 line-clamp-3 text-sm leading-6 text-[#667085]">{card.detail}</p>
        </Panel>
      ))}
    </div>
  );
}

function RegressionPanel({ checks }: { checks: RegressionCheck[] }) {
  return (
    <Panel>
      <PanelHeader title="真实文献回归测试" action={<Badge tone={checks.every((item) => item.ok) ? "green" : "amber"}>{checks.filter((item) => item.ok).length}/{checks.length} 通过</Badge>} />
      <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
        {checks.map((check) => (
          <div key={check.id} className={`rounded-md border p-4 ${check.ok ? "border-[#b7e2d4] bg-[#f2fbf7]" : "border-[#fed7aa] bg-[#fffaf2]"}`}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#18212f]">
                {check.ok ? <CheckCircle2 className="h-4 w-4 text-[#0f766e]" aria-hidden /> : <AlertTriangle className="h-4 w-4 text-[#b45309]" aria-hidden />}
                {check.label}
              </div>
              <Badge tone={check.ok ? "green" : "amber"}>{check.passRate}%</Badge>
            </div>
            <p className="text-sm leading-6 text-[#667085]">{check.description}</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e4e7e2]">
              <div className={`h-full ${check.ok ? "bg-[#0f766e]" : "bg-[#d97706]"}`} style={{ width: `${check.passRate}%` }} />
            </div>
            <div className="mt-2 text-xs text-[#667085]">
              {check.passed}/{check.total} 篇通过
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function RepairResultPanel({ result }: { result: RepairResponse | null }) {
  if (!result) return null;
  return (
    <Panel className="border-[#b7e2d4] bg-[#f8fffc]">
      <PanelHeader title="刚刚的修复结果" action={<Badge tone="green">已处理 {result.repairedCount} 篇</Badge>} />
      <div className="space-y-3 p-4">
        <p className="text-sm leading-6 text-[#667085]">{result.reviewReminder}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {result.results.map((item) => (
            <div key={item.paperId} className="rounded-md border border-[#d9ded7] bg-white p-4">
              <div className="mb-2 flex items-start justify-between gap-3">
                <div className="font-semibold text-[#18212f]">{item.title}</div>
                <Badge tone={scoreTone(item.scoreAfter ?? item.scoreBefore)}>
                  {item.scoreBefore} → {item.scoreAfter ?? item.scoreBefore}
                </Badge>
              </div>
              <div className="text-sm leading-6 text-[#667085]">
                {item.fixed.length ? `已补：${item.fixed.join("、")}` : "没有可自动补齐的可靠字段。"}
              </div>
              {item.warnings.length ? <div className="mt-2 text-sm leading-6 text-[#9a3412]">提醒：{item.warnings.join("；")}</div> : null}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function RebuildKeyInfoResultPanel({ result }: { result: RebuildKeyInfoResponse | null }) {
  if (!result) return null;
  return (
    <Panel className="border-[#b7e2d4] bg-[#f8fffc]">
      <PanelHeader title="AI 精读候选已重建" action={<Badge tone="green">重建 {result.rebuilt} 篇 · 跳过 {result.skipped} 篇</Badge>} />
      <div className="space-y-4 p-4">
        <p className="text-sm leading-6 text-[#475467]">{result.reviewReminder}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {result.results.slice(0, 8).map((item) => (
            <div key={item.paperId} className={`rounded-md border bg-white p-4 ${item.status === "rebuilt" ? "border-[#b7e2d4]" : "border-[#fed7aa]"}`}>
              <div className="mb-2 flex items-start justify-between gap-3">
                <div className="font-semibold text-[#18212f]">{item.title}</div>
                <Badge tone={item.status === "rebuilt" ? "green" : "amber"}>{item.status === "rebuilt" ? "已重建" : "已跳过"}</Badge>
              </div>
              <p className="text-sm leading-6 text-[#667085]">{item.reason}</p>
              {item.status === "rebuilt" ? (
                <Link href={`/papers/${item.paperId}#key-info-review`} className="mt-3 inline-flex min-h-9 items-center justify-center rounded-md border border-[#0f766e] px-3 py-2 text-sm font-medium text-[#0f766e] hover:bg-[#eefaf5]">
                  去确认精读卡片
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function CleanupResultPanel({ result, cleaning, onApply, onPreview }: { result: CleanupResponse | null; cleaning: boolean; onApply: () => void; onPreview: () => void }) {
  if (!result) return null;
  const summary = result.summary;
  return (
    <Panel className={result.applied ? "border-[#b7e2d4] bg-[#f8fffc]" : "border-[#fedf89] bg-[#fffdf5]"}>
      <PanelHeader
        title={result.applied ? "低质候选清理完成" : "坏数据扫描结果"}
        action={
          <div className="flex flex-wrap gap-2">
            <Badge tone={summary.total ? "amber" : "green"}>{summary.total ? `发现 ${summary.total} 项` : "未发现明显问题"}</Badge>
            <Button variant="secondary" onClick={onPreview} disabled={cleaning}>
              重新扫描
            </Button>
            {!result.applied && summary.total ? (
              <Button onClick={onApply} disabled={cleaning}>
                执行清理
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="space-y-4 p-4">
        <p className="text-sm leading-6 text-[#667085]">{result.reviewReminder}</p>
        <div className="grid gap-3 md:grid-cols-4">
          <CleanupStat label="派生字段" value={summary.paperFields} />
          <CleanupStat label="标签" value={summary.tags} />
          <CleanupStat label="知识节点" value={summary.knowledgeNodes} />
          <CleanupStat label="AI 建议" value={summary.aiSuggestions} />
        </div>
        {result.issues.length ? (
          <div className="space-y-2">
            {result.issues.slice(0, 8).map((issue, index) => (
              <div key={`${issue.type}-${issue.id}-${issue.field ?? index}`} className="rounded-md border border-[#eadbb9] bg-white p-3 text-sm leading-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="amber">{issueTypeLabel(issue.type)}</Badge>
                  <span className="font-semibold text-[#18212f]">{issue.label}</span>
                </div>
                <p className="mt-1 text-[#667085]">{issue.reason}</p>
                <p className="mt-1 text-xs text-[#92400e]">
                  处理方式：{issue.action === "clear_field" ? "清空派生字段；涉及 KeyInfo 时同步失效对应版本" : issue.action === "reject" ? "拒绝 KeyInfo 草稿并同步关闭 AI 建议" : "删除未确认的低质候选"}
                </p>
              </div>
            ))}
            {result.issues.length > 8 ? <div className="text-xs text-[#667085]">其余 {result.issues.length - 8} 项已折叠，执行清理会按同样规则处理。</div> : null}
          </div>
        ) : (
          <div className="rounded-md border border-[#b7e2d4] bg-white p-4 text-sm leading-6 text-[#0f766e]">没有发现明显乱码、坏标签或未确认低质知识节点。下一步可以继续修复低分文献。</div>
        )}
      </div>
    </Panel>
  );
}

function CleanupStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-white p-3">
      <div className="text-xs text-[#667085]">{label}</div>
      <div className="mt-1 text-lg font-semibold text-[#18212f]">{value}</div>
    </div>
  );
}

function issueTypeLabel(type: CleanupResponse["issues"][number]["type"]) {
  const labels: Record<CleanupResponse["issues"][number]["type"], string> = {
    paper_field: "派生字段",
    tag: "标签",
    knowledge_node: "知识节点",
    ai_suggestion: "AI 建议",
  };
  return labels[type];
}

function RepairQueuePanel({
  items,
  repairQueueCount,
  qualityTarget,
  showReady,
  setShowReady,
  selectedIds,
  selectedCount,
  repairing,
  rebuildingKeyInfo,
  onSelectVisible,
  onToggle,
  onRepairSelected,
  onRebuildSelected,
}: {
  items: HealthItem[];
  repairQueueCount: number;
  qualityTarget: number;
  showReady: boolean;
  setShowReady: (value: boolean) => void;
  selectedIds: Set<string>;
  selectedCount: number;
  repairing: boolean;
  rebuildingKeyInfo: boolean;
  onSelectVisible: () => void;
  onToggle: (id?: string | null) => void;
  onRepairSelected: () => void;
  onRebuildSelected: () => void;
}) {
  return (
    <Panel id="repair-queue">
      <PanelHeader
        title="未达 95 分的文献"
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => setShowReady(!showReady)}>
              {showReady ? "只看待处理" : "显示全部"}
            </Button>
            <Button variant="secondary" onClick={onSelectVisible} disabled={!items.length}>
              全选待处理
            </Button>
            <Button variant="secondary" onClick={onRebuildSelected} disabled={rebuildingKeyInfo || selectedCount === 0}>
              {rebuildingKeyInfo ? "重建中" : `重建选中精读${selectedCount ? ` ${selectedCount}` : ""}`}
            </Button>
            <Button onClick={onRepairSelected} disabled={repairing || selectedCount === 0}>
              打开选中的第一篇 {selectedCount ? selectedCount : ""}
            </Button>
          </div>
        }
      />
      <div className="border-b border-[#e4e7e2] px-4 py-3 text-sm leading-6 text-[#667085]">
        当前有 {repairQueueCount} 篇低于 95 分精品目标。这里不是让用户自己找问题，而是按最短路径逐篇处理：右侧会告诉你“这一步解决什么、完成后去哪”。元数据、OCR、精读字段需要在详情页生成建议并保存检查；人工确认项需要点“阅读核对”，确认后再标记已读。
      </div>
      {repairing || rebuildingKeyInfo ? (
        <div className="border-b border-[var(--line)] bg-[var(--accent-soft)] px-4 py-3">
          <ProgressMeter
            indeterminate
            label={rebuildingKeyInfo ? "后台正在重建 AI 精读结果" : "正在打开并处理选中文献"}
            detail={rebuildingKeyInfo ? `正在重新检查 ${selectedCount} 篇文献的学术判断，完成后会刷新体检分。` : "任务完成后会重新计算文献完成度，并把仍需人工判断的项目保留在队列中。"}
          />
        </div>
      ) : null}
      <div className="divide-y divide-[#edf0ea]">
        {items.length ? (
          items.map((item) => <PaperHealthRow key={String(item.paper.id)} item={item} selected={Boolean(item.paper.id && selectedIds.has(item.paper.id))} qualityTarget={qualityTarget} onToggle={onToggle} />)
        ) : (
          <div className="p-8 text-center text-sm text-[#667085]">没有待处理文献。可以打开“显示全部”查看已通过文献。</div>
        )}
      </div>
    </Panel>
  );
}

function PaperHealthRow({ item, selected, qualityTarget, onToggle }: { item: HealthItem; selected: boolean; qualityTarget: number; onToggle: (id?: string | null) => void }) {
  const paperId = String(item.paper.id ?? "");
  const authors = item.paper.authorNames?.length ? item.paper.authorNames.join("、") : "作者待确认";
  const failedLabels = item.failedChecks.slice(0, 4).map((check) => check.label);
  const repairTarget = primaryHealthRepairTarget(item);
  const firstFailed = item.failedChecks[0];
  const explanation = firstFailed ? explainFailedCheck(firstFailed) : null;
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex gap-3">
        <input className="mt-1 h-4 w-4 shrink-0" type="checkbox" checked={selected} onChange={() => onToggle(item.paper.id)} disabled={!paperId || item.health.score >= qualityTarget} />
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge tone={scoreTone(item.health.score)}>{item.health.score} 分</Badge>
            <Badge tone={item.health.score >= qualityTarget ? "green" : item.health.score >= item.health.usableScore ? "amber" : "red"}>{item.health.label}</Badge>
            {item.health.score < qualityTarget ? <Badge tone="amber">距精品差 {qualityTarget - item.health.score} 分</Badge> : <Badge tone="green">已达精品</Badge>}
            {failedLabels.map((label) => (
              <Badge key={label} tone="amber">
                {label}
              </Badge>
            ))}
          </div>
          <h3 className="text-base font-semibold text-[#18212f]">{item.paper.title || "题名待识别"}</h3>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            {authors}
            {item.paper.year ? ` · ${item.paper.year}` : ""}
            {item.paper.journal ? ` · ${item.paper.journal}` : ""}
          </p>
          <p className="mt-2 text-sm leading-6 text-[#475467]">{item.health.summary}</p>
          <ProgressMeter
            value={item.health.score}
            label="文献完成度"
            tone={item.health.tone}
            compact
            detail={item.health.score >= qualityTarget ? "已达到当前精品门槛。" : item.health.nextAction}
            className="mt-3"
          />
        </div>
      </div>
      <div className="rounded-md border border-[#d9ded7] bg-[#fbfcfa] p-4">
        <div className="mb-2 text-sm font-semibold text-[#18212f]">下一步建议</div>
        <p className="text-sm leading-6 text-[#667085]">{item.health.nextAction}</p>
        {explanation ? (
          <div className="mt-3 rounded-md border border-[#e4e7e2] bg-white p-3 text-sm leading-6 text-[#475467]">
            <div className="font-semibold text-[#18212f]">这一步解决什么</div>
            <p>{explanation.problem}</p>
            <div className="mt-2 font-semibold text-[#18212f]">处理完会去哪里</div>
            <p>{explanation.after}</p>
          </div>
        ) : (
          <div className="mt-3 rounded-md border border-[#b7e2d4] bg-[#f2fbf7] p-3 text-sm leading-6 text-[#0f766e]">这篇已经达到精品路径要求，可以进入阅读、知识网络或综述矩阵。</div>
        )}
        {item.failedChecks.length ? (
          <div className="mt-3 space-y-2">
            {item.failedChecks.slice(0, 3).map((check) => (
              <div key={check.id} className="flex items-start gap-2 rounded-md bg-white px-3 py-2 text-xs leading-5 text-[#667085]">
                <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${check.tone === "red" ? "text-[#b42318]" : "text-[#b45309]"}`} aria-hidden />
                <span>
                  <strong className="text-[#344054]">{check.label}：</strong>
                  {check.detail}
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <LinkButton href={`/reader?paperId=${paperId}`} icon={<BookOpen className="h-4 w-4" aria-hidden />} label="阅读核对" disabled={!paperId} />
          <LinkButton href={repairTarget.href} icon={<FileText className="h-4 w-4" aria-hidden />} label={repairTarget.label} disabled={!paperId || repairTarget.disabled} />
          <LinkButton href="/evidence" icon={<GitBranch className="h-4 w-4" aria-hidden />} label="证据链" disabled={!item.health.canEnterEvidence} />
          <LinkButton href="/knowledge" icon={<Network className="h-4 w-4" aria-hidden />} label="知识网络" disabled={!item.health.canEnterKnowledgeNetwork} />
        </div>
      </div>
    </div>
  );
}

function explainFailedCheck(check: PaperHealthCheck) {
  const explanations: Record<string, { problem: string; after: string }> = {
    title: {
      problem: "题名不稳会导致搜索、知识节点、矩阵标题和引用全部跟着错。",
      after: "确认题名后，系统会重新判断作者、期刊、摘要和后续精读字段是否可信。",
    },
    authors: {
      problem: "作者缺失会让证据链来源不完整，参考文献格式也会不可靠。",
      after: "补作者后，可以进入引用导出、证据链和文献矩阵。",
    },
    journal: {
      problem: "期刊缺失会影响文献等级判断、引用格式和综述中的来源说明。",
      after: "补期刊后，正式导出 APA、GB/T 或 BibTeX 会更完整。",
    },
    sourceMatch: {
      problem: "题名和正文疑似不是同一篇文献。继续生成精读卡、知识节点或矩阵，会把另一篇文章的内容整理到这个题名下面。",
      after: "先核对 PDF 首页、文件名和正文；确认题名或重新上传正确 PDF 后，再生成 AI 精读和综述材料。",
    },
    year: {
      problem: "年份不稳会影响综述时间线、引用排序和研究脉络判断。",
      after: "补年份后，矩阵和知识网络会按时间脉络更好地组织。",
    },
    abstract: {
      problem: "摘要不足时，AI 精读容易把正文碎片误当结论。",
      after: "补摘要或重新提取后，再生成导师式精读卡会更稳。",
    },
    text: {
      problem: "正文质量不足时，阅读页会出现断词、乱码、表格混入或内容缺失。",
      after: "处理 OCR 或重提全文后，再保存摘录、证据链和知识节点。",
    },
    keyInfo: {
      problem: "关键字段不完整时，系统还不能稳定判断研究方向、理论、方法和结论。",
      after: "确认精读建议后，文献才能进入矩阵、知识网络和综述素材。",
    },
    evidence: {
      problem: "没有原文证据时，AI 判断只能作为候选，不能放心写进综述。",
      after: "保存证据句后，观点会变成可追溯材料，可用于证据链和综述草稿。",
    },
    knowledge: {
      problem: "没有知识节点时，这篇文献还是孤立条目，无法沉淀到长期研究网络。",
      after: "关联节点后，可以查看支撑文献、证据句、理论方法关系和综述段落。",
    },
    reviewed: {
      problem: "系统已自动解析，但还没有经过你的精读确认。它可以用于初筛，不能直接当作正式综述依据。",
      after: "进入阅读页核对摘要、方法、结论和证据句；确认后再标记已读，这篇文献才算真正达到精品档。",
    },
  };
  return explanations[check.id] ?? { problem: check.detail, after: `完成“${check.action}”后再刷新体检。` };
}

function primaryHealthRepairTarget(item: HealthItem) {
  const paperId = String(item.paper.id ?? "");
  const firstFailed = item.failedChecks[0];
  if (!paperId) return { href: "/library", label: "去文献库", disabled: true };
  if (!firstFailed) return { href: `/papers/${paperId}`, label: "查看详情", disabled: false };
  if (["title", "authors", "journal", "year", "abstract", "sourceMatch"].includes(firstFailed.id)) {
    return { href: `/papers/${paperId}#metadata-review`, label: firstFailed.action || "补基础信息", disabled: false };
  }
  if (firstFailed.id === "text") {
    return { href: `/papers/${paperId}#ocr-action-panel`, label: firstFailed.action || "处理 OCR", disabled: false };
  }
  if (firstFailed.id === "keyInfo") {
    return { href: `/papers/${paperId}#key-info-review`, label: firstFailed.action || "确认精读", disabled: false };
  }
  if (firstFailed.id === "evidence") {
    return { href: `/reader?paperId=${paperId}`, label: firstFailed.action || "保存证据", disabled: false };
  }
  if (firstFailed.id === "knowledge") {
    return { href: `/knowledge?q=${encodeURIComponent(item.paper.title || "")}`, label: firstFailed.action || "关联知识", disabled: false };
  }
  if (firstFailed.id === "reviewed") {
    return { href: `/reader?paperId=${paperId}`, label: firstFailed.action || "阅读确认", disabled: false };
  }
  return { href: `/papers/${paperId}`, label: firstFailed.action || "详情修正", disabled: false };
}

function LinkButton({ href, icon, label, disabled }: { href: string; icon: React.ReactNode; label: string; disabled?: boolean }) {
  const className = `inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${
    disabled ? "pointer-events-none border-[#e4e7e2] bg-[#f5f5f2] text-[#98a2b3]" : "border-[#cbd5d1] bg-white text-[#344054] hover:bg-[#f3f5f2]"
  }`;
  return (
    <Link href={href} className={className} aria-disabled={disabled}>
      {icon}
      {label}
    </Link>
  );
}

function EmptyState() {
  return (
    <Panel className="p-8 text-center">
      <ShieldCheck className="mx-auto mb-3 h-9 w-9 text-[#0f766e]" aria-hidden />
      <h2 className="text-lg font-semibold text-[#18212f]">还没有可体检的文献</h2>
      <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-[#667085]">先上传几篇核心文献。上传后回到这里，系统会生成可用度分数、问题原因和补全清单。</p>
      <Link href="/library" className="mt-5 inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-3 py-2 text-sm font-medium text-white">
        去上传文献
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </Panel>
  );
}

function LoadingState() {
  return (
    <Panel className="p-8 text-center text-sm text-[#667085]">
      <RefreshCw className="mx-auto mb-3 h-6 w-6 animate-spin text-[#0f766e]" aria-hidden />
      正在读取文献体检报告...
    </Panel>
  );
}

function scoreTone(score: number): Tone {
  if (score >= 95) return "green";
  if (score >= 55) return "amber";
  return "red";
}

function taskTypeLabel(taskType: string) {
  const labels: Record<string, string> = {
    top_journal_literature_review: "证据综述",
    summarize_paper: "单篇精读",
    translate_text: "学术翻译",
    rewrite_academic_text: "学术改写",
    extract_key_info: "精读卡片",
    claim_evidence_reasoning: "观点证据",
    knowledge_network: "知识网络",
  };
  return labels[taskType] || taskType;
}
