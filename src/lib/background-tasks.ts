import type { BackgroundTask } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const backgroundTaskKinds = [
  "paper_import",
  "ocr",
  "ai_analysis",
  "metadata_repair",
  "knowledge_rebuild",
  "review_generation",
] as const;

export type BackgroundTaskKind = (typeof backgroundTaskKinds)[number];
export type BackgroundTaskStatus = "queued" | "running" | "completed" | "failed" | "dismissed";

const stageDefinitions: Record<string, { label: string; progress: number }> = {
  queued: { label: "等待处理", progress: 0 },
  saving: { label: "保存文件", progress: 10 },
  extracting: { label: "提取全文", progress: 34 },
  ocr: { label: "识别扫描页", progress: 48 },
  metadata: { label: "识别题录", progress: 62 },
  ai_analysis: { label: "AI 精读", progress: 80 },
  knowledge: { label: "建立知识关联", progress: 92 },
  verifying: { label: "质量检查", progress: 96 },
  completed: { label: "处理完成", progress: 100 },
  failed: { label: "处理失败", progress: 0 },
};

export function backgroundTaskStage(stage?: string | null) {
  return stageDefinitions[stage || "queued"] ?? { label: stage || "处理中", progress: 50 };
}

export function calculateBackgroundTaskProgress(input: {
  stage: string;
  processedItems?: number;
  totalItems?: number;
  status?: string;
}) {
  if (input.status === "completed" || input.stage === "completed") return 100;
  const stageProgress = backgroundTaskStage(input.stage).progress;
  const total = Math.max(0, input.totalItems || 0);
  const processed = Math.max(0, Math.min(total, input.processedItems || 0));
  if (total <= 1) return Math.min(stageProgress, 99);
  return Math.min(99, Math.round(((processed + stageProgress / 100) / total) * 100));
}

export async function createBackgroundTask(input: {
  userId: string;
  workspaceId?: string | null;
  paperId?: string | null;
  kind: BackgroundTaskKind;
  title: string;
  totalItems?: number;
  resultUrl?: string | null;
  message?: string | null;
}) {
  return prisma.backgroundTask.create({
    data: {
      userId: input.userId,
      workspaceId: input.workspaceId || null,
      paperId: input.paperId || null,
      kind: input.kind,
      title: input.title.slice(0, 180),
      totalItems: Math.max(0, Math.min(500, input.totalItems || 0)),
      resultUrl: input.resultUrl || null,
      message: input.message || "任务已加入后台处理队列。",
      status: "queued",
      stage: "queued",
      progress: 0,
    },
  });
}

export async function resolveBackgroundTask(
  request: Request,
  input: {
    userId: string;
    workspaceId?: string | null;
    paperId?: string | null;
    kind: BackgroundTaskKind;
    title: string;
    totalItems?: number;
    resultUrl?: string | null;
  },
) {
  const suppliedId = request.headers.get("x-background-task-id")?.trim();
  if (suppliedId) {
    const supplied = await prisma.backgroundTask.findFirst({ where: { id: suppliedId, userId: input.userId, kind: input.kind } });
    if (supplied) return supplied;
  }
  return createBackgroundTask(input);
}

export async function updateBackgroundTask(
  id: string,
  userId: string,
  input: {
    status?: BackgroundTaskStatus;
    stage?: string;
    processedItems?: number;
    totalItems?: number;
    paperId?: string | null;
    message?: string | null;
    resultUrl?: string | null;
    error?: string | null;
  },
) {
  const current = await prisma.backgroundTask.findFirst({ where: { id, userId } });
  if (!current) return null;

  const status = input.status ?? (current.status as BackgroundTaskStatus);
  const stage = input.stage ?? current.stage;
  const processedItems = Math.max(0, input.processedItems ?? current.processedItems);
  const totalItems = Math.max(processedItems, input.totalItems ?? current.totalItems);
  const calculatedProgress = calculateBackgroundTaskProgress({ stage, processedItems, totalItems, status });
  const progress = status === "failed" ? Math.max(current.progress ?? 0, calculatedProgress) : calculatedProgress;
  const now = new Date();

  return prisma.backgroundTask.update({
    where: { id },
    data: {
      status,
      stage,
      processedItems,
      totalItems,
      progress,
      ...(input.paperId !== undefined ? { paperId: input.paperId } : {}),
      ...(input.message !== undefined ? { message: input.message } : {}),
      ...(input.resultUrl !== undefined ? { resultUrl: input.resultUrl } : {}),
      ...(input.error !== undefined ? { error: input.error } : {}),
      ...(status === "running" && !current.startedAt ? { startedAt: now } : {}),
      ...(status === "completed" || status === "failed" ? { completedAt: now } : {}),
    },
  });
}

export function serializeBackgroundTask(task: BackgroundTask) {
  const stage = backgroundTaskStage(task.stage);
  return {
    id: task.id,
    paperId: task.paperId,
    kind: task.kind,
    title: task.title,
    status: task.status,
    stage: task.stage,
    stageLabel: stage.label,
    progress: task.progress,
    processedItems: task.processedItems,
    totalItems: task.totalItems,
    message: task.message,
    resultUrl: task.resultUrl,
    error: task.error,
    startedAt: task.startedAt,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

export function isBackgroundTaskKind(value: string): value is BackgroundTaskKind {
  return (backgroundTaskKinds as readonly string[]).includes(value);
}
