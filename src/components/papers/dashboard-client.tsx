"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, FileSearch, GitBranch, Grid2X2, Network, ShieldCheck } from "lucide-react";
import { Badge, Button, Panel, ProgressMeter } from "@/components/ui";
import type { Excerpt, Note, Paper } from "@/components/papers/types";

type WorkbenchTask = {
  id: string;
  type: "metadata" | "ocr" | "key_info" | "knowledge" | "evidence" | "review_matrix" | "ai_failed";
  title: string;
  description: string;
  paperId?: string | null;
  paperTitle?: string | null;
  href: string;
  actionLabel: string;
  priority: "high" | "medium" | "low";
  createdAt: string;
};

type CommandCenter = {
  paperHealth: { average: number; rawAverage?: number; targetScore: number; usableScore: number; ready: number; usable: number; needsPolish: number; needsRepair: number; canEnterMatrix: number };
  evidence: {
    average: number;
    reliable: number;
    candidate: number;
    needsEvidence: number;
    materialCount?: number;
    backedPaperCount?: number;
    pendingSuggestionCount?: number;
    formalAverage?: number;
  };
  network: {
    score: number;
    label: string;
    confirmedCount: number;
    highFrequencyCount: number;
    completedCount: number;
    weakCount: number;
    edgeCount: number;
    nextAction: string;
  };
  nextBestAction: string;
};

type ResearchWorkspaceReport = {
  score: number;
  tone: "green" | "amber" | "red" | "neutral";
  label: string;
  summary: string;
  coverage: {
    topicCount: number;
    theoryCount: number;
    methodCount: number;
    variableCount: number;
    evidenceBackedPaperCount: number;
    paperCount: number;
    score: number;
    tone: "green" | "amber" | "red" | "neutral";
    summary: string;
  };
  clusters: Array<{
    id: string;
    label: string;
    type: string;
    paperCount: number;
    evidenceCount: number;
    strength: number;
    nextAction: string;
  }>;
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
  writingPlan: Array<{ stage: string; goal: string; action: string; href: string; ready: boolean }>;
  nextAction: string;
};

type DashboardData = {
  stats: { total: number; toRead: number; read: number; core: number };
  taskStats?: { total: number; high: number; metadata: number; knowledge: number; evidence: number };
  tasks?: WorkbenchTask[];
  commandCenter?: CommandCenter;
  researchIntelligence?: ResearchWorkspaceReport;
  recentPapers: Paper[];
  recentNotes: (Note & { paper: Paper })[];
  recentExcerpts: (Excerpt & { paper: Paper })[];
  recentNodes: { id: string; title: string; type: string; status: string; paperCount?: number; evidenceCount?: number; updatedAt: string }[];
};

type DashboardPrimaryAction = {
  title: string;
  reason: string;
  after: string;
  href: string;
  label: string;
  tone: "green" | "amber" | "red" | "neutral";
};

export function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const repairing = false;

  async function loadDashboard() {
    await fetch("/api/dashboard")
      .then((res) => res.json())
      .then(setData);
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  function repairLibrary() {
    window.location.href = "/health#repair-queue";
  }

  const command = data?.commandCenter;
  const tasks = data?.tasks ?? [];
  const firstTask = tasks[0];
  const recentPaper = data?.recentPapers?.[0];
  const taskCount = data?.taskStats?.total ?? tasks.length;
  const primaryAction = buildDashboardPrimaryAction({ data, command, firstTask, recentPaper });

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <section className="lw-panel lw-command-deck">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="p-6 pl-7 sm:p-8 sm:pl-9">
            <div className="flex flex-wrap items-center gap-2">
              <span className="lw-stage-dot text-[var(--accent)]" aria-hidden />
              <span className="text-[11px] font-bold uppercase text-[var(--muted)]">今日焦点</span>
              <Badge tone={primaryAction.tone}>下一步</Badge>
              {taskCount ? <Badge tone="amber">{taskCount} 项待处理</Badge> : <Badge tone="green">暂无高优先待办</Badge>}
            </div>
            <h1 className="mt-4 max-w-3xl text-[27px] font-bold leading-[1.3] text-[var(--foreground)]">{primaryAction.title}</h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">{primaryAction.reason}</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link href={primaryAction.href} className="lw-button lw-button-primary">
                {primaryAction.label}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              {primaryAction.href !== "/library" ? (
                <Link href="/library" className="lw-button lw-button-secondary">查看文献库</Link>
              ) : null}
            </div>
            <div className="mt-5 max-w-3xl rounded-md border border-[var(--line)] bg-[var(--panel-subtle)] px-3 py-2.5 text-xs leading-5 text-[var(--muted)]">
              <span className="font-bold text-[var(--foreground)]">完成后：</span>{primaryAction.after}
            </div>
          </div>

          <div className="border-t border-[var(--line)] bg-[#f7fafb] p-5 lg:border-l lg:border-t-0">
            <div className="flex items-center justify-between gap-3">
              <div className="lw-section-label">工作区信号</div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[var(--accent)]"><span className="lw-stage-dot" />实时</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-6">
              <HeroMetric label="全部文献" value={data?.stats.total ?? 0} />
              <HeroMetric label="核心文献" value={data?.stats.core ?? 0} />
              <HeroMetric label="已经阅读" value={data?.stats.read ?? 0} />
              <HeroMetric label="等待阅读" value={data?.stats.toRead ?? 0} />
            </div>
          </div>
        </div>
      </section>

      <HomeFlowStrip
        taskCount={taskCount}
        recentPaper={recentPaper}
        reliableEvidenceCount={command?.evidence.reliable ?? 0}
        pendingEvidenceCount={(command?.evidence.candidate ?? 0) + (command?.evidence.needsEvidence ?? 0)}
        confirmedNodeCount={command?.network.confirmedCount ?? 0}
      />

      <details className="rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          查看研究深度评分、证据链和知识网络
        </summary>
        <div className="space-y-4 border-t border-[#e4e7e2] p-4">
          <section className="grid gap-4 lg:grid-cols-3">
            <ScoreCard
              icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
              title="全库精品度"
              score={command?.paperHealth.average ?? 0}
              description={`${command?.paperHealth.ready ?? 0} 篇达到 95 分精品档；字段完整度约 ${command?.paperHealth.rawAverage ?? command?.paperHealth.average ?? 0} 分，但未人工确认的文献不能直接写入正式综述。`}
              href="/health"
              action="查看体检清单"
            />
            <ScoreCard
              icon={<GitBranch className="h-5 w-5" aria-hidden />}
              title="证据链准备度"
              score={command?.evidence.average ?? 0}
              description={`${command?.evidence.materialCount ?? 0} 条原文证据素材，覆盖 ${command?.evidence.backedPaperCount ?? 0} 篇文献；${command?.evidence.reliable ?? 0} 条强证据观点，${command?.evidence.candidate ?? 0} 条候选观点需继续补页码和交叉证据。`}
              href="/evidence"
              action={(command?.evidence.reliable ?? 0) ? "核验证据链" : "把素材转成观点"}
            />
            <ScoreCard
              icon={<Network className="h-5 w-5" aria-hidden />}
              title="知识网络"
              score={command?.network.score ?? 0}
              description={`${command?.network.confirmedCount ?? 0} 个已确认节点，${command?.network.highFrequencyCount ?? 0} 个高频节点，${command?.network.completedCount ?? 0} 个已整理完成；关系边只作辅助，不会单独拉高评分。`}
              href="/knowledge"
              action={(command?.network.completedCount ?? 0) ? "打开知识网络" : "补完成节点"}
            />
          </section>
          {data?.researchIntelligence ? <ResearchRadar report={data.researchIntelligence} repairing={repairing} onRepair={repairLibrary} /> : null}
        </div>
      </details>

      <details className="rounded-md border border-[#d9ded7] bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          查看四个入口分别做什么
        </summary>
        <section className="grid gap-4 border-t border-[#e4e7e2] p-4 lg:grid-cols-4">
          <ModeCard title="1. 上传整理" text="上传 PDF/ZIP，系统识别元数据；缺期刊、年份时先给候选建议，找不到再让你补。" href={firstTask?.href || "/library"} action="开始整理" icon={<FileSearch className="h-5 w-5" aria-hidden />} active={Boolean(taskCount)} />
          <ModeCard title="2. 阅读选句" text="默认 PDF 与可读文本并排；英文文献先给中文解释，选中关键句保存为摘录。" href={recentPaper ? `/reader?paperId=${recentPaper.id}` : "/reader"} action="去阅读" icon={<BookOpen className="h-5 w-5" aria-hidden />} />
          <ModeCard title="3. 确认证据" text="摘录只会先变成候选证据，你确认后才进入观点证据链和知识网络。" href="/evidence" action="看证据链" icon={<GitBranch className="h-5 w-5" aria-hidden />} />
          <ModeCard title="4. 生成素材" text="把已确认文献、证据链和知识网络组合成 CSSCI 风格的综述素材草稿。" href="/review" action="生成素材" icon={<Grid2X2 className="h-5 w-5" aria-hidden />} />
        </section>
      </details>

      <details className="rounded-md border border-[#d9ded7] bg-white" open={taskCount > 0}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#18212f]">
          查看任务队列和最近材料
        </summary>
        <section className="grid gap-5 border-t border-[#e4e7e2] p-4 xl:grid-cols-[1fr_380px]">
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#e4e7e2] px-4 py-3">
              <div>
                <h2 className="text-base font-semibold text-[#18212f]">任务队列</h2>
                <p className="mt-1 text-sm text-[#667085]">这些任务会直接影响矩阵、证据链和知识网络质量。</p>
              </div>
              <Badge tone={taskCount ? "amber" : "green"}>{taskCount ? `${taskCount} 项` : "已清空"}</Badge>
            </div>
            <div className="divide-y divide-[#e4e7e2]">
              {tasks.slice(0, 6).map((task) => (
                <Link key={task.id} href={task.href} className="block px-4 py-4 hover:bg-[#fafbf8]">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={priorityTone(task.priority)}>{priorityLabel(task.priority)}</Badge>
                        <Badge>{taskTypeLabel(task.type)}</Badge>
                      </div>
                      <div className="mt-2 line-clamp-1 font-semibold text-[#18212f]">{task.title}</div>
                      {task.paperTitle ? <div className="mt-1 line-clamp-1 text-sm text-[#475467]">{task.paperTitle}</div> : null}
                      <p className="mt-1 line-clamp-2 text-sm leading-6 text-[#667085]">{task.description}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-[#0f766e]">
                      {task.actionLabel}
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </span>
                  </div>
                </Link>
              ))}
              {data && !tasks.length ? <div className="px-4 py-8 text-sm leading-6 text-[#667085]">当前没有必须处理的任务，可以生成文献矩阵或继续上传新文献。</div> : null}
            </div>
          </Panel>

          <Panel className="p-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#0f766e]" aria-hidden />
              <h2 className="text-base font-semibold text-[#18212f]">最近可用材料</h2>
            </div>
            <div className="mt-3 space-y-3">
              {(data?.recentPapers ?? []).slice(0, 4).map((paper) => (
                <Link key={paper.id} href={`/papers/${paper.id}`} className="block rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3 hover:bg-[#eef6f3]">
                  <div className="line-clamp-2 text-sm font-semibold text-[#18212f]">{paper.title}</div>
                  <div className="mt-1 text-xs leading-5 text-[#667085]">
                    {(paper.authorNames ?? []).join("; ") || "作者待确认"} · {paper.year ?? "年份待确认"} · {paper.journal ?? "期刊待确认"}
                  </div>
                </Link>
              ))}
              {data && !data.recentPapers.length ? <div className="rounded-md border border-dashed border-[#d9ded7] p-4 text-sm text-[#667085]">还没有文献。</div> : null}
            </div>
          </Panel>
        </section>
      </details>
    </div>
  );
}

function ResearchRadar({ report, repairing, onRepair }: { report: ResearchWorkspaceReport; repairing: boolean; onRepair: () => void }) {
  const topOpportunity = report.opportunities[0];
  return (
    <Panel className="overflow-hidden">
      <div className="border-b border-[#e4e7e2] px-5 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={report.tone}>{report.score} 分</Badge>
              <Badge tone={report.coverage.tone}>研究覆盖 {report.coverage.score}</Badge>
              <Badge tone={topOpportunity ? topOpportunity.tone : "neutral"}>{topOpportunity ? "已有选题机会" : "等待形成切口"}</Badge>
            </div>
            <h2 className="mt-3 text-xl font-semibold text-[#18212f]">研究雷达：从文献整理走向论文选题</h2>
            <p className="mt-2 max-w-4xl text-sm leading-6 text-[#667085]">{report.summary}</p>
            <p className="mt-1 text-sm leading-6 text-[#0f766e]">下一步：{report.nextAction}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button variant="secondary" onClick={onRepair} disabled={repairing}>
              <ShieldCheck className="h-4 w-4" aria-hidden />
              去体检中心
            </Button>
            <Link href="/review" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#0f766e] bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b5f59]">
              打开综述工作台
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-5 xl:grid-cols-[1fr_1.1fr]">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MiniMetric label="主题" value={report.coverage.topicCount} />
            <MiniMetric label="理论" value={report.coverage.theoryCount} />
            <MiniMetric label="方法" value={report.coverage.methodCount} />
            <MiniMetric label="变量" value={report.coverage.variableCount} />
          </div>
          <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4">
            <div className="text-sm font-semibold text-[#18212f]">最集中的知识簇</div>
            <div className="mt-3 space-y-2">
              {report.clusters.slice(0, 5).map((cluster) => (
                <Link key={cluster.id} href={`/knowledge?q=${encodeURIComponent(cluster.label)}`} className="block rounded-md border border-[#e4e7e2] bg-white p-3 hover:bg-[#eef6f3]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#18212f]">{cluster.label}</div>
                      <div className="mt-1 text-xs leading-5 text-[#667085]">
                        {cluster.paperCount} 篇文献 · {cluster.evidenceCount} 条证据 · 强度 {cluster.strength}
                      </div>
                    </div>
                    <Badge tone={cluster.strength >= 80 ? "green" : cluster.strength >= 55 ? "amber" : "red"}>{cluster.type}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[#667085]">{cluster.nextAction}</p>
                </Link>
              ))}
              {!report.clusters.length ? <div className="text-sm leading-6 text-[#667085]">还没有形成稳定知识簇，先上传同一主题文献并确认关键字段。</div> : null}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-md border border-[#d9ded7] bg-white p-4">
            <div className="text-sm font-semibold text-[#18212f]">可发展研究切口</div>
            <div className="mt-3 space-y-3">
              {report.opportunities.slice(0, 3).map((item) => (
                <div key={item.id} className="rounded-md border border-[#e4e7e2] bg-[#fbfcf9] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={item.tone}>{item.score} 分</Badge>
                    <Badge>{item.topic}</Badge>
                  </div>
                  <h3 className="mt-2 text-base font-semibold text-[#18212f]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#475467]">{item.gap}</p>
                  <div className="mt-3 rounded-md bg-white p-3 text-sm leading-6 text-[#344054]">
                    <span className="font-semibold">候选问题：</span>
                    {item.suggestedQuestion}
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[#667085]">{item.evidenceNeed}</p>
                </div>
              ))}
              {!report.opportunities.length ? <div className="text-sm leading-6 text-[#667085]">暂时还没有足够材料生成研究切口。</div> : null}
            </div>
          </div>

          <div className="rounded-md border border-[#d9ded7] bg-[#fafbf8] p-4">
            <div className="text-sm font-semibold text-[#18212f]">推荐使用顺序</div>
            <div className="mt-3 grid gap-2">
              {report.writingPlan.map((step) => (
                <Link key={step.stage} href={step.href} className="flex items-start gap-3 rounded-md bg-white p-3 hover:bg-[#eef6f3]">
                  <Badge tone={step.ready ? "green" : "amber"}>{step.ready ? "可做" : "需补"}</Badge>
                  <span>
                    <span className="block text-sm font-semibold text-[#18212f]">{step.stage}</span>
                    <span className="mt-1 block text-xs leading-5 text-[#667085]">{step.goal} {step.action}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function HomeFlowStrip({
  taskCount,
  recentPaper,
  reliableEvidenceCount,
  pendingEvidenceCount,
  confirmedNodeCount,
}: {
  taskCount: number;
  recentPaper?: Paper;
  reliableEvidenceCount: number;
  pendingEvidenceCount: number;
  confirmedNodeCount: number;
}) {
  const hasReliableEvidence = reliableEvidenceCount > 0;
  const reviewAvailable = hasReliableEvidence && confirmedNodeCount > 0;
  const steps = [
    {
      title: "上传整理",
      href: "/library",
      status: taskCount ? "当前" : "基础可用",
      tone: taskCount ? "amber" : "green",
      text: taskCount ? `${taskCount} 项待处理` : "题录已过基础检查",
    },
    {
      title: "阅读摘录",
      href: recentPaper ? `/reader?paperId=${recentPaper.id}` : "/reader",
      status: recentPaper ? "可开始" : "等待",
      tone: recentPaper ? "green" : "neutral",
      text: recentPaper ? "保存原文证据" : "先上传文献",
    },
    {
      title: "确认证据",
      href: "/evidence",
      status: hasReliableEvidence ? "进行中" : "待做",
      tone: hasReliableEvidence ? "amber" : "neutral",
      text: hasReliableEvidence
        ? `已确认 ${reliableEvidenceCount} 条；${pendingEvidenceCount ? "下一条候选等待核对" : "继续补页码与反证"}`
        : "把摘录核成观点",
    },
    {
      title: "生成综述",
      href: "/review",
      status: reviewAvailable ? "可准备" : "待做",
      tone: reviewAvailable ? "amber" : "neutral",
      text: reviewAvailable ? "先生成候选，再核验跨文献判断" : "先补正式证据与节点",
    },
  ] as const;

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-[var(--line)] px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-[var(--foreground)]">研究流水线</h2>
          <p className="mt-1 text-xs leading-5 text-[var(--muted)]">每一步只交付一个明确成果。</p>
        </div>
      </div>
      <div className="grid md:grid-cols-4">
        {steps.map((step, index) => (
          <Link key={step.title} href={step.href} className={`group min-h-[108px] p-4 transition hover:bg-[var(--panel-subtle)] ${index ? "border-t border-[var(--line)] md:border-l md:border-t-0" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-white transition group-hover:border-current ${["lw-stage-upload", "lw-stage-read", "lw-stage-evidence", "lw-stage-review"][index]}`}>
                {index === 0 ? <FileSearch className="h-4 w-4" aria-hidden /> : index === 1 ? <BookOpen className="h-4 w-4" aria-hidden /> : index === 2 ? <GitBranch className="h-4 w-4" aria-hidden /> : <Grid2X2 className="h-4 w-4" aria-hidden />}
              </span>
              <Badge tone={step.tone}>{step.status}</Badge>
            </div>
            <div className="mt-2.5 flex items-center gap-2 text-sm font-bold text-[var(--foreground)]"><span className="text-[10px] text-[var(--muted)]">0{index + 1}</span>{step.title}</div>
            <div className="mt-1 text-xs leading-5 text-[var(--muted)]">{step.text}</div>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

function ScoreCard({ icon, title, score, description, href, action }: { icon: ReactNode; title: string; score: number; description: string; href: string; action: string }) {
  const tone = score >= 95 ? "green" : score >= 50 ? "amber" : "red";
  return (
    <Panel className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#0f766e] text-white">{icon}</div>
        <Badge tone={tone}>{score} 分</Badge>
      </div>
      <h2 className="mt-4 text-lg font-semibold text-[#18212f]">{title}</h2>
      <p className="mt-2 min-h-16 text-sm leading-6 text-[#667085]">{description}</p>
      <ProgressMeter value={score} tone={tone} compact showValue={false} className="mt-4" />
      <Link href={href} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[#0f766e]">
        {action}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </Panel>
  );
}

function ModeCard({ title, text, href, action, icon, active = false }: { title: string; text: string; href: string; action: string; icon: ReactNode; active?: boolean }) {
  return (
    <Link href={href} className={`block rounded-md border p-4 transition hover:-translate-y-0.5 hover:shadow-sm ${active ? "border-[#99d6cd] bg-[#eef8f5]" : "border-[#d9ded7] bg-white"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#0f766e] text-white">{icon}</div>
        {active ? <Badge tone="amber">现在该做</Badge> : null}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#18212f]">{title}</h3>
      <p className="mt-2 min-h-14 text-sm leading-6 text-[#667085]">{text}</p>
      <div className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[#0f766e]">
        {action}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </div>
    </Link>
  );
}

function MiniMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#e4e7e2] bg-[#fafbf8] p-3">
      <div className="text-2xl font-semibold text-[#18212f]">{value}</div>
      <div className="mt-1 text-xs text-[#667085]">{label}</div>
    </div>
  );
}

function HeroMetric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="font-mono text-3xl font-semibold text-[var(--foreground)]">{value}</div>
      <div className="mt-1 text-xs text-[var(--muted)]">{label}</div>
    </div>
  );
}

function buildDashboardPrimaryAction({
  data,
  command,
  firstTask,
  recentPaper,
}: {
  data: DashboardData | null;
  command?: CommandCenter;
  firstTask?: WorkbenchTask;
  recentPaper?: Paper;
}): DashboardPrimaryAction {
  if (!data) {
    return {
      title: "正在读取文献库状态",
      reason: "系统会先检查文献、证据链和知识网络，随后给出唯一推荐动作。",
      after: "状态加载完成后，首页会把最需要处理的一步放在这里。",
      href: "/library",
      label: "查看文献库",
      tone: "neutral",
    };
  }
  if (!data.stats.total) {
    return {
      title: "先上传 3-5 篇核心文献",
      reason: "没有文献时，证据链、知识网络和综述材料都没有来源。先把合法 PDF 放进来，系统会自动识别题录、摘要和可读文本。",
      after: "上传完成后进入“上传与确认”，先核对题名、作者、期刊和年份。",
      href: "/library",
      label: "上传第一批文献",
      tone: "green",
    };
  }
  if (firstTask) {
    return {
      title: firstTask.title,
      reason: firstTask.description || "这一步会直接影响引用、矩阵、证据链和知识网络质量，建议先处理。",
      after: "处理完成后回到首页，系统会把下一项最重要任务推到这里。",
      href: firstTask.href,
      label: firstTask.actionLabel || "去处理",
      tone: priorityTone(firstTask.priority),
    };
  }
  if ((command?.evidence.reliable ?? 0) > 0) {
    return {
      title: "已有单篇可靠证据，可以准备综述素材",
      reason: "系统已经找到有原文支撑的单篇观点。现在可以进入综述工作台做跨文献比较，但单篇证据不等于领域共识。",
      after: "先核验跨文献判断和核心文献，再复制段落；正式写作仍要回到原文核对语境、页码和引用格式。",
      href: "/review",
      label: "生成综述素材",
      tone: "green",
    };
  }
  if (recentPaper) {
    return {
      title: "继续阅读最近一篇文献，先保存证据句",
      reason: "还没有足够可靠观点时，最有效的动作不是生成长文，而是从原文里选出能支撑观点的句子。",
      after: "保存摘录后，去证据链页面确认它能支持什么观点、适合写在论文哪个位置。",
      href: `/reader?paperId=${recentPaper.id}`,
      label: "去阅读选句",
      tone: "amber",
    };
  }
  return {
    title: command?.nextBestAction || "从文献库开始整理",
    reason: "当前没有高优先任务。可以继续上传同主题文献，或进入文献库检查已有文献质量。",
    after: "当新文献或新证据出现时，首页会重新给出下一步。",
    href: "/library",
    label: "查看文献库",
    tone: "neutral",
  };
}

function taskTypeLabel(type: WorkbenchTask["type"]) {
  return (
    {
      metadata: "补文献信息",
      ocr: "处理 OCR",
      key_info: "确认提取",
      knowledge: "知识网络",
      evidence: "证据链",
      review_matrix: "文献矩阵",
      ai_failed: "解析重试",
    }[type] ?? "待办"
  );
}

function priorityTone(priority: WorkbenchTask["priority"]) {
  return ({ high: "amber", medium: "green", low: "neutral" } as const)[priority];
}

function priorityLabel(priority: WorkbenchTask["priority"]) {
  return ({ high: "优先处理", medium: "建议处理", low: "可稍后" } as const)[priority];
}
