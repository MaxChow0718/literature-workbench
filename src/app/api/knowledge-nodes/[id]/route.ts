import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();
  const existing = await prisma.knowledgeNode.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "节点不存在。" }, { status: 404 });

  const node = await prisma.knowledgeNode.update({
    where: { id },
    data: {
      title: body.title ?? undefined,
      type: body.type ?? undefined,
      description: body.description ?? undefined,
      userNote: body.userNote ?? undefined,
      writingUse: body.writingUse ?? undefined,
      researchQuestion: body.researchQuestion ?? undefined,
      status: body.status ?? (body.confirmedByUser ? "appeared" : undefined),
      confirmedByUser: body.confirmedByUser ?? undefined,
      aiSuggested: body.aiSuggested ?? undefined,
    },
  });
  return NextResponse.json({ node });
}

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const existing = await prisma.knowledgeNode.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "节点不存在。" }, { status: 404 });
  await prisma.knowledgeNode.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
