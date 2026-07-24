import { NextResponse } from "next/server";
import { aiService } from "@/lib/ai-service";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { isUsableReaderAssist, normalizeReaderAssistBlocks, normalizeReaderAssistSourceKey } from "@/lib/reader-assist";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({ where: { id, userId }, select: { id: true } });
  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const blocks = normalizeReaderAssistBlocks(body.blocks);
  if (!blocks.length) return NextResponse.json({ error: "当前页没有适合生成中文助读的英文正文段。" }, { status: 400 });

  const existing = await prisma.translation.findMany({
    where: { userId, paperId: id, targetLang: "zh" },
    orderBy: { updatedAt: "desc" },
  });
  const existingBySource = new Map<string, (typeof existing)[number]>();
  for (const item of existing) {
    const key = normalizeReaderAssistSourceKey(item.sourceText);
    if (key && !existingBySource.has(key) && isUsableReaderAssist(item.translatedText)) existingBySource.set(key, item);
  }
  const missing = blocks.filter((item) => !existingBySource.has(normalizeReaderAssistSourceKey(item.text)));
  let ai: Awaited<ReturnType<typeof aiService.explainReadingBlocks>> | null = null;

  if (missing.length) {
    const glossary = await prisma.glossaryTerm.findMany({ where: { userId }, select: { sourceTerm: true, targetTerm: true } });
    ai = await aiService.explainReadingBlocks({ blocks: missing.map(({ id: blockId, text }) => ({ id: blockId, text })), glossary });
    const sourceById = new Map(missing.map((item) => [item.id, item.text]));
    const created = ai.items
      .map((item: { id: string; translatedText: string }) => ({ sourceText: sourceById.get(item.id) || "", translatedText: item.translatedText }))
      .filter((item: { sourceText: string; translatedText: string }) => item.sourceText && isUsableReaderAssist(item.translatedText));
    if (created.length) {
      for (const item of created) {
        const saved = await prisma.translation.upsert({
          where: { paperId_sourceText_targetLang: { paperId: id, sourceText: item.sourceText, targetLang: "zh" } },
          create: { userId, paperId: id, sourceText: item.sourceText, translatedText: item.translatedText, sourceLang: "en", targetLang: "zh" },
          update: { translatedText: item.translatedText, sourceLang: "en", humanReviewed: false },
        });
        existingBySource.set(normalizeReaderAssistSourceKey(saved.sourceText), saved);
      }
    }
  }

  return NextResponse.json({
    items: blocks
      .map((block) => {
        const translation = existingBySource.get(normalizeReaderAssistSourceKey(block.text));
        return translation ? { id: block.id, sourceText: block.text, translatedText: translation.translatedText, pageNumber: block.pageNumber } : null;
      })
      .filter(Boolean),
    ai: {
      provider: ai?.provider || (existing.length ? "本地缓存" : "未生成"),
      fallback: ai?.fallback ?? false,
      message: ai?.fallback ? ai.fallbackReason : missing.length ? "已生成并缓存当前页中文助读。" : "已读取本地缓存的中文助读。",
    },
    reviewReminder: ai?.reviewReminder || "中文助读用于理解，摘录和引用仍以原文及页码为准。",
  });
}
