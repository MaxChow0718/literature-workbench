import path from "node:path";
import { writeFile } from "node:fs/promises";
import AdmZip from "adm-zip";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUser, getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { createPaper, parseTags, paperDetailInclude, paperListSelect, serializePaper } from "@/lib/papers";
import { createStorageKey, storagePathForKey } from "@/lib/storage";
import { extractPdfText } from "@/lib/pdf-service";
import {
  assessTextQuality,
  chooseBestMetadataTitle,
  choosePaperTitle,
  cleanExtractedText,
  cleanReadablePageText,
  extractMetadataFromText,
  filenameTitle,
  inferAcademicLanguage,
  inferPublicationKind,
  isLikelyCorruptedAuthorList,
  isLikelyCorruptedPaperTitle,
  isUsefulFileTitle,
  isUsefulMetadataTitle,
  safeCleanValue,
  type MetadataGuess,
  type TextQuality,
} from "@/lib/text-quality";
import { collectKnowledgeNodeCandidates } from "@/lib/knowledge-extraction";
import { isReliableInsight } from "@/lib/paper-insights";
import { extractFirstPageTitleWithOcr, runPdfOcr } from "@/lib/ocr-service";
import { sanitizeJournalForPaper } from "@/lib/metadata-quality";
import { inspectPublicationJournalIntegrity, inspectPublicationYearIntegrity } from "@/lib/metadata-integrity.mjs";
import { createBackgroundTask, updateBackgroundTask } from "@/lib/background-tasks";
import { regenerateGroundedKeyInfo } from "@/lib/grounded-key-info-client";
import {
  assertDirectUploadSize,
  assertExtractedPdfSize,
  assertZipManifestSafe,
  uploadSafetyLimits,
} from "@/lib/upload-safety.mjs";

export const runtime = "nodejs";

type UploadItem = {
  fileName: string;
  mimeType: string;
  fileSize: number;
  buffer: Buffer;
};

type UploadError = {
  fileName: string;
  error: string;
};

type ProcessingStepStatus = "done" | "warning" | "failed" | "pending";

type UploadProcessingStep = {
  id: string;
  label: string;
  status: ProcessingStepStatus;
  detail: string;
};

type UploadProcessingResult = {
  fileName: string;
  paperId: string;
  title: string;
  titleSource: string;
  textQuality: Pick<TextQuality, "usable" | "score" | "reason" | "length">;
  ocrStatus: string;
  metadata: {
    title?: string;
    authors?: string;
    journal?: string;
    year?: number;
    doi?: string;
    keywords?: string;
    abstract?: string;
    publicationKind?: MetadataGuess["publicationKind"];
  };
  missingFields: string[];
  steps: UploadProcessingStep[];
  nextAction: string;
  needsReview: boolean;
};

type PaperUploadSummary = {
  id: string;
  title: string;
  abstract?: string | null;
  journal?: string | null;
  publisher?: string | null;
  year?: number | null;
  doi?: string | null;
  keywords?: string | null;
  fileName?: string | null;
  authors?: { author: { name: string } }[];
};

type UploadTaskReporter = (input: {
  stage: string;
  message: string;
  paperId?: string | null;
  resultUrl?: string | null;
}) => Promise<void>;

export async function GET(request: Request) {
  const user = await getDefaultUser();
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const status = searchParams.get("status")?.trim();
  const tag = searchParams.get("tag")?.trim();
  const folderId = searchParams.get("folderId")?.trim();
  const method = searchParams.get("method")?.trim();
  const theory = searchParams.get("theory")?.trim();
  const year = searchParams.get("year")?.trim();
  const journal = searchParams.get("journal")?.trim();
  const sort = searchParams.get("sort") ?? "updated";

  const papers = await prisma.paper.findMany({
    where: {
      userId: user.id,
      ...(status ? { status } : {}),
      ...(folderId ? { folderId } : {}),
      ...(method ? { researchMethod: { contains: method } } : {}),
      ...(theory ? { theoreticalBases: { contains: theory } } : {}),
      ...(year ? { year: Number(year) } : {}),
      ...(journal ? { journal: { contains: journal } } : {}),
      ...(tag ? { tags: { some: { tag: { name: tag } } } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { fileName: { contains: q } },
              { abstract: { contains: q } },
              { journal: { contains: q } },
              { doi: { contains: q } },
              { keywords: { contains: q } },
              { sourceUrl: { contains: q } },
              { openAccessUrl: { contains: q } },
              { externalDatabaseUrl: { contains: q } },
              { pdfText: { contains: q } },
              { extractedText: { contains: q } },
              { authors: { some: { author: { name: { contains: q } } } } },
              { notes: { some: { content: { contains: q } } } },
              { excerpts: { some: { content: { contains: q } } } },
            ],
          }
        : {}),
    },
    select: paperListSelect,
    orderBy:
      sort === "year"
        ? [{ year: "desc" }, { updatedAt: "desc" }]
        : sort === "journal"
          ? [{ journal: "asc" }, { updatedAt: "desc" }]
          : sort === "title"
            ? [{ title: "asc" }]
            : [{ updatedAt: "desc" }],
  });

  return NextResponse.json({ papers: papers.map(serializePaper) });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    return createFromFormData(request);
  }

  const body = await request.json();
  const paper = await createPaper(
    {
      title: body.title || "未命名文献",
      authors: body.authors,
      abstract: body.abstract,
      journal: body.journal,
      year: body.year ? Number(body.year) : null,
      doi: body.doi,
      keywords: body.keywords,
      sourceType: body.sourceType || "manual_entry",
      sourceUrl: body.sourceUrl,
      openAccessUrl: body.openAccessUrl,
      externalDatabaseUrl: body.externalDatabaseUrl,
      databaseUrl: body.databaseUrl,
      language: body.language,
      status: body.status || "processed",
      isFavorite: body.isFavorite,
      isCore: body.isCore,
      folderId: body.folderId,
      researchArea: body.researchArea,
      researchMethod: body.researchMethod,
      researchRegion: body.researchRegion,
    },
    parseTags(body.tags),
  );

  return NextResponse.json({ paper: serializePaper(paper) }, { status: 201 });
}

async function createFromFormData(request: Request) {
  const form = await request.formData();
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const suppliedTaskId = formString(form, "backgroundTaskId");
  const suppliedTask = suppliedTaskId
    ? await prisma.backgroundTask.findFirst({ where: { id: suppliedTaskId, userId } })
    : null;
  let uploadItems: UploadItem[] = [];

  try {
    uploadItems = await collectUploadItems(form);
  } catch (error) {
    if (suppliedTask) {
      await updateBackgroundTask(suppliedTask.id, userId, {
        status: "failed",
        stage: "failed",
        resultUrl: "/library?tab=upload",
        message: "无法读取本次上传文件。",
        error: error instanceof Error ? error.message : "上传文件读取失败",
      });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "上传文件读取失败" }, { status: 400 });
  }

  if (!uploadItems.length) {
    if (suppliedTask) {
      await updateBackgroundTask(suppliedTask.id, userId, {
        status: "failed",
        stage: "failed",
        resultUrl: "/library?tab=upload",
        message: "没有找到可处理的 PDF。",
        error: "请选择 PDF 文件，或上传包含 PDF 的 ZIP 压缩包。",
      });
    }
    return NextResponse.json({ error: "请选择 PDF 文件，或上传包含 PDF 的 ZIP 压缩包。" }, { status: 400 });
  }

  const created: Record<string, unknown>[] = [];
  const processing: UploadProcessingResult[] = [];
  const errors: UploadError[] = [];
  const backgroundTask =
    suppliedTask ??
    (await createBackgroundTask({
      userId,
      workspaceId,
      kind: "paper_import",
      title: uploadItems.length > 1 ? `导入并整理 ${uploadItems.length} 篇文献` : `导入并整理 ${uploadItems[0].fileName}`,
      totalItems: uploadItems.length,
      resultUrl: "/library?tab=review",
    }));
  let autoFolderId: string;
  try {
    autoFolderId = await ensureAutoFolder();
  } catch (error) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      resultUrl: "/library?tab=upload",
      message: "无法准备自动归档文件夹，本批文件尚未进入解析。",
      error: error instanceof Error ? error.message : "自动归档初始化失败",
    });
    return NextResponse.json({ error: "无法准备文献归档，请刷新后重新上传。" }, { status: 500 });
  }
  const sharedTags = Array.from(new Set([...parseTags(form.get("tags")?.toString()), "自动解析", "待复核"]));

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "running",
    stage: "saving",
    totalItems: uploadItems.length,
    message: `已接收 ${uploadItems.length} 个 PDF，开始保存并解析。`,
  });

  for (const [index, item] of uploadItems.entries()) {
    const reportTask: UploadTaskReporter = async (input) => {
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: input.stage,
        processedItems: index,
        totalItems: uploadItems.length,
        paperId: input.paperId,
        resultUrl: input.resultUrl,
        message: `${index + 1}/${uploadItems.length} · ${input.message}`,
      });
    };
    try {
      const result = await createSingleUploadPaper(request, form, item, uploadItems.length, autoFolderId, sharedTags, reportTask);
      created.push(serializeUploadPaper(result.paper));
      processing.push(result.processing);
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: index + 1 === uploadItems.length ? "verifying" : "saving",
        processedItems: index + 1,
        totalItems: uploadItems.length,
        paperId: result.paper.id,
        resultUrl: `/papers/${result.paper.id}`,
        message: `${index + 1}/${uploadItems.length} · ${result.paper.title} 已完成解析。`,
      });
    } catch (error) {
      errors.push({
        fileName: item.fileName,
        error: error instanceof Error ? error.message : "导入失败",
      });
      await updateBackgroundTask(backgroundTask.id, userId, {
        status: "running",
        stage: index + 1 === uploadItems.length ? "verifying" : "saving",
        processedItems: index + 1,
        totalItems: uploadItems.length,
        message: `${index + 1}/${uploadItems.length} · ${item.fileName} 处理失败，继续处理其余文件。`,
      });
    }
  }

  await recordImport(uploadItems.length, created.length, errors);

  if (!created.length) {
    await updateBackgroundTask(backgroundTask.id, userId, {
      status: "failed",
      stage: "failed",
      processedItems: uploadItems.length,
      totalItems: uploadItems.length,
      resultUrl: "/library?tab=upload",
      message: "本批文献没有成功导入。",
      error: errors.map((item) => `${item.fileName}：${item.error}`).join("\n").slice(0, 1600),
    });
    return NextResponse.json({ error: "没有文献导入成功。", errors }, { status: 400 });
  }

  await updateBackgroundTask(backgroundTask.id, userId, {
    status: "completed",
    stage: "completed",
    processedItems: uploadItems.length,
    totalItems: uploadItems.length,
    paperId: created.length === 1 ? String(created[0].id || "") || null : null,
    resultUrl: created.length === 1 ? `/papers/${String(created[0].id)}` : "/library?tab=review",
    message: errors.length
      ? `已导入 ${created.length} 篇，另有 ${errors.length} 篇需要重新上传或处理。`
      : `已导入并整理 ${created.length} 篇文献，等待你核对题录和 AI 精读建议。`,
    error: errors.length ? errors.map((item) => `${item.fileName}：${item.error}`).join("\n").slice(0, 1600) : null,
  });

  return NextResponse.json(
    {
      paper: created[0],
      papers: created,
      importedCount: created.length,
      processing,
      errors,
      backgroundTaskId: backgroundTask.id,
      message: `已导入 ${created.length} 篇文献。系统已按“保存 PDF → 读取文本 → 识别题名/作者/期刊 → AI 快读 → 等待确认”完成处理。`,
    },
    { status: 201 },
  );
}

function serializeUploadPaper(paper: Record<string, unknown>) {
  const serialized = serializePaper(paper) as Record<string, unknown> & {
    authorNames?: string[];
    tagNames?: string[];
    keyInfoExtractions?: Array<Record<string, unknown>>;
  };
  return {
    id: serialized.id,
    title: serialized.title,
    abstract: serialized.abstract,
    journal: serialized.journal,
    year: serialized.year,
    doi: serialized.doi,
    keywords: serialized.keywords,
    status: serialized.status,
    isFavorite: serialized.isFavorite,
    isCore: serialized.isCore,
    fileName: serialized.fileName,
    storageKey: serialized.storageKey,
    ocrStatus: serialized.ocrStatus,
    authorNames: serialized.authorNames ?? [],
    tagNames: serialized.tagNames ?? [],
    keyInfoExtractions: (serialized.keyInfoExtractions ?? []).map((item) => ({
      id: item.id,
      resultJson: item.resultJson,
      status: item.status,
      aiGenerated: item.aiGenerated,
      createdAt: item.createdAt,
    })),
  };
}

async function collectUploadItems(form: FormData) {
  const rawFiles = [...form.getAll("files"), ...form.getAll("file")];
  const items: UploadItem[] = [];
  let bufferedPdfBytes = 0;

  for (const file of rawFiles) {
    if (!(file instanceof File) || file.size === 0) continue;
    const fileName = file.name;
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(fileName);
    const isZip = /zip/i.test(file.type) || /\.zip$/i.test(fileName);

    if (!isPdf && !isZip) {
      throw new Error(`不支持的文件类型：${fileName}。请上传 PDF，或上传包含 PDF 的 ZIP。`);
    }

    assertDirectUploadSize({ fileName, size: file.size, kind: isZip ? "zip" : "pdf" });
    if (isPdf) {
      assertExtractedPdfSize({ fileName, size: file.size, expandedBytesBefore: bufferedPdfBytes });
    }
    const buffer = Buffer.from(await file.arrayBuffer());

    if (isPdf) {
      bufferedPdfBytes += buffer.byteLength;
      items.push({
        fileName,
        mimeType: file.type || "application/pdf",
        fileSize: file.size,
        buffer,
      });
      if (items.length > uploadSafetyLimits.maxPdfCount) {
        throw new Error(`一次最多上传 ${uploadSafetyLimits.maxPdfCount} 篇 PDF。请分批上传，已导入的文献不会重复处理。`);
      }
      continue;
    }

    if (isZip) {
      const zip = new AdmZip(buffer);
      const entries = zip.getEntries();
      assertZipManifestSafe(
        entries.map((entry) => ({
          fileName: entry.entryName,
          size: entry.header.size,
          compressedSize: entry.header.compressedSize,
          isDirectory: entry.isDirectory,
        })),
      );
      for (const entry of entries) {
        if (entry.isDirectory || !/\.pdf$/i.test(entry.entryName)) continue;
        const entryBuffer = entry.getData();
        const safeFileName = entry.entryName.split(/[\\/]/).pop() || path.basename(entry.entryName);
        assertExtractedPdfSize({ fileName: safeFileName, size: entryBuffer.byteLength, expandedBytesBefore: bufferedPdfBytes });
        bufferedPdfBytes += entryBuffer.byteLength;
        items.push({
          fileName: safeFileName,
          mimeType: "application/pdf",
          fileSize: entryBuffer.byteLength,
          buffer: entryBuffer,
        });
        if (items.length > uploadSafetyLimits.maxPdfCount) {
          throw new Error(`一次最多上传 ${uploadSafetyLimits.maxPdfCount} 篇 PDF。请拆分压缩包或分批上传。`);
        }
      }
      continue;
    }
  }

  return items;
}

async function createSingleUploadPaper(
  request: Request,
  form: FormData,
  item: UploadItem,
  total: number,
  folderId: string,
  tagNames: string[],
  reportTask?: UploadTaskReporter,
) {
  await reportTask?.({ stage: "saving", message: `正在保存 ${item.fileName}` });
  const storageKey = await createStorageKey(item.fileName);
  await writeFile(storagePathForKey(storageKey), item.buffer);

  const steps: UploadProcessingStep[] = [
    {
      id: "save",
      label: "保存 PDF",
      status: "done",
      detail: "文件已保存到本地文献库，不暴露真实服务器路径。",
    },
  ];
  let parsedText: string | null = null;
  let pages: { pageNumber: number; content: string }[] = [];
  let ocrStatus = "not_needed";
  let extractionNote: string | null = null;
  let metadata = extractMetadataFromText("", item.fileName);
  let textQualityUsable = false;
  let textQuality: TextQuality = {
    usable: false,
    score: 0,
    reason: "尚未完成 PDF 文本提取。",
    length: 0,
    noiseRatio: 1,
    mojibakeRatio: 0,
  };

  try {
    await reportTask?.({ stage: "extracting", message: `正在提取 ${item.fileName} 的全文和页码` });
    const extracted = await extractPdfText(storageKey);
    const cleanedText = cleanExtractedText(extracted.text);
    const metadataText = extracted.metadataText || extracted.text;
    const quality = withExtractionQuality(assessTextQuality(cleanedText), extracted.extraction);
    const layoutMetadata = extractMetadataFromText(metadataText, item.fileName);
    const readableMetadata = extractMetadataFromText(cleanedText, item.fileName);
    const extractedMetadata = mergeReliableMetadata(layoutMetadata, readableMetadata, quality.usable);
    extractedMetadata.title = chooseBestMetadataTitle(layoutMetadata.title, readableMetadata.title);
    textQuality = quality;
    textQualityUsable = quality.usable;
    metadata = mergeReliableMetadata(metadata, extractedMetadata, quality.usable);
    applyPdfTitleHints(metadata, extracted.sections.metadataTitle, extracted.sections.titleGuess);

    if (quality.usable) {
      parsedText = cleanedText;
      metadata = mergeReliableMetadata(metadata, extractedMetadata, true);
      applyPdfTitleHints(metadata, extracted.sections.metadataTitle, extracted.sections.titleGuess);
      pages = extracted.pages
        .map((page) => ({ pageNumber: page.pageNumber, content: page.content.trim() }))
        .filter((page) => page.content.length > 0);
    } else {
      ocrStatus = "needs_ocr";
      extractionNote = quality.reason;

      const shouldAutoOcr = formBoolean(form, "autoOcr") ?? process.env.OCR_AUTO_ON_UPLOAD !== "false";
      if (shouldAutoOcr) {
        await reportTask?.({ stage: "ocr", message: `${item.fileName} 的文字层质量不足，正在识别扫描页` });
        const ocr = await runPdfOcr(storageKey);
        if (ocr.quality.usable) {
          parsedText = cleanReadablePageText(ocr.text);
          pages = ocr.pages
            .map((page) => ({ pageNumber: page.pageNumber, content: page.content.trim() }))
            .filter((page) => page.content.length > 0);
          textQualityUsable = true;
          ocrStatus = "ocr_completed";
          metadata = extractMetadataFromText(ocr.text, item.fileName);
          textQuality = ocr.quality;
          extractionNote = `文字层不可用，已自动 OCR 前 ${ocr.pages.length} 页。平均置信度：${ocr.averageConfidence?.toFixed(1) ?? "未知"}`;
        } else {
          extractionNote = `${quality.reason}\n自动 OCR 后仍不可可靠解析：${ocr.reason || ocr.quality.reason}`;
        }
      }

      if (!textQualityUsable && !isUsefulMetadataTitle(metadata.title)) {
        const ocrTitle = await extractFirstPageTitleWithOcr(storageKey);
        if (ocrTitle.title) {
          metadata.title = ocrTitle.title;
          extractionNote = `${quality.reason}\n首页 OCR 已识别题名：${ocrTitle.title}`;
        }
      }
    }
  } catch (error) {
    ocrStatus = "needs_ocr";
    extractionNote = error instanceof Error ? error.message : "PDF 文本提取失败";
    textQuality = {
      usable: false,
      score: 0,
      reason: extractionNote,
      length: 0,
      noiseRatio: 1,
      mojibakeRatio: 0,
    };
  }

  const yearValue = form.get("year")?.toString();
  const manualTitle = form.get("title")?.toString();
  const title = choosePaperTitle({
    manualTitle,
    fileName: item.fileName,
    metadataTitle: metadata.title,
    textQualityUsable,
    total,
    preferFileName: true,
  });
  const titleSource = determineTitleSource({ title, manualTitle, fileName: item.fileName, metadataTitle: metadata.title, textQualityUsable });
  const metadataYearInspection = inspectPublicationYearIntegrity({
    year: metadata.year,
    doi: formString(form, "doi") || metadata.doi,
    fileName: item.fileName,
    extractedText: parsedText,
    pageTexts: pages,
  });
  const publicationKind = metadata.publicationKind || inferPublicationKind({ fileName: item.fileName, title, text: String(parsedText || "").slice(0, 8_000) });
  const metadataJournalInspection = inspectPublicationJournalIntegrity({ journal: metadata.journal, pageTexts: pages });
  const resolvedJournal =
    formString(form, "journal") ||
    (publicationKind === "journal-article"
      ? (metadataJournalInspection.shouldReplace || metadataJournalInspection.shouldFill ? metadataJournalInspection.candidateJournal : metadata.journal)
      : null) ||
    null;
  const journal = sanitizeJournalForPaper({
    title,
    fileName: item.fileName,
    journal: resolvedJournal,
  });
  const resolvedYear = yearValue
    ? Number(yearValue)
    : metadataYearInspection.shouldReplace || metadataYearInspection.shouldFill
      ? metadataYearInspection.candidateYear
      : metadata.year || null;

  await reportTask?.({ stage: "metadata", message: `正在识别 ${item.fileName} 的题名、作者、期刊和年份` });

  const paper = await createPaper(
    {
      title,
      authors: formString(form, "authors") || metadata.authors || undefined,
      abstract: formString(form, "abstract") || metadata.abstract || null,
      journal,
      year: resolvedYear,
      doi: formString(form, "doi") || null,
      keywords: formString(form, "keywords") || metadata.keywords || null,
      sourceType: formString(form, "sourceType") || "user_upload",
      sourceUrl: formString(form, "sourceUrl"),
      openAccessUrl: formString(form, "openAccessUrl"),
      externalDatabaseUrl: formString(form, "externalDatabaseUrl"),
      databaseUrl: formString(form, "databaseUrl"),
      language: formString(form, "language") || inferAcademicLanguage(title, metadata.abstract, parsedText),
      status: "processed",
      isCore: formBoolean(form, "isCore") ?? false,
      folderId,
      researchArea: formString(form, "researchArea"),
      researchMethod: formString(form, "researchMethod"),
      researchRegion: formString(form, "researchRegion"),
      fileName: item.fileName,
      storageKey,
      mimeType: item.mimeType,
      fileSize: item.fileSize,
      pdfText: parsedText,
    },
    tagNames,
  );

  await saveExtractedPages(paper.id, pages);
  await prisma.paper.update({
    where: { id: paper.id },
    data: {
      status: "processed",
      readingStatus: "processed",
      ocrStatus,
    },
  });

  const analysisText = parsedText || [paper.title, paper.abstract, paper.keywords, extractionNote].filter(Boolean).join("\n");
  let aiCompleted = false;
  let aiError: string | null = null;
  try {
    await reportTask?.({ stage: "ai_analysis", message: `正在精读《${paper.title}》并生成待确认卡片`, paperId: paper.id, resultUrl: `/papers/${paper.id}` });
    await autoSummarizeAndClassify(request, paper.id, analysisText, ocrStatus, extractionNote, paper.title, paper.keywords);
    aiCompleted = true;
    await reportTask?.({ stage: "knowledge", message: `正在把《${paper.title}》接入知识网络`, paperId: paper.id, resultUrl: `/papers/${paper.id}` });
  } catch (error) {
    aiError = error instanceof Error ? error.message : "AI 快读失败";
    await recordAiProcessingFailure(paper.id, analysisText, aiError);
  }

  const finalPaper = await prisma.paper.findUniqueOrThrow({ where: { id: paper.id }, include: paperDetailInclude });
  const processing = buildUploadProcessingResult({
    item,
    paper: finalPaper,
    metadata,
    textQuality,
    textQualityUsable,
    ocrStatus,
    extractionNote,
    titleSource,
    aiCompleted,
    aiError,
    pagesCount: pages.length,
    steps,
  });

  return { paper: finalPaper, processing };
}

function withExtractionQuality(
  quality: TextQuality,
  extraction: { qualityUsable?: boolean; qualityScore?: number; qualityReason?: string },
): TextQuality {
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

function mergeReliableMetadata(base: MetadataGuess, extracted: MetadataGuess, textQualityUsable: boolean): MetadataGuess {
  return {
    title: chooseReliableField(base.title, extracted.title, textQualityUsable),
    authors: chooseReliableField(base.authors, extracted.authors, textQualityUsable),
    journal: chooseReliableJournal(base.journal, extracted.journal),
    year: base.year || extracted.year,
    doi: extracted.doi || base.doi,
    keywords: chooseReliableKeywords(base.keywords, extracted.keywords, textQualityUsable),
    abstract: chooseReliableAbstract(base.abstract, extracted.abstract, textQualityUsable),
  };
}

function chooseReliableField(base?: string, extracted?: string, textQualityUsable = false) {
  const safeBase = safeCleanValue(base, "", 360);
  const safeExtracted = safeCleanValue(extracted, "", 360);
  if (safeExtracted && (textQualityUsable || !/待识别|未识别|unknown|untitled/i.test(safeExtracted))) return safeExtracted;
  return safeBase || undefined;
}

function chooseReliableJournal(base?: string, extracted?: string) {
  const safeBase = safeCleanValue(base, "", 180);
  const safeExtracted = safeCleanValue(extracted, "", 180);
  if (/作者简介|通讯作者|研究方向|教授|讲师|硕士研究生|博士研究生/i.test(safeExtracted)) return safeBase || undefined;
  if (safeExtracted && /学报|期刊|杂志|Journal|Review|Sinica|Economics|Policy|Development/i.test(safeExtracted)) return safeExtracted;
  return safeBase || undefined;
}

function chooseReliableKeywords(base?: string, extracted?: string, textQualityUsable = false) {
  const safeBase = safeCleanValue(base, "", 360);
  const safeExtracted = safeCleanValue(extracted, "", 360);
  if (safeExtracted && (textQualityUsable || /[;；,，、]/.test(safeExtracted) || safeExtracted.length >= 12)) return safeExtracted;
  return safeBase || undefined;
}

function chooseReliableAbstract(base?: string, extracted?: string, textQualityUsable = false) {
  const safeBase = safeCleanValue(base, "", 1800);
  const safeExtracted = safeCleanValue(extracted, "", 1800);
  if (safeExtracted && (textQualityUsable || safeExtracted.length >= 180) && isReadableAbstractForUpload(safeExtracted)) return safeExtracted;
  return safeBase || undefined;
}

function isReadableAbstractForUpload(value: string) {
  if (/乱码|不可读|待识别|未识别|DOI\s*[:：]?|http\/\/|www\.|Acta\s*Ecologica\s*Sinica/i.test(value)) return false;
  const compact = value.replace(/\s+/g, "");
  const cjkCount = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const asciiLetterCount = compact.match(/[A-Za-z]/g)?.length ?? 0;
  if (cjkCount >= 40) return true;
  if (asciiLetterCount >= 80 && /[A-Za-z]{36,}/.test(value.replace(/https?:\/\/\S+/g, ""))) return false;
  const words = value.match(/[A-Za-z][A-Za-z'-]{2,}/g)?.length ?? 0;
  return words >= 18 || cjkCount >= 20;
}

function buildUploadProcessingResult(input: {
  item: UploadItem;
  paper: PaperUploadSummary;
  metadata: MetadataGuess;
  textQuality: TextQuality;
  textQualityUsable: boolean;
  ocrStatus: string;
  extractionNote: string | null;
  titleSource: string;
  aiCompleted: boolean;
  aiError: string | null;
  pagesCount: number;
  steps: UploadProcessingStep[];
}): UploadProcessingResult {
  const authorNames = input.paper.authors?.map((item) => item.author.name).filter(Boolean) ?? [];
  const missingFields = missingPaperMetadataFields(input.paper, input.metadata.publicationKind);
  const publicationKind = input.metadata.publicationKind || inferPublicationKind({
    fileName: input.paper.fileName,
    title: input.paper.title,
    source: input.paper.publisher,
  });
  const needsReview = missingFields.length > 0 || input.ocrStatus === "needs_ocr" || input.titleSource === "待人工确认" || Boolean(input.aiError);
  const metadataFields = [
    isUsefulMetadataTitle(input.paper.title) ? "题名" : "",
    authorNames.length ? "作者" : "",
    input.paper.journal ? "期刊" : "",
    input.paper.year ? "年份" : "",
    input.paper.abstract ? "摘要" : "",
    input.paper.keywords ? "关键词" : "",
  ].filter(Boolean);

  return {
    fileName: input.item.fileName,
    paperId: input.paper.id,
    title: input.paper.title,
    titleSource: input.titleSource,
    textQuality: {
      usable: input.textQuality.usable,
      score: Number(input.textQuality.score.toFixed(2)),
      reason: input.textQuality.reason,
      length: input.textQuality.length,
    },
    ocrStatus: input.ocrStatus,
    metadata: {
      title: input.paper.title,
      authors: authorNames.join("; ") || input.metadata.authors,
      journal: input.paper.journal || input.metadata.journal,
      year: input.paper.year || input.metadata.year,
      doi: input.paper.doi || input.metadata.doi,
      keywords: input.paper.keywords || input.metadata.keywords,
      abstract: safeCleanValue(input.paper.abstract || input.metadata.abstract, "", 220) || undefined,
      publicationKind,
    },
    missingFields,
    steps: [
      ...input.steps,
      buildTextProcessingStep(input),
      {
        id: "metadata",
        label: publicationKind === "journal-article" ? "识别题名/作者/期刊" : "识别题名/作者/来源",
        status: missingFields.length ? "warning" : "done",
        detail: missingFields.length
          ? `已识别：${metadataFields.join("、") || "题名线索"}；待你确认或补充：${missingFields.join("、")}。题名来源：${input.titleSource}。`
          : publicationKind === "journal-article"
            ? `题名、作者、期刊和年份已识别。题名来源：${input.titleSource}。`
            : `题名、作者、年份和文献类型已识别；${publicationKind === "dissertation" ? "学位论文不要求填写期刊" : "该类型不强制要求期刊"}。题名来源：${input.titleSource}。`,
      },
      {
        id: "ai",
        label: "AI 快读与归档建议",
        status: input.aiError ? "failed" : input.ocrStatus === "needs_ocr" ? "warning" : "done",
        detail: input.aiError
          ? `AI 快读未完成：${input.aiError}`
          : input.ocrStatus === "needs_ocr"
            ? "文本质量不足，已生成 OCR/人工补录提醒，暂不把乱码写入知识网络。"
            : "已生成自动摘要、关键字段和知识网络/证据链候选，等待你确认。",
      },
      {
        id: "review",
        label: "等待确认",
        status: needsReview ? "warning" : "done",
        detail: needsReview ? buildReviewReason(missingFields, input.ocrStatus, input.aiError) : "这篇文献可以直接进入阅读、摘录和矩阵生成。",
      },
    ],
    nextAction: buildNextUploadAction(missingFields, input.ocrStatus, input.aiError),
    needsReview,
  };
}

function buildTextProcessingStep(input: {
  textQuality: TextQuality;
  textQualityUsable: boolean;
  ocrStatus: string;
  extractionNote: string | null;
  pagesCount: number;
}) {
  if (input.ocrStatus === "ocr_completed") {
    return {
      id: "text",
      label: "读取正文",
      status: "done" as const,
      detail: `原文字层不可读，已自动 OCR 并提取 ${input.pagesCount || 1} 页文本。仍建议抽查段落。`,
    };
  }

  if (input.textQualityUsable) {
    return {
      id: "text",
      label: "读取正文",
      status: "done" as const,
      detail: `已提取 ${input.textQuality.length} 字、${input.pagesCount || 1} 页文本，可用于阅读和搜索。`,
    };
  }

  return {
    id: "text",
    label: "读取正文",
    status: "warning" as const,
    detail: input.extractionNote || input.textQuality.reason || "文本不可可靠读取，可能需要 OCR 或人工补录摘要。",
  };
}

function missingPaperMetadataFields(paper: PaperUploadSummary, knownKind?: MetadataGuess["publicationKind"]) {
  const missing: string[] = [];
  const authorNames = paper.authors?.map((item) => item.author.name).filter(Boolean) ?? [];
  const publicationKind = knownKind || inferPublicationKind({ fileName: paper.fileName, title: paper.title, source: paper.publisher });
  if (!isUsefulMetadataTitle(paper.title) || isLikelyCorruptedPaperTitle(paper.title)) missing.push("题名");
  if (!authorNames.length || isLikelyCorruptedAuthorList(authorNames.join("; "))) missing.push("作者");
  if (!paper.journal && publicationKind === "journal-article") missing.push("期刊");
  if (!paper.year) missing.push("年份");
  if (!paper.abstract) missing.push("摘要");
  return missing;
}

function buildReviewReason(missingFields: string[], ocrStatus: string, aiError: string | null) {
  const reasons = [
    missingFields.length ? `需要补充 ${missingFields.join("、")}` : "",
    ocrStatus === "needs_ocr" ? "全文需要 OCR 或人工补录" : "",
    aiError ? "AI 快读失败，可稍后重试" : "",
  ].filter(Boolean);
  return `${reasons.join("；")}。确认后再进入知识网络、证据链和文献矩阵会更稳。`;
}

function buildNextUploadAction(missingFields: string[], ocrStatus: string, aiError: string | null) {
  if (ocrStatus === "needs_ocr") return "先打开详情页补录摘要，或后续运行 OCR；系统不会用乱码生成知识网络。";
  if (missingFields.length) return `先确认或补充 ${missingFields.slice(0, 3).join("、")}，再开始阅读和摘录。`;
  if (aiError) return "PDF 和元数据已保存，可以先阅读；AI 快读稍后可在详情页重新生成。";
  return "打开详情页确认 AI 建议，然后进入阅读页摘录关键句。";
}

function determineTitleSource(input: {
  title: string;
  manualTitle?: string | null;
  fileName?: string | null;
  metadataTitle?: string | null;
  textQualityUsable: boolean;
}) {
  const normalizedTitle = normalizeTitleForCompare(input.title);
  const manualTitle = safeCleanValue(input.manualTitle, "", 180);
  if (manualTitle && normalizedTitle === normalizeTitleForCompare(manualTitle)) return "手动填写";

  const metadataTitle = safeCleanValue(input.metadataTitle, "", 180);
  if (isUsefulMetadataTitle(metadataTitle) && normalizedTitle === normalizeTitleForCompare(metadataTitle)) return "PDF 正文/元数据";

  const fileTitle = filenameTitle(input.fileName);
  if (isUsefulFileTitle(fileTitle) && normalizedTitle === normalizeTitleForCompare(fileTitle)) return "原文件名";

  if (input.title === "待识别文献") return "待人工确认";
  return input.textQualityUsable ? "正文推断" : "首页 OCR/人工复核";
}

function normalizeTitleForCompare(value?: string | null) {
  return safeCleanValue(value, "", 180).replace(/\s+/g, "").toLowerCase();
}

async function recordAiProcessingFailure(paperId: string, sourceText: string, reason: string) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  await Promise.all([
    prisma.note.create({
      data: {
        userId,
        workspaceId,
        paperId,
        title: "AI 快读未完成",
        content: `系统已保存 PDF 和可识别元数据，但 AI 快读没有完成。\n\n原因：${reason}\n\n你可以先阅读文献；稍后在详情页重新生成摘要和关键字段。`,
        noteType: "ai_summary",
      },
    }),
    prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId,
        type: "ai_processing_failed",
        content: JSON.stringify({ title: "AI 快读未完成", reason }),
        reason,
        sourceText: sourceText.slice(0, 800),
        status: "pending",
      },
    }),
  ]);
}

async function ensureAutoFolder() {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const existing = await prisma.folder.findFirst({ where: { userId, parentId: null, name: "自动解析" } });
  if (existing) {
    const folder = await prisma.folder.update({ where: { id: existing.id }, data: { workspaceId } });
    return folder.id;
  }

  const folder = await prisma.folder.create({
    data: {
      userId,
      workspaceId,
      parentId: null,
      name: "自动解析",
      color: "#0f766e",
    },
  });

  return folder.id;
}

async function saveExtractedPages(paperId: string, pages: { pageNumber: number; content: string }[]) {
  await Promise.all(
    pages.map((page) =>
      prisma.paperPageText.upsert({
        where: { paperId_pageNumber: { paperId, pageNumber: page.pageNumber } },
        update: { content: page.content },
        create: { paperId, pageNumber: page.pageNumber, content: page.content },
      }),
    ),
  );
}

async function autoSummarizeAndClassify(request: Request, paperId: string, text: string, ocrStatus: string, extractionNote?: string | null, paperTitle?: string | null, keywords?: string | null) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const summary = await aiService.summarizePaper({ text, title: paperTitle || undefined, keywords: keywords || undefined });

  await prisma.note.create({
    data: {
      userId,
      workspaceId,
      paperId,
      title: ocrStatus === "needs_ocr" ? "解析提示（需要 OCR 或人工复核）" : "自动摘要（待复核）",
      content: [
        summary.summary,
        extractionNote ? `解析提示：${extractionNote}` : null,
        `复核提示：${summary.reviewReminder}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      noteType: "ai_summary",
    },
  });

  await prisma.paper.update({
    where: { id: paperId },
    data: {
      status: "processed",
      readingStatus: "processed",
      ocrStatus,
    },
  });

  const { keyInfo } = await regenerateGroundedKeyInfo(request, paperId);
  await createKnowledgeAndEvidenceSuggestions(paperId, userId, workspaceId, text, keyInfo, ocrStatus, paperTitle || undefined, keywords || undefined);
}

async function createKnowledgeAndEvidenceSuggestions(
  paperId: string,
  userId: string,
  workspaceId: string | null,
  sourceText: string,
  keyInfo: Awaited<ReturnType<typeof aiService.extractKeyInfoFromPaper>>,
  ocrStatus: string,
  paperTitle?: string,
  keywords?: string,
) {
  if (ocrStatus === "needs_ocr") {
    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId,
        type: "ocr_needed",
        content: JSON.stringify({ title: "需要 OCR 或人工补录", reason: "当前 PDF 文本不可可靠读取，暂不自动生成知识网络和证据链。" }),
        reason: "系统检测到文本质量不足，已避免把乱码写入正式字段。",
        sourceText: sourceText.slice(0, 800),
        status: "pending",
      },
    });
    return;
  }

  const candidates = collectKnowledgeNodeCandidates({
    title: paperTitle,
    keywords,
    text: [keyInfo.researchTopic, keyInfo.theoreticalBases, keyInfo.researchMethods, keyInfo.coreVariables, sourceText].filter(Boolean).join("\n"),
  }).slice(0, 8);

  for (const candidate of candidates) {
    const node = await findOrCreateSuggestedNode(userId, workspaceId, candidate.title, candidate.type, candidate.reason);
    await prisma.paperKnowledgeNode.upsert({
      where: { paperId_nodeId: { paperId, nodeId: node.id } },
      update: { relationType: "supports", note: candidate.reason },
      create: { paperId, nodeId: node.id, relationType: "supports", note: candidate.reason },
    });
    await refreshKnowledgeNodeCounts(node.id);
    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId,
        type: "knowledge_node",
        content: JSON.stringify({ ...candidate, nodeId: node.id }),
        reason: "上传后自动搭建知识网络候选节点，等待用户确认点亮。",
        sourceText: sourceText.slice(0, 800),
        status: "pending",
      },
    });
  }

  if (!candidates.length) {
    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId,
        type: "knowledge_node",
        content: JSON.stringify({ reason: "文本可读，但主题、理论或方法线索不够明确。" }),
        reason: "没有足够可靠的节点线索，建议先补充摘要或手动标记关键词。",
        sourceText: sourceText.slice(0, 800),
        status: "pending",
      },
    });
  }

  if (actionableValue(keyInfo.quotableStatements, "quotableStatements", paperTitle)) {
    await prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId,
        type: "evidence_claim",
        content: JSON.stringify({
          title: `待确认观点：${keyInfo.quotableStatements.slice(0, 42)}`,
          topic: keyInfo.researchTopic,
          originalText: keyInfo.quotableStatements,
          explanationZh: "系统从可读原文中提取的证据候选，请确认页码、适用位置和观点表述。",
          writingUse: "文献综述",
        }),
        reason: "上传解析后识别到可作为证据链起点的原文候选。",
        sourceText: keyInfo.quotableStatements,
        status: "pending",
      },
    });
  }
}

function actionableValue(value?: string | null, field = "general", title?: string | null) {
  const cleaned = safeCleanValue(value, "", 320);
  if (!cleaned) return undefined;
  if (/待识别|文本质量不足|暂不生成|需要 OCR|无法可靠|人工判断/.test(cleaned)) return undefined;
  if (!isReliableInsight(cleaned, field, title)) return undefined;
  return cleaned;
}

async function findOrCreateSuggestedNode(userId: string, workspaceId: string | null, title: string, type: string, description: string) {
  const existing = await prisma.knowledgeNode.findFirst({ where: { userId, type, title } });
  if (existing) return existing;

  return prisma.knowledgeNode.create({
    data: {
      userId,
      workspaceId,
      title,
      type,
      description,
      status: "suggested",
      aiSuggested: true,
      confirmedByUser: false,
      lastLitAt: new Date(),
    },
  });
}

async function refreshKnowledgeNodeCounts(nodeId: string) {
  const [paperCount, evidenceCount] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
  ]);
  const status = evidenceCount > 0 && paperCount > 0 ? "completed" : paperCount >= 3 ? "frequent" : paperCount > 0 ? "appeared" : "draft";
  await prisma.knowledgeNode.update({
    where: { id: nodeId },
    data: { paperCount, evidenceCount, status, lastLitAt: new Date() },
  });
}

async function recordImport(total: number, success: number, errors: UploadError[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  await prisma.importRecord.create({
    data: {
      userId,
      workspaceId,
      sourceType: "user_upload",
      recordCount: total,
      status: errors.length && success === 0 ? "failed" : errors.length ? "partial" : "success",
      message: `成功 ${success} 篇，失败 ${errors.length} 篇。`,
    },
  });
}

function formString(form: FormData, key: string) {
  return form.get(key)?.toString().trim() || undefined;
}

function formBoolean(form: FormData, key: string) {
  const value = form.get(key);
  if (value === null || value === undefined) return undefined;
  const normalized = value.toString().trim().toLowerCase();
  if (["1", "true", "yes", "on", "是"].includes(normalized)) return true;
  if (["0", "false", "no", "off", "否"].includes(normalized)) return false;
  return undefined;
}

function applyPdfTitleHints(metadata: ReturnType<typeof extractMetadataFromText>, metadataTitle?: string, titleGuess?: string) {
  const sectionTitle = safeCleanValue(titleGuess, "", 260);
  const pdfInfoTitle = safeCleanValue(metadataTitle, "", 260);
  const bestTitle = chooseBestMetadataTitle(metadata.title, sectionTitle, pdfInfoTitle);
  if (bestTitle) metadata.title = bestTitle;
}
