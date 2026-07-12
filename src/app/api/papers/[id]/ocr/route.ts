import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService, type KeyInfo } from "@/lib/ai-service";
import { runPdfOcr } from "@/lib/ocr-service";
import { splitAuthors, syncPaperAuthors } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { assessTextQuality, choosePaperTitle, cleanExtractedText, extractMetadataFromText, isUsefulMetadataTitle } from "@/lib/text-quality";
import { sanitizeJournalForPaper } from "@/lib/metadata-quality";
import { replaceOpenKeyInfoDraft } from "@/lib/key-info-lifecycle.mjs";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json().catch(() => ({}));
  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    include: { authors: true, pageTexts: { orderBy: { pageNumber: "asc" } } },
  });

  if (!paper?.storageKey) {
    return NextResponse.json({ error: "该文献没有可 OCR 的 PDF 文件。" }, { status: 400 });
  }

  await prisma.paper.update({ where: { id }, data: { ocrStatus: "ocr_running" } });

  const ocr = await runPdfOcr(paper.storageKey, {
    maxPages: Number(body.maxPages) || undefined,
    language: body.language || undefined,
    dpi: Number(body.dpi) || undefined,
  });
  const cleanedText = cleanExtractedText(ocr.text);
  const existingText = cleanExtractedText(paper.extractedText || paper.pdfText || "");
  const existingQuality = assessTextQuality(existingText);
  const ocrLooksPartial = Boolean(existingText) && cleanedText.length < existingText.length * 0.75;
  const shouldUseOcrAsFullText = ocr.quality.usable && (!existingText || !existingQuality.usable || !ocrLooksPartial);
  const sourceTextForAi = shouldUseOcrAsFullText ? cleanedText : existingText || cleanedText;
  const metadata = ocr.quality.usable ? extractMetadataFromText(cleanedText, paper.fileName) : extractMetadataFromText("", paper.fileName);
  const title = choosePaperTitle({
    fileName: paper.fileName,
    metadataTitle: metadata.title,
    manualTitle: paper.title,
    textQualityUsable: ocr.quality.usable,
    preferFileName: true,
  });
  const shouldRepairTitle = isUsefulMetadataTitle(title) && (!isUsefulMetadataTitle(paper.title) || title.length > paper.title.length + 4);

  if (shouldUseOcrAsFullText || paper.pageTexts.length === 0) {
    await Promise.all(
      ocr.pages.map((page) =>
        prisma.paperPageText.upsert({
          where: { paperId_pageNumber: { paperId: id, pageNumber: page.pageNumber } },
          update: { content: page.content },
          create: { paperId: id, pageNumber: page.pageNumber, content: page.content },
        }),
      ),
    );
  }

  if (ocr.quality.usable && metadata.authors && paper.authors.length === 0) {
    await syncPaperAuthors(id, splitAuthors(metadata.authors));
  }

  let keyInfo: KeyInfo | null = null;
  let summary: { summary?: string; reviewReminder?: string; provider?: string } | null = null;
  if (ocr.quality.usable) {
    [summary, keyInfo] = await Promise.all([
      aiService.summarizePaper({ text: sourceTextForAi, title: shouldRepairTitle ? title : paper.title, keywords: metadata.keywords || paper.keywords || undefined }),
      aiService.extractKeyInfoFromPaper({ text: sourceTextForAi, title: shouldRepairTitle ? title : paper.title, keywords: metadata.keywords || paper.keywords || undefined }),
    ]);

    await replaceOpenKeyInfoDraft(prisma, {
      userId,
      workspaceId,
      paperId: id,
      resultJson: JSON.stringify(keyInfo),
    });

    await prisma.note.create({
      data: {
        userId,
        workspaceId,
        paperId: id,
        title: "OCR 后自动摘要（待复核）",
        content: [summary.summary, `OCR 语言：${ocr.language}`, `OCR 平均置信度：${ocr.averageConfidence?.toFixed(1) ?? "未知"}`, `复核提示：${summary.reviewReminder}`]
          .filter(Boolean)
          .join("\n\n"),
        noteType: "ai_summary",
      },
    });
  }

  const journal = sanitizeJournalForPaper({
    title: shouldRepairTitle ? title : paper.title,
    fileName: paper.fileName,
    journal: paper.journal || metadata.journal || null,
  });

  const updated = await prisma.paper.update({
    where: { id },
    data: {
      title: shouldRepairTitle ? title : paper.title,
      pdfText: shouldUseOcrAsFullText ? cleanedText : paper.pdfText,
      extractedText: shouldUseOcrAsFullText ? cleanedText : paper.extractedText,
      textExtractedAt: new Date(),
      ocrStatus: ocr.quality.usable ? "ocr_completed" : "needs_ocr",
      abstract: paper.abstract || metadata.abstract || null,
      keywords: paper.keywords || metadata.keywords || null,
      doi: paper.doi || metadata.doi || null,
      journal,
      year: paper.year || metadata.year || null,
    },
  });

  return NextResponse.json({
    paper: updated,
    ocr: {
      pages: ocr.pages.length,
      averageConfidence: ocr.averageConfidence,
      quality: ocr.quality,
      reason: ocr.reason,
      language: ocr.language,
      textPreview: cleanedText.slice(0, 1200),
    },
    keyInfo,
    reviewReminder: ocr.quality.usable ? "OCR 结果已保存并生成待复核摘要/关键信息。" : "OCR 后文本仍不稳定，建议人工补录摘要或提高扫描质量后重试。",
  });
}
