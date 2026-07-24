import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { createBackgroundTask, isBackgroundTaskKind, serializeBackgroundTask } from "@/lib/background-tasks";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const { searchParams } = new URL(request.url);
  const activeOnly = searchParams.get("activeOnly") === "true";
  const requestedLimit = Number(searchParams.get("limit") || 8);
  const limit = Math.max(1, Math.min(20, Number.isFinite(requestedLimit) ? requestedLimit : 8));
  const activeStatuses = ["queued", "running"];

  const tasks = await prisma.backgroundTask.findMany({
    where: {
      userId,
      status: activeOnly ? { in: activeStatuses } : { not: "dismissed" },
    },
    orderBy: { updatedAt: "desc" },
    take: activeOnly ? limit : Math.max(limit * 3, 12),
  });

  const sorted = tasks
    .sort((left, right) => statusWeight(right.status) - statusWeight(left.status) || right.updatedAt.getTime() - left.updatedAt.getTime())
    .slice(0, limit);

  return NextResponse.json({
    tasks: sorted.map(serializeBackgroundTask),
    activeCount: tasks.filter((task) => activeStatuses.includes(task.status)).length,
    failedCount: tasks.filter((task) => task.status === "failed").length,
  });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!isBackgroundTaskKind(kind)) {
    return NextResponse.json({ error: "不支持的后台任务类型。" }, { status: 400 });
  }

  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : "后台任务";
  const paperId = typeof body.paperId === "string" && body.paperId.trim() ? body.paperId.trim() : null;
  if (paperId) {
    const ownedPaper = await prisma.paper.findFirst({ where: { id: paperId, userId }, select: { id: true } });
    if (!ownedPaper) return NextResponse.json({ error: "未找到可关联的文献。" }, { status: 404 });
  }
  const resultUrl =
    typeof body.resultUrl === "string" && body.resultUrl.startsWith("/") && !body.resultUrl.startsWith("//") ? body.resultUrl : null;
  const task = await createBackgroundTask({
    userId,
    workspaceId,
    paperId,
    kind,
    title,
    totalItems: Number(body.totalItems) || 0,
    resultUrl,
  });

  return NextResponse.json({ task: serializeBackgroundTask(task) }, { status: 201 });
}

function statusWeight(status: string) {
  if (status === "running") return 4;
  if (status === "queued") return 3;
  if (status === "failed") return 2;
  if (status === "completed") return 1;
  return 0;
}
