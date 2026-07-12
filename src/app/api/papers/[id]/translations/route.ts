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
  if (!paper) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }

  const glossary = await prisma.glossaryTerm.findMany({ where: { userId } });
  const result = await aiService.translateText(body.sourceText || "", body.sourceLang || "en", body.targetLang || "zh", glossary);

  const translation = await prisma.translation.create({
    data: {
      userId,
      paperId: id,
      excerptId: body.excerptId || null,
      sourceText: body.sourceText || "",
      translatedText: body.translatedText || result.translatedText,
      sourceLang: result.sourceLang,
      targetLang: result.targetLang,
      glossaryApplied: result.glossaryApplied.length ? result.glossaryApplied.join("; ") : null,
    },
  });

  const sourceCitation = buildSourceCitation(paper);
  const aiMeta = result as typeof result & { attemptedProvider?: string; fallback?: boolean; fallbackReason?: string };
  const aiFallback = aiMeta.fallback ?? result.provider === "mock";

  return NextResponse.json(
    {
      translation,
      ai: {
        provider: result.provider,
        attemptedProvider: aiMeta.attemptedProvider || result.provider,
        fallback: aiFallback,
        message:
          aiFallback
            ? `真实 AI 未返回可用译文：${aiMeta.fallbackReason || "请检查 API Key、Base URL、模型名称和网络状态。"}`
            : "真实 AI 已返回译文。",
      },
      reviewReminder: result.reviewReminder,
      source: {
        paperId: paper.id,
        title: paper.title,
        citation: sourceCitation,
        sourceText: body.sourceText || "",
        confidence: 0.72,
        quality: result.provider === "mock" ? "待核对" : "中",
        note: result.provider === "mock" ? "真实 AI 未返回，当前内容不能当作正式翻译。" : "翻译只处理选中文本，来源为当前文献；译文需要人工复核。",
      },
    },
    { status: 201 },
  );
}

function buildSourceCitation(paper: { title: string; year?: number | null; authors: { author: { name: string } }[] }) {
  const firstAuthor = paper.authors[0]?.author.name || "作者待识别";
  return `${firstAuthor}, ${paper.year ?? "n.d."}《${paper.title}》`;
}
