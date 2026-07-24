import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { extractPdfText } from "@/lib/pdf-service";
import { splitAuthors, syncPaperAuthors } from "@/lib/papers";
import {
  assessTextQuality,
  chooseBestMetadataTitle,
  choosePaperTitle,
  cleanExtractedText,
  extractMetadataFromText,
  inferAcademicLanguage,
  inferPublicationKind,
  isLikelyCorruptedAuthorList,
  isLikelyCorruptedPaperTitle,
  isUsefulMetadataTitle,
} from "@/lib/text-quality";
import { sanitizeJournalForPaper } from "@/lib/metadata-quality";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function POST(_: Request, context: Context) {
  const requestStartedAt = performance.now();
  const debugPdf = process.env.WORKBENCH_DEBUG_PDF === "1";
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    include: { authors: { include: { author: true }, orderBy: { order: "asc" } } },
  });
  if (!paper?.storageKey) return NextResponse.json({ error: "该文献没有可解析的 PDF。" }, { status: 400 });

  const extracted = await extractPdfText(paper.storageKey);
  const extractionMs = performance.now() - requestStartedAt;
  if (debugPdf) console.info(`[pdf-text] route ${id} extraction ready in ${extractionMs.toFixed(0)}ms`);
  const cleanedText = cleanExtractedText(extracted.text);
  const quality = withExtractionQuality(assessTextQuality(cleanedText), extracted.extraction);
  const existingText = cleanExtractedText(paper.extractedText || paper.pdfText || "");
  const existingQuality = assessTextQuality(existingText);
  const layoutMetadata = extractMetadataFromText(extracted.metadataText || extracted.text, paper.fileName);
  const readableMetadata = extractMetadataFromText(cleanedText, paper.fileName);
  const metadata = {
    ...readableMetadata,
    ...layoutMetadata,
    title: chooseBestMetadataTitle(layoutMetadata.title, readableMetadata.title),
    authors: layoutMetadata.authors || readableMetadata.authors,
    abstract: layoutMetadata.abstract || readableMetadata.abstract,
    keywords: layoutMetadata.keywords || readableMetadata.keywords,
    doi: layoutMetadata.doi || readableMetadata.doi,
    year: layoutMetadata.year || readableMetadata.year,
    journal: layoutMetadata.journal || readableMetadata.journal,
  };
  const usableText = quality.usable ? cleanedText : null;
  const keepExistingOcrText = !quality.usable && paper.ocrStatus === "ocr_completed";
  const keepExistingReadableText = !quality.usable && existingQuality.usable;
  const persistedFallbackText = keepExistingOcrText || keepExistingReadableText ? existingText : null;
  const savedText = usableText ?? persistedFallbackText ?? "";
  const nextOcrStatus = quality.usable
    ? "not_needed"
    : keepExistingOcrText || (keepExistingReadableText && paper.ocrStatus === "ocr_completed")
      ? "ocr_completed"
      : "needs_ocr";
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
  const publicationKind = metadata.publicationKind || inferPublicationKind({
    fileName: paper.fileName,
    title: shouldRepairTitle ? repairedTitle : paper.title,
    source: paper.publisher,
    text: savedText.slice(0, 8_000),
  });
  const journal = sanitizeJournalForPaper({
    title: shouldRepairTitle ? repairedTitle : paper.title,
    fileName: paper.fileName,
    journal: publicationKind === "journal-article" ? paper.journal || (quality.usable ? metadata.journal : null) : null,
  });

  const updated = await prisma.paper.update({
    where: { id },
    data: {
      title: shouldRepairTitle ? repairedTitle : paper.title,
      pdfText: savedText || null,
      extractedText: savedText || null,
      textExtractedAt: usableText ? new Date() : paper.textExtractedAt,
      ocrStatus: nextOcrStatus,
      abstract: paper.abstract || (quality.usable ? metadata.abstract : null),
      keywords: paper.keywords || (quality.usable ? metadata.keywords : null),
      doi: paper.doi || null,
      journal,
      year: paper.year || metadata.year || null,
      language: inferAcademicLanguage(shouldRepairTitle ? repairedTitle : paper.title, paper.abstract || metadata.abstract, usableText ?? persistedFallbackText),
    },
  });
  const paperUpdateMs = performance.now() - requestStartedAt - extractionMs;
  if (debugPdf) console.info(`[pdf-text] route ${id} paper updated`);

  if (quality.usable) {
    const existingAuthors = paper.authors.map((item) => item.author.name).join("; ");
    const existingAuthorsCorrupted = Boolean(existingAuthors) && isLikelyCorruptedAuthorList(existingAuthors);
    const candidateAuthors = metadata.authors && !isLikelyCorruptedAuthorList(metadata.authors) ? metadata.authors : "";
    if (!existingAuthors || existingAuthorsCorrupted) {
      // Clear polluted rows even when this extraction cannot recover a safe replacement.
      await syncPaperAuthors(id, candidateAuthors ? splitAuthors(candidateAuthors) : []);
    }
  }
  if (debugPdf) console.info(`[pdf-text] route ${id} authors checked`);

  if (quality.usable) {
    const pageData = extracted.pages
      .map((page) => ({ paperId: id, pageNumber: page.pageNumber, content: page.content.trim() }))
      .filter((page) => page.content.length > 0);
    if (pageData.length) {
      if (debugPdf) console.info(`[pdf-text] route ${id} replacing ${pageData.length} page rows`);
      await prisma.$transaction([
        prisma.paperPageText.deleteMany({ where: { paperId: id } }),
        prisma.paperPageText.createMany({ data: pageData }),
      ]);
      if (debugPdf) console.info(`[pdf-text] route ${id} page rows replaced`);
    }
  }
  const totalMs = performance.now() - requestStartedAt;
  if (debugPdf) {
    const remainingMs = Math.max(0, totalMs - extractionMs - paperUpdateMs);
    console.info(
      `[pdf-text] route ${id} extraction ${extractionMs.toFixed(0)}ms update ${paperUpdateMs.toFixed(0)}ms authors+pages ${remainingMs.toFixed(0)}ms total ${totalMs.toFixed(0)}ms`,
    );
  }

  return NextResponse.json({
    paper: updated,
    extracted: { ...extracted, text: savedText },
    quality,
    textLength: savedText.length,
    pageCount: extracted.pages.length,
    timings: {
      extractionMs: Math.round(extractionMs),
      totalMs: Math.round(totalMs),
    },
    reviewReminder: quality.usable
      ? `已提取 ${extracted.pages.length} 页、${savedText.length} 字可读文本。`
      : `${keepExistingReadableText ? "新解析未通过，已保留原有可读正文。" : "PDF 文字层质量不足。"}${quality.reason}。建议运行 OCR 或从 PDF 原文复制关键段落。`,
  });
}

function shouldReplacePaperTitle(currentTitle: string | null, repairedTitle: string) {
  const current = (currentTitle || "").trim();
  if (!current) return true;
  if (!isUsefulMetadataTitle(current)) return true;
  if (isLikelyCorruptedPaperTitle(current)) return true;
  if (current === repairedTitle) return false;
  const currentCompact = current.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
  const repairedCompact = repairedTitle.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
  if (repairedCompact.startsWith(currentCompact) && repairedCompact.length >= currentCompact.length + 6) return true;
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
