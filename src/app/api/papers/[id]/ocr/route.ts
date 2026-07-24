import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService, type KeyInfo } from "@/lib/ai-service";
import { runPdfOcr } from "@/lib/ocr-service";
import { splitAuthors, syncPaperAuthors } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { assessTextQuality, choosePaperTitle, cleanExtractedText, cleanReadablePageText, extractMetadataFromText, isUsefulMetadataTitle } from "@/lib/text-quality";
import { sanitizeJournalForPaper } from "@/lib/metadata-quality";
import { resolveBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { regenerateGroundedKeyInfo } from "@/lib/grounded-key-info-client";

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

  const backgroundTask = await resolveBackgroundTask(request, {
    userId,
    workspaceId,
    paperId: id,
    kind: "ocr",
    title: `OCR 与全文修复《${paper.title}》`,
    totalItems: 1,
    resultUrl: `/papers/${id}#ocr-action-panel`,
  });

  try {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "ocr",
      paperId: id,
      message: "正在识别扫描页并检查文字层质量。",
    });

  await prisma.paper.update({ where: { id }, data: { ocrStatus: "ocr_running" } });

  const ocr = await runPdfOcr(paper.storageKey, {
    maxPages: Number(body.maxPages) || undefined,
    language: body.language || undefined,
    dpi: Number(body.dpi) || undefined,
  });
  const cleanedText = cleanReadablePageText(ocr.text);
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

  const journal = sanitizeJournalForPaper({
    title: shouldRepairTitle ? title : paper.title,
    fileName: paper.fileName,
    journal: paper.journal || metadata.journal || null,
  });

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "running",
    stage: "verifying",
    paperId: id,
    message: "正在检查页码、题录与 OCR 文本是否可以安全进入阅读和证据链。",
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

  let keyInfo: KeyInfo | null = null;
  let summary: { summary?: string; reviewReminder?: string; provider?: string } | null = null;
  let aiError: string | null = null;
  if (ocr.quality.usable) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "running",
      stage: "ai_analysis",
      paperId: id,
      message: "OCR 文本已经可用，正在重新生成有原文依据的摘要和精读建议。",
    });
    try {
      summary = await aiService.summarizePaper({
        text: sourceTextForAi,
        title: updated.title,
        keywords: updated.keywords || undefined,
      });
      const grounded = await regenerateGroundedKeyInfo(request, id);
      keyInfo = grounded.keyInfo;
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
    } catch (error) {
      aiError = error instanceof Error ? error.message : "AI 精读失败";
      await prisma.aiSuggestion.create({
        data: {
          userId,
          workspaceId,
          paperId: id,
          type: "ai_processing_failed",
          content: JSON.stringify({ title: "OCR 已完成，AI 精读未完成", reason: aiError }),
          reason: aiError,
          sourceText: sourceTextForAi.slice(0, 800),
          status: "pending",
        },
      });
    }
  }

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "completed",
    stage: "completed",
    processedItems: 1,
    totalItems: 1,
    paperId: id,
    resultUrl: `/papers/${id}#ocr-action-panel`,
    message: ocr.quality.usable
      ? aiError
        ? "OCR 已完成且全文可读；AI 精读暂未完成，可稍后在详情页重新生成。"
        : "OCR 已完成，全文与带原文依据的待确认精读建议已经更新。"
      : "OCR 已运行，但文本质量仍不足，请查看原因并调整识别设置。",
    error: ocr.quality.usable ? null : ocr.reason || ocr.quality.reason,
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
    aiError,
    backgroundTaskId: backgroundTask.id,
    reviewReminder: ocr.quality.usable ? "OCR 结果已保存并生成待复核摘要/关键信息。" : "OCR 后文本仍不稳定，建议人工补录摘要或提高扫描质量后重试。",
  });
  } catch (error) {
    await prisma.paper.update({ where: { id }, data: { ocrStatus: "needs_ocr" } }).catch(() => undefined);
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      paperId: id,
      resultUrl: `/papers/${id}#ocr-action-panel`,
      message: "OCR 没有完成，原 PDF 和已有文本仍然保留。",
      error: error instanceof Error ? error.message : "OCR 处理失败",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "OCR 处理失败" }, { status: 500 });
  }
}
