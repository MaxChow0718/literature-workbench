import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();

  const notes = await prisma.note.findMany({
    where: { paperId: id, userId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ notes });
}

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();

  const paper = await prisma.paper.findFirst({ where: { id, userId } });
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const note = await prisma.note.create({
    data: {
      userId,
      workspaceId,
      paperId: id,
      title: body.title || null,
      content: body.content || "",
      noteType: body.noteType || "reading",
      pageNumber: body.pageNumber ? Number(body.pageNumber) : null,
    },
  });

  return NextResponse.json({ note }, { status: 201 });
}
