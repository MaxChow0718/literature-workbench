import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json().catch(() => ({}));
  const targetNodeId = String(body.targetNodeId || "");
  const relationType = String(body.relationType || "related");
  const description = String(body.description || "").trim() || null;

  if (!targetNodeId || targetNodeId === id) {
    return NextResponse.json({ error: "请选择另一个知识节点建立关系。" }, { status: 400 });
  }

  const [sourceNode, targetNode] = await Promise.all([
    prisma.knowledgeNode.findFirst({ where: { id, userId } }),
    prisma.knowledgeNode.findFirst({ where: { id: targetNodeId, userId } }),
  ]);
  if (!sourceNode || !targetNode) {
    return NextResponse.json({ error: "知识节点不存在，或不属于当前用户。" }, { status: 404 });
  }

  const existing = await prisma.knowledgeEdge.findFirst({
    where: { sourceNodeId: id, targetNodeId },
  });
  const edge = existing
    ? await prisma.knowledgeEdge.update({
        where: { id: existing.id },
        data: { relationType, description },
      })
    : await prisma.knowledgeEdge.create({
        data: { sourceNodeId: id, targetNodeId, relationType, description },
      });

  return NextResponse.json({ edge });
}
