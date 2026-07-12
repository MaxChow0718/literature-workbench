import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

export async function GET() {
  const userId = await getDefaultUserId();
  const tags = await prisma.tag.findMany({
    where: { userId },
    include: { _count: { select: { papers: true } } },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ tags });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const tag = await prisma.tag.upsert({
    where: { userId_name: { userId, name: body.name } },
    update: { color: body.color || undefined, workspaceId },
    create: { userId, workspaceId, name: body.name, color: body.color || "#2563eb" },
  });
  return NextResponse.json({ tag }, { status: 201 });
}
