import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const claim = await prisma.claim.findFirst({ where: { id, userId } });
  const paper = await prisma.paper.findFirst({ where: { id: body.paperId, userId } });
  if (!claim || !paper) return NextResponse.json({ error: "观点或文献不存在" }, { status: 404 });

  const link = await prisma.evidenceLink.create({
    data: {
      claimId: claim.id,
      paperId: paper.id,
      excerptId: body.excerptId || null,
      originalText: body.originalText || "",
      chineseExplanation: body.explanationZh || body.chineseExplanation || null,
      paperPosition: body.writingUse || body.paperPosition || null,
      relevanceNote: body.relevanceNote || null,
    },
  });

  await prisma.evidence.create({
    data: {
      claimId: claim.id,
      paperId: paper.id,
      excerptId: body.excerptId || null,
      userId,
      workspaceId,
      originalText: body.originalText || "",
      explanationZh: body.explanationZh || body.chineseExplanation || null,
      explanationEn: body.explanationEn || null,
      pageNumber: body.pageNumber ? Number(body.pageNumber) : null,
      writingUse: body.writingUse || body.paperPosition || null,
      credibilityNote: body.credibilityNote || null,
      relationToTopic: body.relevanceNote || null,
      userNote: body.userNote || null,
    },
  });

  return NextResponse.json({ link }, { status: 201 });
}
