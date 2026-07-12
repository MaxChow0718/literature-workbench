import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();

  const excerpts = await prisma.excerpt.findMany({
    where: { paperId: id, userId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ excerpts });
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

  const excerpt = await prisma.excerpt.create({
    data: {
      userId,
      workspaceId,
      paperId: id,
      content: body.content || "",
      pageNumber: body.pageNumber ? Number(body.pageNumber) : null,
      contextBefore: body.contextBefore || null,
      contextAfter: body.contextAfter || null,
      sourceSection: body.sourceSection || null,
      comment: body.comment || null,
      note: body.note || null,
      tagText: body.tagText || null,
      tags: body.tags || body.tagText || null,
      writingUse: body.writingUse || null,
      isKeySentence: Boolean(body.isKeySentence),
    },
  });

  return NextResponse.json({ excerpt }, { status: 201 });
}
