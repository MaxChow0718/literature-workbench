import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { extractPdfText } from "@/lib/pdf-service";
import { splitAuthors, syncPaperAuthors } from "@/lib/papers";
import { assessTextQuality, choosePaperTitle, cleanExtractedText, extractMetadataFromText, isUsefulMetadataTitle } from "@/lib/text-quality";
import { sanitizeJournalForPaper } from "@/lib/metadata-quality";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function POST(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({ where: { id, userId } });
  if (!paper?.storageKey) return NextResponse.json({ error: "该文献没有可解析的 PDF。" }, { status: 400 });

  const extracted = await extractPdfText(paper.storageKey);
  const cleanedText = cleanExtractedText(extracted.text);
  const quality = withExtractionQuality(assessTextQuality(cleanedText), extracted.extraction);
  const metadata = extractMetadataFromText(extracted.metadataText || cleanedText, paper.fileName);
  const usableText = quality.usable ? cleanedText : null;
  const keepExistingOcrText = !quality.usable && paper.ocrStatus === "ocr_completed";
  const repairedTitle = choosePaperTitle({
    fileName: paper.fileName,
    metadataTitle: metadata.title,
    textQualityUsable: quality.usable,
    preferFileName: true,
    total: 2,
  });
  const shouldRepairTitle =
    quality.usable &&
    isUsefulMetadataTitle(repairedTitle) &&
    shouldReplacePaperTitle(paper.title, repairedTitle);
  const journal = sanitizeJournalForPaper({
    title: shouldRepairTitle ? repairedTitle : paper.title,
    fileName: paper.fileName,
    journal: paper.journal || (quality.usable ? metadata.journal : null),
  });

  const updated = await prisma.paper.update({
    where: { id },
    data: {
      title: shouldRepairTitle ? repairedTitle : paper.title,
      pdfText: usableText ?? (keepExistingOcrText ? paper.pdfText : null),
      extractedText: usableText ?? (keepExistingOcrText ? paper.extractedText : null),
      textExtractedAt: usableText ? new Date() : paper.textExtractedAt,
      ocrStatus: quality.usable ? "not_needed" : "needs_ocr",
      abstract: paper.abstract || (quality.usable ? metadata.abstract : null),
      keywords: paper.keywords || (quality.usable ? metadata.keywords : null),
      doi: paper.doi || metadata.doi || null,
      journal,
      year: paper.year || metadata.year || null,
    },
  });

  if (quality.usable && metadata.authors) {
    const existingAuthorCount = await prisma.paperAuthor.count({ where: { paperId: id } });
    if (existingAuthorCount === 0) await syncPaperAuthors(id, splitAuthors(metadata.authors));
  }

  if (quality.usable) {
    await Promise.all(
      extracted.pages.map((page) => {
        const content = page.content.trim();
        return prisma.paperPageText.upsert({
          where: { paperId_pageNumber: { paperId: id, pageNumber: page.pageNumber } },
          update: { content },
          create: { paperId: id, pageNumber: page.pageNumber, content },
        });
      }),
    );
  }

  return NextResponse.json({
    paper: updated,
    extracted: { ...extracted, text: usableText || "" },
    quality,
    textLength: (usableText || "").length,
    pageCount: extracted.pages.length,
    reviewReminder: quality.usable
      ? `已提取 ${extracted.pages.length} 页、${(usableText || "").length} 字可读文本。`
      : `PDF 文字层质量不足：${quality.reason}。建议运行 OCR 或从 PDF 原文复制关键段落。`,
  });
}

function shouldReplacePaperTitle(currentTitle: string | null, repairedTitle: string) {
  const current = (currentTitle || "").trim();
  if (!current) return true;
  if (!isUsefulMetadataTitle(current)) return true;
  if (current === repairedTitle) return false;
  if (current.length > 80 && /[，,。；;：:]/.test(current)) return true;
  if (current.length > 50 && /^(在|由于|通过|因此|首先|其次|第三|本文|本研究|结果表明)/.test(current)) return true;
  return false;
}

function withExtractionQuality(
  quality: ReturnType<typeof assessTextQuality>,
  extraction: { qualityUsable?: boolean; qualityScore?: number; qualityReason?: string },
) {
  if (extraction.qualityUsable === false) {
    return {
      ...quality,
      usable: false,
      score: Math.min(quality.score, extraction.qualityScore ?? quality.score),
      reason: extraction.qualityReason || quality.reason,
    };
  }
  return quality;
}
