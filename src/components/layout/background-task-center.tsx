"use client";

import Link from "next/link";
import { Activity, CheckCircle2, ChevronDown, LoaderCircle, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, ProgressMeter } from "@/components/ui";

type BackgroundTask = {
  id: string;
  paperId?: string | null;
  kind: string;
  title: string;
  status: "queued" | "running" | "completed" | "failed" | "dismissed";
  stage: string;
  stageLabel: string;
  progress?: number | null;
  processedItems: number;
  totalItems: number;
  message?: string | null;
  resultUrl?: string | null;
  error?: string | null;
  updatedAt: string;
};

type TaskResponse = {
  tasks?: BackgroundTask[];
  activeCount?: number;
  failedCount?: number;
};

export function BackgroundTaskCenter() {
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);
  const tasksRef = useRef<BackgroundTask[]>([]);

  const loadTasks = useCallback(async () => {
    try {
      const response = await fetch("/api/background-tasks?limit=8", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as TaskResponse;
      const nextTasks = data.tasks ?? [];
      tasksRef.current = nextTasks;
      if (aliveRef.current) setTasks(nextTasks);
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    const schedule = async () => {
      await loadTasks();
      if (!aliveRef.current) return;
      const hasActive = tasksRef.current.some((task) => task.status === "queued" || task.status === "running");
      timerRef.current = setTimeout(schedule, hasActive ? 1800 : 9000);
    };
    const refresh = async () => {
      await loadTasks();
      if (!aliveRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      const hasActive = tasksRef.current.some((task) => task.status === "queued" || task.status === "running");
      timerRef.current = setTimeout(schedule, hasActive ? 1800 : 9000);
    };
    void schedule();
    window.addEventListener("lw-background-tasks-refresh", refresh);
    return () => {
      aliveRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener("lw-background-tasks-refresh", refresh);
    };
  }, [loadTasks]);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  const activeCount = useMemo(() => tasks.filter((task) => task.status === "queued" || task.status === "running").length, [tasks]);
  const failedCount = useMemo(() => tasks.filter((task) => task.status === "failed").length, [tasks]);

  async function dismissTask(id: string) {
    await fetch(`/api/background-tasks/${id}`, { method: "DELETE" });
    setTasks((current) => current.filter((task) => task.id !== id));
  }

  return (
    <div className="relative mr-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`relative inline-flex min-h-9 items-center gap-2 rounded-md border px-2.5 text-xs font-semibold transition ${
          failedCount
            ? "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]"
            : activeCount
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--line)] bg-white text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)]"
        }`}
        aria-expanded={open}
        aria-label="查看后台任务"
        title="查看后台上传、解析、OCR 和 AI 任务"
      >
        {activeCount ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Activity className="h-4 w-4" aria-hidden />}
        <span className="hidden sm:inline">{activeCount ? `后台 ${activeCount}` : failedCount ? `${failedCount} 项失败` : "任务"}</span>
        {failedCount ? <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[var(--danger)]" /> : null}
      </button>

      {open ? (
        <div className="fixed left-3 right-3 top-[62px] z-50 overflow-hidden rounded-md border border-[var(--line)] bg-white shadow-[var(--shadow-md)] sm:left-auto sm:right-4 sm:w-[430px]">
          <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-4 py-3">
            <div>
              <div className="text-sm font-bold text-[var(--foreground)]">后台任务</div>
              <div className="mt-0.5 text-xs text-[var(--muted)]">离开当前页面后，任务进度仍会保留。</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded p-1.5 text-[var(--muted)] hover:bg-[var(--panel-subtle)]" aria-label="关闭后台任务">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="thin-scrollbar max-h-[min(68vh,620px)] overflow-y-auto p-3">
            {loading && !tasks.length ? <div className="px-2 py-8 text-center text-sm text-[var(--muted)]">正在读取任务状态…</div> : null}
            {!loading && !tasks.length ? (
              <div className="px-3 py-8 text-center">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[var(--accent)]" aria-hidden />
                <div className="mt-2 text-sm font-semibold text-[var(--foreground)]">后台空闲</div>
                <div className="mt-1 text-xs text-[var(--muted)]">上传文献或启动 AI 后，这里会显示实际处理阶段。</div>
              </div>
            ) : null}
            <div className="space-y-2">
              {tasks.map((task) => (
                <BackgroundTaskItem key={task.id} task={task} onDismiss={dismissTask} />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BackgroundTaskItem({ task, onDismiss }: { task: BackgroundTask; onDismiss: (id: string) => void }) {
  const active = task.status === "queued" || task.status === "running";
  const failed = task.status === "failed";
  const tone = failed ? "red" : task.status === "completed" ? "green" : "violet";
  const progress = Math.max(0, Math.min(100, task.progress ?? 0));

  return (
    <section className={`rounded-md border p-3 ${failed ? "border-[var(--danger)] bg-[var(--danger-soft)]" : "border-[var(--line)] bg-[var(--panel-subtle)]"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="line-clamp-2 text-sm font-semibold leading-5 text-[var(--foreground)]">{task.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={failed ? "red" : active ? "violet" : "green"}>{statusLabel(task.status)}</Badge>
            <span className="text-xs text-[var(--muted)]">{task.stageLabel}</span>
            {task.totalItems > 1 ? <span className="text-xs tabular-nums text-[var(--muted)]">{task.processedItems}/{task.totalItems}</span> : null}
          </div>
        </div>
        {!active ? (
          <button type="button" onClick={() => onDismiss(task.id)} className="shrink-0 rounded p-1 text-[var(--muted)] hover:bg-white hover:text-[var(--foreground)]" aria-label="移除此任务记录" title="移除记录">
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        ) : null}
      </div>

      <ProgressMeter
        value={progress}
        label="流程进度"
        tone={tone}
        compact
        className="mt-3"
        detail={task.message || "系统正在处理。"}
      />

      {task.error ? (
        <details className="mt-2 rounded border border-[var(--danger)]/30 bg-white px-2.5 py-2 text-xs text-[var(--danger)]">
          <summary className="cursor-pointer font-semibold">查看失败原因</summary>
          <div className="mt-2 whitespace-pre-wrap leading-5">{task.error}</div>
        </details>
      ) : null}

      {task.resultUrl ? (
        <div className="mt-3 flex justify-end">
          <Link href={task.resultUrl} onClick={() => undefined} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline">
            {failed ? "去处理" : task.status === "completed" ? "查看结果" : "打开当前文献"}
            <ChevronDown className="h-3.5 w-3.5 -rotate-90" aria-hidden />
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function statusLabel(status: BackgroundTask["status"]) {
  if (status === "running") return "处理中";
  if (status === "queued") return "排队中";
  if (status === "completed") return "已完成";
  if (status === "failed") return "需要处理";
  return "已收起";
}
