import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

export async function GET() {
  const userId = await getDefaultUserId();
  const folders = await prisma.folder.findMany({
    where: { userId },
    include: { _count: { select: { papers: true } } },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ folders });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const folder = await prisma.folder.create({
    data: {
      userId,
      workspaceId,
      name: body.name,
      parentId: body.parentId || null,
      color: body.color || "#0f766e",
    },
  });
  return NextResponse.json({ folder }, { status: 201 });
}
