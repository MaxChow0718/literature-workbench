import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { serializeBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";

export async function DELETE(_: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getDefaultUserId();
  const { id } = await context.params;
  const task = await updateBackgroundTask(id, userId, { status: "dismissed" });
  if (!task) return NextResponse.json({ error: "任务不存在。" }, { status: 404 });
  return NextResponse.json({ task: serializeBackgroundTask(task) });
}
