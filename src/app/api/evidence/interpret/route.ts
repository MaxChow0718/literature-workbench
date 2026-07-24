import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { aiService } from "@/lib/ai-service";
import { safeCleanValue } from "@/lib/text-quality";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json().catch(() => ({}));
  const paperId = safeCleanValue(body.paperId, "", 80);
  const originalText = safeCleanValue(body.originalText, "", 900);

  if (!paperId || !originalText) {
    return NextResponse.json({ error: "缺少文献或原文证据。" }, { status: 400 });
  }

  const paper = await prisma.paper.findFirst({
    where: { id: paperId, userId },
    select: {
      id: true,
      title: true,
      researchTopic: true,
    },
  });
  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  const result = await aiService.interpretEvidence({
    originalText,
    paperTitle: paper.title,
    researchTopic: paper.researchTopic || undefined,
    contextBefore: safeCleanValue(body.contextBefore, "", 500),
    contextAfter: safeCleanValue(body.contextAfter, "", 500),
    writingUse: safeCleanValue(body.writingUse, "", 40),
  });

  return NextResponse.json({
    ...result,
    source: {
      paperId: paper.id,
      title: paper.title,
      originalText,
      pageNumber: body.pageNumber ? Number(body.pageNumber) || null : null,
    },
  });
}
