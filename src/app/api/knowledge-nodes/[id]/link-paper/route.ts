import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();
  const node = await prisma.knowledgeNode.findFirst({ where: { id, userId } });
  const paper = await prisma.paper.findFirst({ where: { id: body.paperId, userId } });
  if (!node || !paper) return NextResponse.json({ error: "节点或文献不存在。" }, { status: 404 });

  await prisma.paperKnowledgeNode.upsert({
    where: { paperId_nodeId: { paperId: paper.id, nodeId: node.id } },
    update: { relationType: body.relationType || "supports", note: body.note || null },
    create: { paperId: paper.id, nodeId: node.id, relationType: body.relationType || "supports", note: body.note || null },
  });
  await recalcNodeStatus(node.id);
  return NextResponse.json({ ok: true });
}

async function recalcNodeStatus(nodeId: string) {
  const [paperCount, excerptCount] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
  ]);
  const status = paperCount >= 3 ? "frequent" : paperCount >= 1 ? "appeared" : "draft";
  await prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount: excerptCount, status, lastLitAt: paperCount || excerptCount ? new Date() : null },
  });
}
