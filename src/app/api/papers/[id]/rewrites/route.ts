import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();

  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    include: { authors: { include: { author: true }, orderBy: { order: "asc" } } },
  });
  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  const firstAuthor = paper.authors[0]?.author.name ?? "作者待识别";
  const sourceCitation = `${firstAuthor}, ${paper.year ?? "n.d."}《${paper.title}》`;
  const result = await aiService.rewriteAcademicText({
    text: body.sourceText || "",
    mode: body.mode || "保持原意",
    language: body.language || "zh",
    sourceCitation,
  });
  const aiFallback = result.provider === "mock";

  const rewrite = await prisma.rewrite.create({
    data: {
      userId,
      paperId: id,
      excerptId: body.excerptId || null,
      sourceText: body.sourceText || "",
      rewrittenText: body.rewrittenText || result.rewrittenText,
      mode: result.mode,
      language: result.language,
      reason: result.reason,
      sourceCitation,
      isAiGenerated: true,
      reviewStatus: "needs_review",
      reviewRequired: true,
    },
  });

  return NextResponse.json(
    {
      rewrite,
      ai: {
        provider: result.provider,
        fallback: aiFallback,
        message: aiFallback ? "真实 AI 未返回可用改写，当前只是本地兜底草稿；请检查 API Key、Base URL、模型名称和网络状态。" : "真实 AI 已返回改写草稿。",
      },
      reviewReminder: result.reviewReminder,
      source: {
        paperId: paper.id,
        title: paper.title,
        citation: sourceCitation,
        sourceText: body.sourceText || "",
        confidence: 0.68,
        quality: "中",
        note: "改写只基于选中文本，不新增引用；必须由用户确认后才能写入论文草稿。",
      },
    },
    { status: 201 },
  );
}
