import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { summarizeTaskRuns } from "@/lib/task-metrics.mjs";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const url = new URL(request.url);
  const requestedDays = Number(url.searchParams.get("days") || 30);
  const days = Number.isFinite(requestedDays) ? Math.min(365, Math.max(1, Math.round(requestedDays))) : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const runs = await prisma.taskRun.findMany({
    where: {
      createdAt: { gte: since },
      OR: [{ userId }, { userId: null }],
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  const summary = summarizeTaskRuns(runs);
  const versions = Array.from(
    new Map(
      runs
        .filter((run) => run.skillName || run.model)
        .map((run) => [
          `${run.skillName || "unknown"}:${run.skillVersion || "unknown"}:${run.model || "unknown"}`,
          {
            skillName: run.skillName || "未记录能力",
            skillVersion: run.skillVersion || "未记录",
            workflowVersion: run.workflowVersion || "未记录",
            promptVersion: run.promptVersion || "未记录",
            provider: run.provider || "未记录",
            model: run.model || "未记录",
            lastRunAt: run.createdAt,
          },
        ]),
    ).values(),
  ).slice(0, 30);

  return NextResponse.json({
    range: { days, since: since.toISOString(), runLimit: 5000 },
    summary,
    versions,
    pricing: {
      configured: Boolean(process.env.AI_INPUT_COST_PER_MILLION && process.env.AI_OUTPUT_COST_PER_MILLION),
      currency: process.env.AI_COST_CURRENCY || "USD",
      reminder: process.env.AI_INPUT_COST_PER_MILLION && process.env.AI_OUTPUT_COST_PER_MILLION
        ? "成本按你在环境变量中配置的每百万 token 单价估算。"
        : "尚未配置模型单价；系统会记录 token，但单位任务成本暂显示为 0。请在 .env 中配置 AI_INPUT_COST_PER_MILLION 与 AI_OUTPUT_COST_PER_MILLION。",
    },
    privacy: "只记录任务类型、模型/能力版本、token、耗时、成功状态和人工修正数量；不保存 API Key、完整提示词或 PDF 原文。",
  });
}
