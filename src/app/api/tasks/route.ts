import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { buildWorkbenchTasks } from "@/lib/workbench-tasks";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get("limit") || 12);
  const result = await buildWorkbenchTasks(userId, { limit: Number.isFinite(limit) ? limit : 12 });
  return NextResponse.json(result);
}
