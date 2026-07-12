import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();
  const node = await prisma.knowledgeNode.findFirst({ where: { id, userId } });
  const excerpt = await prisma.excerpt.findFirst({ where: { id: body.excerptId, userId } });
  if (!node || !excerpt) return NextResponse.json({ error: "节点或摘录不存在。" }, { status: 404 });

  await prisma.excerptKnowledgeNode.upsert({
    where: { excerptId_nodeId: { excerptId: excerpt.id, nodeId: node.id } },
    update: { writingUse: body.writingUse || excerpt.writingUse || null, note: body.note || null },
    create: { excerptId: excerpt.id, nodeId: node.id, writingUse: body.writingUse || excerpt.writingUse || null, note: body.note || null },
  });
  await recalcNodeStatus(node.id);
  return NextResponse.json({ ok: true });
}

async function recalcNodeStatus(nodeId: string) {
  const [paperCount, excerptCount, completed] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
    prisma.knowledgeNode.findUnique({ where: { id: nodeId }, select: { userNote: true, writingUse: true } }),
  ]);
  const status = paperCount > 0 && excerptCount > 0 && completed?.userNote && completed?.writingUse ? "completed" : paperCount >= 3 ? "frequent" : paperCount >= 1 ? "appeared" : "draft";
  await prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount: excerptCount, status, lastLitAt: paperCount || excerptCount ? new Date() : null },
  });
}
