import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { parseTags, splitAuthors, syncPaperAuthors } from "@/lib/papers";
import { removeStoredPdf } from "@/lib/storage";
import { assessTextQuality, choosePaperTitle, cleanExtractedText, extractMetadataFromText, filenameTitle, isLikelyMojibake, isUsefulMetadataTitle } from "@/lib/text-quality";
import { extractFirstPageTitleWithOcr } from "@/lib/ocr-service";
import { extractPdfText } from "@/lib/pdf-service";
import { aiService } from "@/lib/ai-service";
import { isReliableInsight } from "@/lib/paper-insights";
import { isSuspiciousJournalForPaper, sanitizeJournalForPaper } from "@/lib/metadata-quality";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  if (!paperIds.length) return NextResponse.json({ error: "请选择文献。" }, { status: 400 });

  const papers = await prisma.paper.findMany({
    where: { userId, id: { in: paperIds } },
    select: { id: true, title: true, fileName: true, storageKey: true, pdfText: true, extractedText: true, abstract: true, journal: true, year: true, doi: true, keywords: true },
  });
  const ids = papers.map((paper) => paper.id);

  if (body.folderId !== undefined || body.status || body.readingStatus) {
    await prisma.paper.updateMany({
      where: { userId, id: { in: ids } },
      data: {
        folderId: body.folderId || undefined,
        status: body.status || undefined,
        readingStatus: body.status || body.readingStatus || undefined,
      },
    });
  }

  const tagNames = parseTags(body.tags);
  for (const name of tagNames) {
    const tag = await prisma.tag.upsert({
      where: { userId_name: { userId, name } },
      update: { workspaceId },
      create: { userId, workspaceId, name, color: "#2563eb" },
    });
    for (const paperId of ids) {
      await prisma.paperTag.upsert({
        where: { paperId_tagId: { paperId, tagId: tag.id } },
        update: {},
        create: { paperId, tagId: tag.id },
      });
    }
  }

  if (body.repairText) {
    for (const paper of papers) {
      await repairTextAndMetadataForPaper(paper, userId, workspaceId);
    }
  }

  if (body.renameFromFileName || body.repairTitles) {
    await Promise.all(
      papers
        .filter((paper) => paper.fileName)
        .map(async (paper) => {
          if (!body.repairTitles) {
            await prisma.paper.update({
              where: { id: paper.id },
              data: { title: filenameTitle(paper.fileName) },
            });
            return;
          }

          const repaired = await repairMetadataForPaper(paper);
          const repairedJournal = shouldReplaceMetadataValue(repaired.metadata.journal, 90, paper)
            ? null
            : sanitizeJournalForPaper({ title: repaired.title || paper.title, fileName: paper.fileName, journal: repaired.metadata.journal });
          const repairedYear = repaired.metadata.year ?? (shouldClearYear(paper) ? null : paper.year);
          await prisma.paper.update({
            where: { id: paper.id },
            data: {
              title: repaired.title,
              abstract: shouldReplaceMetadataValue(paper.abstract, 1200, paper) ? repaired.metadata.abstract || null : paper.abstract,
              journal: shouldReplaceMetadataValue(paper.journal, 90, paper) ? repairedJournal || null : paper.journal,
              year: repairedYear || null,
              doi: paper.doi || repaired.metadata.doi || null,
              keywords: shouldReplaceMetadataValue(paper.keywords, 360, paper) ? repaired.metadata.keywords || null : paper.keywords,
            },
          });

          if (repaired.metadata.authors) {
            await syncPaperAuthors(paper.id, splitAuthors(repaired.metadata.authors));
          }
        }),
    );
  }

  return NextResponse.json({ ok: true, count: ids.length });
}

function shouldReplaceMetadataValue(value?: string | null, maxLength = 260, paper?: { title?: string | null; fileName?: string | null }) {
  if (!value) return true;
  if (isLikelyMojibake(value)) return true;
  if (value.length > maxLength) return true;
  if (maxLength <= 100 && value.length > 18 && /[，,。、。；;]/.test(value)) return true;
  if (maxLength <= 100 && isSuspiciousJournalForPaper({ title: paper?.title, fileName: paper?.fileName, journal: value })) return true;
  return /基金|项目|资助|作者简介|通讯作者|研究方向|教授|讲师|硕士研究生|博士研究生|摘要|关键词|doi\s*:|http|www\./i.test(value);
}

function shouldClearYear(paper: { fileName: string | null; pdfText: string | null; extractedText: string | null; year?: number | null }) {
  if (!paper.year) return false;
  if (paper.year > new Date().getFullYear() + 1) return true;
  if (paper.fileName && new RegExp(String(paper.year)).test(paper.fileName)) return false;
  if (paper.fileName && new RegExp(`${paper.year}\\s*[~～—–-]\\s*(?:19|20)\\d{2}|(?:19|20)\\d{2}\\s*[~～—–-]\\s*${paper.year}`).test(paper.fileName)) return true;
  const firstLines = cleanExtractedText(paper.pdfText || paper.extractedText || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);
  const first = firstLines[0] || "";
  if (/^(一|1)[、.．]?\s*(引\s*言|绪\s*论)|^introduction$/i.test(first)) return true;
  if (/^[A-Z][A-Za-z]+$/.test(first) && firstLines.some((line) => /\b(19|20)\d{2}\b/.test(line))) return true;
  return false;
}

async function repairMetadataForPaper(paper: { title?: string | null; fileName: string | null; storageKey: string | null; pdfText: string | null; extractedText: string | null }) {
  let metadataText = paper.pdfText || paper.extractedText || "";
  let text = cleanExtractedText(metadataText);
  let extractionQuality: { qualityUsable?: boolean; qualityScore?: number; qualityReason?: string } | null = null;
  if (paper.storageKey) {
    try {
      const extracted = await withTimeout(extractPdfText(paper.storageKey), 45000, "PDF 重新解析超时");
      metadataText = extracted.metadataText || extracted.text;
      text = cleanExtractedText(extracted.text);
      extractionQuality = extracted.extraction;
    } catch {
      // Keep the existing text fallback if the original PDF cannot be read.
    }
  }
  const quality = withExtractionQuality(assessTextQuality(text), extractionQuality);
  const metadata = quality.usable ? extractMetadataFromText(metadataText, paper.fileName) : extractMetadataFromText("", paper.fileName);
  if (!quality.usable && paper.storageKey && !isUsefulMetadataTitle(metadata.title)) {
    const ocrTitle = await extractFirstPageTitleWithOcr(paper.storageKey);
    if (ocrTitle.title) metadata.title = ocrTitle.title;
  }
  const repairedTitle = choosePaperTitle({
    fileName: paper.fileName,
    metadataTitle: metadata.title,
    textQualityUsable: quality.usable,
    preferFileName: true,
    total: 2,
  });
  const currentTitle = String(paper.title || "");
  return {
    title:
      isUsefulMetadataTitle(repairedTitle) && isProbablyFilenameTitle(currentTitle, paper.fileName)
        ? repairedTitle
        : isUsefulMetadataTitle(repairedTitle)
          ? repairedTitle
          : isUsefulMetadataTitle(paper.title)
            ? paper.title || repairedTitle
            : repairedTitle,
    metadata,
  };
}

async function repairTextAndMetadataForPaper(paper: {
  id: string;
  title?: string | null;
  fileName: string | null;
  storageKey: string | null;
  pdfText: string | null;
  extractedText: string | null;
  abstract?: string | null;
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  keywords?: string | null;
}, userId: string, workspaceId: string | null) {
  let text = cleanExtractedText(paper.pdfText || paper.extractedText || "");
  let metadataText = paper.pdfText || paper.extractedText || "";
  let pages: { pageNumber: number; content: string }[] = [];
  let extractionQuality: { qualityUsable?: boolean; qualityScore?: number; qualityReason?: string } | null = null;

  if (paper.storageKey) {
    try {
      const extracted = await withTimeout(extractPdfText(paper.storageKey), 45000, "PDF 重新解析超时");
      metadataText = extracted.metadataText || extracted.text;
      text = cleanExtractedText(extracted.text);
      extractionQuality = extracted.extraction;
      pages = extracted.pages
        .map((page) => ({ pageNumber: page.pageNumber, content: page.content.trim() }))
        .filter((page) => page.content.length > 0);
    } catch {
      pages = [];
    }
  }

  const quality = withExtractionQuality(assessTextQuality(text), extractionQuality);
  const metadata = quality.usable ? extractMetadataFromText(metadataText, paper.fileName) : extractMetadataFromText("", paper.fileName);
  const repairedTitle = choosePaperTitle({
    fileName: paper.fileName,
    metadataTitle: metadata.title,
    textQualityUsable: quality.usable,
    preferFileName: true,
    total: 2,
  });
  const currentTitle = String(paper.title || "");
  const shouldRepairTitle =
    isUsefulMetadataTitle(repairedTitle) &&
    (!isUsefulMetadataTitle(currentTitle) || isWeakPaperTitle(currentTitle, paper.fileName) || repairedTitle.length > currentTitle.length + 4 || isProbablyFilenameTitle(currentTitle, paper.fileName));
  const finalTitle = shouldRepairTitle ? repairedTitle : paper.title || repairedTitle || filenameTitle(paper.fileName) || "待识别文献";
  const finalKeywords = shouldReplaceMetadataValue(paper.keywords, 360, paper) ? metadata.keywords || paper.keywords || null : paper.keywords;
  const keyInfo = quality.usable
    ? await aiService.extractKeyInfoFromPaper({
        text,
        title: finalTitle,
        keywords: finalKeywords || undefined,
      })
    : null;

  await prisma.paper.update({
    where: { id: paper.id },
    data: {
      title: finalTitle,
      pdfText: quality.usable ? text : paper.pdfText || text || null,
      extractedText: quality.usable ? text : paper.extractedText || text || null,
      textExtractedAt: new Date(),
      ocrStatus: quality.usable ? "not_needed" : "needs_ocr",
      abstract: shouldReplaceMetadataValue(paper.abstract, 1200, paper) ? metadata.abstract || paper.abstract || null : paper.abstract,
      journal: shouldReplaceMetadataValue(paper.journal, 90, paper) ? metadata.journal || paper.journal || null : paper.journal,
      year: paper.year || metadata.year || null,
      doi: paper.doi || metadata.doi || null,
      keywords: finalKeywords,
      ...(keyInfo
        ? {
            researchTopic: actionableValue(keyInfo.researchTopic, "researchTopic", finalTitle),
            researchObject: actionableValue(keyInfo.researchObject, "researchObject", finalTitle),
            researchRegion: actionableValue(keyInfo.researchRegion, "researchRegion", finalTitle),
            dataSources: actionableValue(keyInfo.dataSources, "dataSources", finalTitle),
            researchMethod: actionableValue(keyInfo.researchMethods, "researchMethods", finalTitle),
            theoreticalBases: actionableValue(keyInfo.theoreticalBases, "theoreticalBases", finalTitle),
            coreVariables: actionableValue(keyInfo.coreVariables, "coreVariables", finalTitle),
            researchHypotheses: actionableValue(keyInfo.researchHypotheses, "researchHypotheses", finalTitle),
            mainArguments: actionableValue(keyInfo.mainArguments, "mainArguments", finalTitle),
            secondaryArguments: actionableValue(keyInfo.secondaryArguments, "secondaryArguments", finalTitle),
            mainFindings: actionableValue(keyInfo.mainFindings, "mainFindings", finalTitle),
            academicContribution: actionableValue(keyInfo.academicContribution, "academicContribution", finalTitle),
            researchGaps: actionableValue(keyInfo.researchGaps, "researchGaps", finalTitle),
            futureDirections: actionableValue(keyInfo.futureDirections, "futureDirections", finalTitle),
            innovations: actionableValue(keyInfo.innovations, "innovations", finalTitle),
            limitations: actionableValue(keyInfo.limitations, "limitations", finalTitle),
            quotableStatements: actionableValue(keyInfo.quotableStatements, "quotableStatements", finalTitle),
            relevanceToUser: actionableValue(keyInfo.relevanceToUser, "relevanceToUser", finalTitle),
          }
        : {}),
    },
  });

  if (keyInfo) {
    await prisma.keyInfoExtraction.updateMany({
      where: { userId, paperId: paper.id, status: "pending" },
      data: { status: "superseded" },
    });

    await prisma.keyInfoExtraction.create({
      data: {
        userId,
        workspaceId,
        paperId: paper.id,
        resultJson: JSON.stringify(keyInfo),
        status: "pending",
        aiGenerated: true,
      },
    });
  }

  if (quality.usable && metadata.authors) {
    await syncPaperAuthors(paper.id, splitAuthors(metadata.authors));
  }

  if (pages.length) {
    await Promise.all(
      pages.map((page) =>
        prisma.paperPageText.upsert({
          where: { paperId_pageNumber: { paperId: paper.id, pageNumber: page.pageNumber } },
          update: { content: page.content },
          create: { paperId: paper.id, pageNumber: page.pageNumber, content: page.content },
        }),
      ),
    );
  }
}

function actionableValue(value?: string | null, field = "general", title?: string | null) {
  const cleaned = String(value || "").trim();
  if (!cleaned) return undefined;
  if (/待识别|待人工确认|未可靠识别|文本质量不足|暂不生成|需要 OCR|无法可靠|人工判断/.test(cleaned)) return undefined;
  if (!isReliableInsight(cleaned, field, title)) return undefined;
  return cleaned;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isWeakPaperTitle(title?: string | null, fileName?: string | null) {
  const text = String(title || "").trim();
  const file = filenameTitle(fileName);
  if (!text) return true;
  if (!isUsefulMetadataTitle(text)) return true;
  if (/^(sr proof read|proof read|download|fulltext|paper|document|unknown|untitled|待识别文献)/i.test(text)) return true;
  if (/路径优化引言|加工[①②③④⑤⑥⑦⑧⑨⑩]|节约流通成本|党的.*以来.*党中央|E-GOVERNMENT\s*\d{4}年|Study\s*&\s*Exploration/i.test(text)) return true;
  if (/[，,。；;]/.test(text) && text.length > 60) return true;
  if (file && /[\u4e00-\u9fff]/.test(file) && /[A-Za-z]/.test(text) && text.length < 60 && !/[A-Za-z]/.test(file)) return true;
  return false;
}

function isProbablyFilenameTitle(title?: string | null, fileName?: string | null) {
  const current = normalizeTitleForCompare(title);
  const fromFile = normalizeTitleForCompare(filenameTitle(fileName));
  if (!current || !fromFile) return false;
  if (current === fromFile) return true;
  return /proofread|srproof|worldbankresearchobserver|cnki|download|fulltext/i.test(current);
}

function normalizeTitleForCompare(value?: string | null) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function withExtractionQuality(
  quality: ReturnType<typeof assessTextQuality>,
  extraction: { qualityUsable?: boolean; qualityScore?: number; qualityReason?: string } | null,
) {
  if (extraction?.qualityUsable === false) {
    return {
      ...quality,
      usable: false,
      score: Math.min(quality.score, extraction.qualityScore ?? quality.score),
      reason: extraction.qualityReason || quality.reason,
    };
  }
  return quality;
}

export async function DELETE(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const paperIds = Array.isArray(body.paperIds) ? body.paperIds : [];
  if (!paperIds.length) return NextResponse.json({ error: "请选择要删除的文献。" }, { status: 400 });

  const papers = await prisma.paper.findMany({
    where: { userId, id: { in: paperIds } },
    select: { id: true, storageKey: true },
  });
  const ids = papers.map((paper) => paper.id);

  if (!ids.length) return NextResponse.json({ error: "没有找到可删除的文献。" }, { status: 404 });

  await prisma.paper.deleteMany({ where: { userId, id: { in: ids } } });
  await Promise.all(papers.map((paper) => removeStoredPdf(paper.storageKey)));

  return NextResponse.json({ ok: true, count: ids.length });
}
