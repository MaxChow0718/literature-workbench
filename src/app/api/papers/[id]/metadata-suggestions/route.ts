import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { lookupOpenMetadata } from "@/lib/metadata-lookup";
import { inspectPublicationJournalIntegrity, inspectPublicationYearIntegrity, isTraceableLocalJournalCandidate } from "@/lib/metadata-integrity.mjs";
import { selectPreferredAuthorMetadata } from "@/lib/metadata-verification.mjs";
import { citationSearchStem, extractLocalCitationMetadata } from "@/lib/local-citation-metadata.mjs";
import { extractPdfText } from "@/lib/pdf-service";
import { prisma } from "@/lib/prisma";
import {
  assessTextQuality,
  chooseBestMetadataTitle,
  cleanExtractedText,
  extractMetadataFromText,
  filenameTitle,
  isUsefulFileTitle,
  isLikelyCorruptedPaperTitle,
  isUsefulMetadataTitle,
  safeCleanValue,
} from "@/lib/text-quality";

type Context = { params: Promise<{ id: string }> };

type SuggestionSource = {
  label: string;
  source: string;
  confidence: number;
  reason: string;
  url?: string;
};

type MetadataSuggestions = {
  title?: string;
  authors?: string;
  journal?: string;
  year?: number | string;
  doi?: string;
  keywords?: string;
  abstract?: string;
  volume?: string;
  issue?: string;
  pages?: string;
};

type MetadataQualityGate = {
  score: number;
  label: string;
  blockingFields: string[];
  warnings: string[];
  nextAction: string;
};

type MetadataFieldKey = keyof MetadataSuggestions;
type MetadataFieldDiagnosticStatus = "ready" | "suggested" | "kept" | "missing" | "blocked";

type MetadataFieldDiagnostic = {
  status: MetadataFieldDiagnosticStatus;
  label: string;
  message: string;
  nextAction: string;
  source?: string;
  confidence?: number;
  canApply: boolean;
};

type LocalCitationPaper = {
  id: string;
  title: string;
  extractedText: string | null;
  pdfText: string | null;
};

export async function POST(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    include: {
      authors: { include: { author: true }, orderBy: { order: "asc" } },
      pageTexts: { orderBy: { pageNumber: "asc" }, take: 4, select: { pageNumber: true, content: true } },
    },
  });

  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  let metadataSourceText = paper.extractedText || paper.pdfText || paper.abstract || paper.title;
  let pdfReadWarning = "";
  const storedMetadataText = cleanExtractedText(metadataSourceText || "");
  if (paper.storageKey && storedMetadataText.length < 1200) {
    try {
      const extracted = await withTimeout(extractPdfText(paper.storageKey), 25_000);
      metadataSourceText = extracted.metadataText || extracted.text || metadataSourceText;
    } catch (error) {
      pdfReadWarning =
        error instanceof Error && error.message === "PDF metadata extraction timed out"
          ? "PDF 重新解析超时，已改用已保存文本、文件名和开放元数据继续生成建议。"
          : "PDF 重新解析失败，已改用已保存文本、文件名和开放元数据继续生成建议。";
      // Keep the stored text if the PDF cannot be read again.
    }
  }

  const sourceText = cleanExtractedText(paper.extractedText || paper.pdfText || metadataSourceText || paper.abstract || paper.title);
  const quality = assessTextQuality(sourceText);
  const layoutMetadata = extractMetadataFromText(metadataSourceText, paper.fileName);
  const readableMetadata = extractMetadataFromText(sourceText, paper.fileName);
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
  const authorText = paper.authors.map((item) => item.author.name).join("; ");
  const fileTitle = filenameTitle(paper.fileName);
  const titleForLookup = chooseTitleSuggestion(isWeakTitle(paper.title) ? metadata.title : paper.title, metadata.title, fileTitle);
  const citationStem = citationSearchStem(paper.title);
  const [openMetadata, localCitationPapers] = await Promise.all([
    lookupOpenMetadata({
      title: titleForLookup,
      doi: paper.doi || metadata.doi,
      authors: authorText || metadata.authors,
    }),
    citationStem
      ? prisma.paper.findMany({
          where: {
            userId,
            id: { not: paper.id },
            OR: [{ extractedText: { contains: citationStem } }, { pdfText: { contains: citationStem } }],
          },
          select: { id: true, title: true, extractedText: true, pdfText: true },
          take: 24,
        })
      : Promise.resolve<LocalCitationPaper[]>([]),
  ]);
  const localCitationMetadata = extractLocalCitationMetadata({
    title: paper.title,
    documents: localCitationPapers.map((item) => ({
      paperId: item.id,
      paperTitle: item.title,
      text: item.extractedText || item.pdfText || "",
    })),
  });
  const yearIntegrity = inspectPublicationYearIntegrity({ ...paper, extractedText: metadataSourceText });
  const journalIntegrity = inspectPublicationJournalIntegrity(paper);
  const localJournalCandidate = isTraceableLocalJournalCandidate(metadata.journal, paper.pageTexts, metadataSourceText) ? metadata.journal : undefined;
  const exactDoiMetadata = sameMetadataValue(paper.doi || metadata.doi, openMetadata?.doi);
  const verifiedLocalDoi = sameMetadataValue(metadata.doi, openMetadata?.doi) ? metadata.doi : undefined;
  const verifiedCurrentDoi = !paper.doi || sameMetadataValue(paper.doi, openMetadata?.doi) ? paper.doi : undefined;
  const openYearConfidence = openMetadata?.sources?.year?.confidence ?? 0;
  const openJournalConfidence = openMetadata?.sources?.journal?.confidence ?? 0;
  const usableLocalCitationMetadata =
    (localCitationMetadata?.confidence ?? 0) >= 0.78 && localCitationMetadata?.journal && localCitationMetadata?.year
      ? localCitationMetadata
      : null;
  const preferredYear =
    yearIntegrity.shouldReplace || yearIntegrity.shouldFill
      ? yearIntegrity.candidateYear
      : exactDoiMetadata && openMetadata?.year && openYearConfidence >= 0.8
        ? openMetadata.year
        : undefined;
  const preferredJournal =
    journalIntegrity.shouldReplace || journalIntegrity.shouldFill
      ? journalIntegrity.candidateJournal
      : exactDoiMetadata && openMetadata?.journal && openJournalConfidence >= 0.78
        ? openMetadata.journal
        : undefined;

  const suggestions: MetadataSuggestions = {
    title: chooseTitleSuggestion(openMetadata?.title, metadata.title, fileTitle, isWeakTitle(paper.title) ? "" : paper.title),
    authors: selectPreferredAuthorMetadata(openMetadata?.authors, usableLocalCitationMetadata?.authors, metadata.authors, authorText),
    journal: chooseJournalSuggestion(
      { title: paper.title, doi: paper.doi || metadata.doi },
      preferredJournal,
      usableLocalCitationMetadata?.journal,
      paper.journal,
      openMetadata?.journal,
      localJournalCandidate,
    ),
    year: chooseYearSuggestion(preferredYear, usableLocalCitationMetadata?.year, paper.year, openMetadata?.year, metadata.year),
    doi: chooseSuggestion(verifiedCurrentDoi, openMetadata?.doi, verifiedLocalDoi),
    keywords: chooseSuggestion(metadata.keywords, openMetadata?.keywords, paper.keywords),
    abstract: chooseAbstractSuggestion(metadata.abstract, openMetadata?.abstract, paper.abstract),
    volume: chooseSuggestion(openMetadata?.volume, paper.volume),
    issue: chooseSuggestion(paper.issue, usableLocalCitationMetadata?.issue, openMetadata?.issue),
    pages: chooseSuggestion(paper.pages, usableLocalCitationMetadata?.pages, openMetadata?.pages),
  };

  const sources: Record<string, SuggestionSource> = {};
  addLocalSource(sources, "title", metadata.title, "PDF 正文/元数据", 0.78, "根据首页题名区、PDF 元数据或正文标题推断。");
  addLocalSource(sources, "authors", metadata.authors, "PDF 正文/文件名", 0.68, "根据作者行或文件名末尾作者信息推断。");
  addLocalSource(sources, "journal", localJournalCandidate, "PDF 首页/期刊行", 0.66, "根据首页或页眉中的期刊名称、卷期线索推断。");
  addLocalSource(sources, "year", metadata.year ? String(metadata.year) : "", "PDF 首页/文件名", 0.64, "根据卷期、收稿日期或文件名年份推断。");
  addLocalSource(sources, "doi", verifiedLocalDoi, "PDF 正文 DOI + 开放元数据核验", 0.88, "PDF DOI 已通过开放元数据题名一致性核验。");
  addLocalSource(sources, "keywords", metadata.keywords, "关键词段", 0.78, "根据 Keywords/关键词字段提取。");
  addLocalSource(sources, "abstract", metadata.abstract, "原文摘要段", 0.86, "从 PDF 摘要段提取。");
  mergeOpenMetadataSources(sources, openMetadata?.sources);
  syncTitleSource(sources, String(suggestions.title || ""), {
    openTitle: openMetadata?.title,
    openSource: openMetadata?.sources?.title,
    metadataTitle: metadata.title,
    fileTitle,
    currentTitle: paper.title,
  });
  syncSimpleMetadataSource(sources, "authors", suggestions.authors, {
    openValue: openMetadata?.authors,
    openSource: openMetadata?.sources?.authors,
    metadataValue: metadata.authors,
    currentValue: authorText,
    localSource: "PDF 正文/文件名",
    localReason: "根据作者行或文件名末尾作者信息推断；开放来源若只返回作者子集，不会覆盖更完整的当前作者列表。",
  });
  syncSimpleMetadataSource(sources, "journal", suggestions.journal, {
    openValue: openMetadata?.journal,
    openSource: openMetadata?.sources?.journal,
    metadataValue: localJournalCandidate,
    currentValue: paper.journal,
    localSource: "PDF 首页/期刊线索",
    localReason: "根据 PDF 首页、页眉页脚、卷期或已知期刊线索推断。",
  });
  syncSimpleMetadataSource(sources, "year", suggestions.year, {
    openValue: openMetadata?.year,
    openSource: openMetadata?.sources?.year,
    metadataValue: metadata.year,
    currentValue: paper.year,
    localSource: "PDF 首页/文件名",
    localReason: "根据卷期、收稿日期、出版页或文件名推断。",
  });
  syncSimpleMetadataSource(sources, "doi", suggestions.doi, {
    openValue: openMetadata?.doi,
    openSource: openMetadata?.sources?.doi,
    metadataValue: verifiedLocalDoi,
    currentValue: verifiedCurrentDoi,
    localSource: "PDF 正文 DOI + 开放元数据核验",
    localReason: "PDF DOI 已通过开放元数据题名一致性核验。",
  });
  applyLocalCitationMetadataSources(sources, suggestions, localCitationMetadata);
  if ((journalIntegrity.shouldReplace || journalIntegrity.shouldFill) && sameMetadataValue(suggestions.journal, journalIntegrity.candidateJournal)) {
    sources.journal = {
      label: "期刊",
      source: "PDF 页眉/卷期",
      confidence: journalIntegrity.confidence,
      reason: `${journalIntegrity.reason}；${journalIntegrity.sources.map((item: { source?: string }) => item.source).filter(Boolean).join("；")}`,
    };
  }
  if ((yearIntegrity.shouldReplace || yearIntegrity.shouldFill) && sameMetadataValue(suggestions.year, yearIntegrity.candidateYear)) {
    sources.year = {
      label: "年份",
      source: "PDF 页眉与 DOI 交叉校验",
      confidence: yearIntegrity.confidence,
      reason: `${yearIntegrity.reason}；${yearIntegrity.sources.map((item: { source?: string }) => item.source).filter(Boolean).join("；")}`,
    };
  }

  let aiAbstractWarning = "";
  if (!suggestions.abstract && quality.usable) {
    const summary = await aiService.summarizePaper({
      text: sourceText.slice(0, 20000),
      title: paper.title,
      keywords: paper.keywords || metadata.keywords || undefined,
    });
    const aiAbstract = buildAiAbstractDraft(summary.summary);
    if (isUsefulAiAbstractDraft(aiAbstract)) {
      suggestions.abstract = aiAbstract;
      sources.abstract = {
        label: "摘要",
        source: "AI 摘要草稿",
        confidence: 0.58,
        reason: "根据可读正文生成，适合先作为用户摘要草稿保存；不是原文摘要，需人工复核。",
      };
    } else {
      aiAbstractWarning = summary.reviewReminder || "AI 摘要没有通过可读性检查，已避免写入坏摘要。";
    }
  }

  const warnings = [
    pdfReadWarning,
    quality.usable ? "" : `正文质量提示：${quality.reason}`,
    openMetadata
      ? `已获得 ${openMetadata.providers?.join(" + ") || openMetadata.provider} 元数据/DOI 线索，置信度约 ${Math.round(openMetadata.confidence * 100)}%。`
      : "未找到稳定的开放元数据，优先使用 PDF 线索和已有字段。",
    metadata.journal && !localJournalCandidate && !paper.journal && !openMetadata?.journal
      ? `全文中出现“${metadata.journal}”，但它不在首页或页眉的可追溯位置，可能来自参考文献，系统已禁止自动采用。`
      : "",
    localCitationMetadata
      ? `已在 ${localCitationMetadata.independentSources} 篇本地文献的参考文献中交叉匹配到题录；它只作为可追溯建议，仍需你核对原论文首页。`
      : "",
    yearIntegrity.conflict && !yearIntegrity.shouldReplace ? yearIntegrity.reason : "",
    journalIntegrity.conflict && !journalIntegrity.shouldReplace ? journalIntegrity.reason : "",
    openMetadata?.openAccessUrl
      ? "发现开放访问全文链接候选：可保存为开放获取链接；系统只使用合法开放访问、用户上传或用户已有权限的来源，不绕过付费墙。"
      : "",
    suggestions.abstract && sources.abstract?.source === "AI 摘要草稿" ? "摘要为 AI 草稿，不应标记为原文摘要。" : "",
    aiAbstractWarning,
  ].filter(Boolean);
  const qualityGate = buildMetadataQualityGate(suggestions, sources, quality);
  const fieldDiagnostics = buildFieldDiagnostics({
    suggestions,
    sources,
    quality,
    current: {
      title: isWeakTitle(paper.title) ? undefined : paper.title,
      authors: authorText || undefined,
      journal: paper.journal || undefined,
      year: paper.year || undefined,
      doi: paper.doi || undefined,
      keywords: paper.keywords || undefined,
      abstract: chooseAbstractSuggestion(paper.abstract),
    },
  });

  return NextResponse.json({
    suggestions,
    sources,
    warnings,
    qualityGate,
    fieldDiagnostics,
    openAccessCandidate: openMetadata?.openAccessUrl
      ? {
          url: openMetadata.openAccessUrl,
          provider: openMetadata.provider,
          confidence: openMetadata.sources?.openAccessUrl?.confidence ?? openMetadata.confidence,
          reminder: "开放全文链接只作为合法来源候选；系统不会绕过数据库、期刊平台或付费墙。",
        }
      : null,
    openMetadata,
    localCitationMetadata,
    textQuality: {
      usable: quality.usable,
      score: Number(quality.score.toFixed(2)),
      reason: quality.reason,
    },
    reviewReminder: "系统建议只负责减少手填；保存前请确认题名、作者、期刊、年份、DOI 和摘要来源。DOI 前缀推断只作为候选，不会下载全文或绕过数据库权限。",
  });
}

function applyLocalCitationMetadataSources(
  sources: Record<string, SuggestionSource>,
  suggestions: MetadataSuggestions,
  localMetadata?: {
    authors?: string;
    journal?: string;
    year?: number;
    issue?: string;
    pages?: string;
    confidence?: number;
    independentSources?: number;
    sources?: Array<{ paperId?: string; paperTitle?: string; snippet?: string }>;
  } | null,
) {
  if (!localMetadata) return;
  const sourcePapers = (localMetadata.sources ?? []).map((item) => item.paperTitle).filter(Boolean).slice(0, 3).join("；");
  const reason = `在 ${localMetadata.independentSources || 1} 篇本地文献的参考文献中找到一致题录${sourcePapers ? `，来源包括：${sourcePapers}` : ""}。`;
  for (const field of ["authors", "journal", "year", "issue", "pages"] as const) {
    if (!sameMetadataValue(suggestions[field], localMetadata[field])) continue;
    sources[field] = {
      label: fieldLabel(field),
      source: "本地参考文献交叉验证",
      confidence: Number(localMetadata.confidence || 0.78),
      reason,
      url: localMetadata.sources?.[0]?.paperId ? `/papers/${localMetadata.sources[0].paperId}` : undefined,
    };
  }
}

function chooseSuggestion(...values: Array<string | number | null | undefined>) {
  for (const value of values) {
    const cleaned = safeCleanValue(value, "", 1200);
    if (cleaned) return cleaned;
  }
  return undefined;
}

function chooseJournalSuggestion(context: { title?: string | null; doi?: string | null }, ...values: Array<string | number | null | undefined>) {
  for (const value of values) {
    const cleaned = safeCleanValue(value, "", 180);
    if (isUsefulJournalSuggestion(cleaned, context.title, context.doi)) return cleaned;
  }
  return undefined;
}

function chooseYearSuggestion(...values: Array<string | number | null | undefined>) {
  for (const value of values) {
    const year = Number(value);
    if (Number.isFinite(year) && year >= 1900 && year <= new Date().getFullYear() + 1) return year;
  }
  return undefined;
}

function chooseTitleSuggestion(openTitle?: string | number | null, metadataTitle?: string | number | null, fileTitle?: string | number | null, currentTitle?: string | number | null) {
  const cleanedFileTitle = safeCleanValue(fileTitle, "", 180);
  const fileTitleUsable = isUsefulFileTitle(cleanedFileTitle);
  for (const value of [openTitle, metadataTitle, currentTitle]) {
    const cleaned = safeCleanValue(value, "", 220);
    if (!isUsefulMetadataTitle(cleaned)) continue;
    if (fileTitleUsable && shouldPreferCleanFileTitle(cleaned, cleanedFileTitle)) return cleanedFileTitle;
    return cleaned;
  }

  if (fileTitleUsable) return cleanedFileTitle;

  return undefined;
}

function shouldPreferCleanFileTitle(candidate: string, fileTitle: string) {
  const candidateCompact = normalizeMetadataValue(candidate);
  const fileCompact = normalizeMetadataValue(fileTitle);
  if (!candidateCompact || !fileCompact) return false;
  if (candidateCompact === fileCompact) return false;
  if (candidateCompact.endsWith(fileCompact) && candidateCompact.length <= fileCompact.length + 8) return true;
  if (fileCompact.length >= 10 && candidateCompact.includes(fileCompact) && /[\u4e00-\u9fff]/.test(fileTitle)) return true;
  return false;
}

function chooseAbstractSuggestion(...values: Array<string | number | null | undefined>) {
  for (const value of values) {
    const cleaned = safeCleanValue(value, "", 1200);
    if (isUsefulAiAbstractDraft(cleaned)) return cleaned;
  }
  return undefined;
}

function addLocalSource(sources: Record<string, SuggestionSource>, field: string, value: string | number | undefined, source: string, confidence: number, reason: string) {
  if (!value) return;
  if (field === "journal" && !isUsefulJournalSuggestion(value)) return;
  if (sources[field] && sources[field].confidence > confidence) return;
  sources[field] = {
    label: fieldLabel(field),
    source,
    confidence,
    reason,
  };
}

function mergeOpenMetadataSources(sources: Record<string, SuggestionSource>, openSources?: Partial<Record<string, SuggestionSource>>) {
  if (!openSources) return;
  for (const [field, source] of Object.entries(openSources)) {
    if (!source) continue;
    if (!sources[field] || source.confidence >= sources[field].confidence) sources[field] = source;
  }
}

function syncTitleSource(
  sources: Record<string, SuggestionSource>,
  title: string,
  candidates: {
    openTitle?: string | null;
    openSource?: SuggestionSource | null;
    metadataTitle?: string | null;
    fileTitle?: string | null;
    currentTitle?: string | null;
  },
) {
  if (!title) return;

  if (sameMetadataValue(title, candidates.openTitle) && candidates.openSource) {
    sources.title = candidates.openSource;
    return;
  }

  if (sameMetadataValue(title, candidates.metadataTitle)) {
    sources.title = {
      label: fieldLabel("title"),
      source: "PDF 正文/元数据",
      confidence: 0.78,
      reason: "根据首页题名区、PDF 元数据或正文标题推断；已通过坏标题过滤。",
    };
    return;
  }

  if (sameMetadataValue(title, candidates.fileTitle)) {
    sources.title = {
      label: fieldLabel("title"),
      source: "原文件名校验",
      confidence: 0.74,
      reason: "PDF 内部题名不稳定时，文件名看起来像完整论文题名，可作为人工确认候选。",
    };
    return;
  }

  if (sameMetadataValue(title, candidates.currentTitle)) {
    sources.title = {
      label: fieldLabel("title"),
      source: "当前已保存字段",
      confidence: 0.62,
      reason: "当前题名通过基础质量检查，系统未找到更强来源。",
    };
  }
}

function syncSimpleMetadataSource(
  sources: Record<string, SuggestionSource>,
  field: string,
  selectedValue: string | number | undefined,
  candidates: {
    openValue?: string | number | null;
    openSource?: SuggestionSource | null;
    metadataValue?: string | number | null;
    currentValue?: string | number | null;
    localSource: string;
    localReason: string;
  },
) {
  const selected = safeCleanValue(selectedValue, "", field === "abstract" ? 1200 : 240);
  if (!selected) return;

  if (sameMetadataValue(selected, candidates.openValue) && candidates.openSource) {
    sources[field] = candidates.openSource;
    return;
  }

  if (sameMetadataValue(selected, candidates.metadataValue)) {
    sources[field] = {
      label: fieldLabel(field),
      source: candidates.localSource,
      confidence: field === "doi" ? 0.86 : 0.68,
      reason: candidates.localReason,
    };
    return;
  }

  if (sameMetadataValue(selected, candidates.currentValue)) {
    sources[field] = {
      label: fieldLabel(field),
      source: "当前已保存字段",
      confidence: 0.62,
      reason: "当前字段已有内容，系统没有自动覆盖；如果确认有误，可以手动修改或采用其它建议。",
    };
  }
}

function sameMetadataValue(left?: string | number | null, right?: string | number | null) {
  return normalizeMetadataValue(left) === normalizeMetadataValue(right);
}

function normalizeMetadataValue(value?: string | number | null) {
  return safeCleanValue(value, "", 220)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function buildMetadataQualityGate(suggestions: MetadataSuggestions, sources: Record<string, SuggestionSource>, quality: ReturnType<typeof assessTextQuality>): MetadataQualityGate {
  const blockingFields: string[] = [];
  const warnings: string[] = [];
  let score = 100;

  if (!isUsefulMetadataTitle(String(suggestions.title || ""))) {
    blockingFields.push("题名");
    warnings.push("题名没有稳定来源，不能让正文句子或文件乱码进入正式文献库。");
    score -= 26;
  }
  if (!suggestions.authors) {
    blockingFields.push("作者");
    warnings.push("作者缺失会影响引用格式和证据来源。");
    score -= 12;
  }
  if (!suggestions.journal) {
    warnings.push("期刊未识别，筛选、排序和引用完整度会下降。");
    score -= 10;
  }
  if (!suggestions.year) {
    warnings.push("年份未识别，排序和引用会不完整。");
    score -= 10;
  }
  if (!suggestions.abstract) {
    blockingFields.push("摘要");
    warnings.push("摘要缺失会影响 AI 快读、文献矩阵和知识网络质量。");
    score -= 18;
  }
  if (!quality.usable) {
    blockingFields.push("可读文本");
    warnings.push("PDF 文本层不稳定，建议 OCR 或人工粘贴摘要后再生成知识内容。");
    score -= 16;
  }

  const weakSourcePenalty = ["title", "authors", "abstract"].filter((field) => sources[field]?.confidence && sources[field].confidence < 0.6).length * 4;
  score = Math.max(0, Math.min(100, score - weakSourcePenalty));

  const label = score >= 86 ? "可进入阅读" : score >= 68 ? "先复核再使用" : "先补信息";
  const nextAction =
    blockingFields.length > 0
      ? `先处理：${blockingFields.join("、")}。采用建议后点击“保存并检查”。`
      : score >= 86
        ? "可以保存并进入阅读、摘录和知识网络。"
        : "建议补齐期刊、年份或 DOI，再进入矩阵和引用导出。";

  return { score, label, blockingFields, warnings, nextAction };
}

function buildFieldDiagnostics(input: {
  suggestions: MetadataSuggestions;
  sources: Record<string, SuggestionSource>;
  current: MetadataSuggestions;
  quality: ReturnType<typeof assessTextQuality>;
}): Partial<Record<MetadataFieldKey, MetadataFieldDiagnostic>> {
  const diagnostics: Partial<Record<MetadataFieldKey, MetadataFieldDiagnostic>> = {};
  const fields: MetadataFieldKey[] = ["title", "authors", "journal", "year", "doi", "keywords", "abstract"];

  for (const field of fields) {
    const label = fieldLabel(field);
    const suggestion = cleanMetadataFieldValue(field, input.suggestions[field]);
    const current = cleanMetadataFieldValue(field, input.current[field]);
    const source = input.sources[field];

    if (suggestion) {
      const alreadySame = current && sameMetadataValue(current, suggestion);
      diagnostics[field] = {
        status: alreadySame ? "ready" : "suggested",
        label,
        message: alreadySame ? `${label}已有可信内容，系统未覆盖。` : `找到可采用的${label}建议。`,
        nextAction: alreadySame ? "确认无误后直接保存；如有误可手动编辑。" : "点击“采用建议”填入表单，再人工核对后保存。",
        source: source?.source,
        confidence: source?.confidence,
        canApply: !alreadySame,
      };
      continue;
    }

    if (current) {
      diagnostics[field] = {
        status: "kept",
        label,
        message: `${label}已有内容，但本次没有找到更强的新来源。`,
        nextAction: "系统不会自动覆盖；请快速扫一眼，确认无误后保存。",
        source: "当前已保存字段",
        confidence: 0.62,
        canApply: false,
      };
      continue;
    }

    const advice = metadataFieldMissingAdvice(field, input.quality);
    diagnostics[field] = {
      status: advice.blocked ? "blocked" : "missing",
      label,
      message: advice.reason,
      nextAction: advice.nextAction,
      canApply: false,
    };
  }

  return diagnostics;
}

function cleanMetadataFieldValue(field: MetadataFieldKey, value?: string | number | null) {
  const cleaned = safeCleanValue(value, "", field === "abstract" ? 1200 : 240);
  if (!cleaned) return "";
  if (field === "title" && !isUsefulMetadataTitle(cleaned)) return "";
  if (field === "journal" && !isUsefulJournalSuggestion(cleaned)) return "";
  if (field === "year" && !chooseYearSuggestion(cleaned)) return "";
  if (field === "abstract" && !isUsefulAiAbstractDraft(cleaned)) return "";
  return cleaned;
}

function isUsefulJournalSuggestion(value?: string | number | null, title?: string | null, doi?: string | null) {
  const text = safeCleanValue(value, "", 180);
  if (!text || text.length > 90) return false;
  const titleText = safeCleanValue(title, "", 220);
  const compactText = normalizeMetadataValue(text);
  const compactTitle = normalizeMetadataValue(titleText);
  if (compactTitle && compactText && (compactTitle === compactText || compactTitle.includes(compactText) || compactText.includes(compactTitle))) return false;
  if (/表\s*\d|图\s*\d|第\s*\d+\s*卷|^\d+\s*社会科学|^\d+\s*年|政策|主要内容|变量|指标|样本|模型|参考文献|References|Bibliography|\[J\]|DOI|http|www\.|基金|项目|作者简介|通讯作者|研究方向|收稿|修回|Identifying the Partners|New Review of Academic|Journal of Economic Literature/i.test(text)) return false;
  const compact = text.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.18) return false;
  if (/[。；;：:]/.test(text)) return false;
  if (/cnki|j\.cnki/i.test(String(doi || "")) && /^[A-Z][A-Za-z ]+$/.test(text) && !/Scientia Agricultura Sinica|Systems Engineering|World Bank Research Observer|China Economic Review/i.test(text)) return false;
  if (/^(改革|学习与探索|中国农垦|中国农机装备|管理世界|光明日报|农民日报|世界农业)$/i.test(text)) return true;
  const chineseSignal = /学报|经济|管理|研究|观察|论坛|探索|改革|农垦|装备|科学|评论|资源|环境|政务|农业|农村|农林|世界农业|日报|报$/i.test(text);
  const englishSignal = /\b(Journal|Review|Observer|Economics|Economic|Policy|Development|Management|Research|Science|Agricultural|Sinica|Food Policy|World Development|Land Use Policy|Systems Engineering)\b/i.test(text);
  return chineseSignal || englishSignal;
}

function metadataFieldMissingAdvice(field: MetadataFieldKey, quality: ReturnType<typeof assessTextQuality>) {
  const lowQuality = !quality.usable;
  if (lowQuality && field !== "doi") {
    return {
      blocked: true,
      reason: `当前 PDF 文本层质量不足，系统不强行推断${fieldLabel(field)}。`,
      nextAction: "先运行 OCR 或重新提取全文；如果首页可读，也可以人工复制该字段。",
    };
  }

  const guides: Record<MetadataFieldKey, { reason: string; nextAction: string; blocked?: boolean }> = {
    title: {
      reason: "未从 PDF 首页、元数据、文件名或开放元数据中找到稳定题名。",
      nextAction: "优先核对 PDF 首页题名；文件名可靠时可手动填入文件名里的正式题名。",
    },
    authors: {
      reason: "未定位到稳定作者行，系统避免把单位、项目或正文人名误当作者。",
      nextAction: "从 PDF 首页或数据库记录复制作者；不确定时先留空，避免错误引用。",
    },
    journal: {
      reason: "未找到稳定期刊/会议来源，也没有开放元数据匹配。",
      nextAction: "从 PDF 首页、页眉页脚、数据库记录或期刊页面补充；找不到可暂时留空。",
    },
    year: {
      reason: "未从卷期、出版页、收稿日期或文件名中识别出可信年份。",
      nextAction: "补充 4 位年份；不确定时先留空，保存检查会继续提醒。",
    },
    doi: {
      reason: "未匹配到 DOI。部分中文期刊或旧文献本身没有 DOI。",
      nextAction: "有 DOI 就从数据库或 PDF 复制；没有 DOI 可以留空，系统不会生成虚假 DOI。",
    },
    keywords: {
      reason: "未找到稳定关键词段，或关键词文本层不完整。",
      nextAction: "可先确认研究主题、方法和理论，再整理为关键词；不要让乱码关键词进入正式库。",
    },
    abstract: {
      reason: "未找到可读摘要段；摘要粘连、乱码或过短时会被拦截。",
      nextAction: "从原文摘要段复制，或生成 AI 摘要草稿后人工复核再保存。",
    },
    volume: {
      reason: "开放元数据和 PDF 首页都没有给出可信卷号。",
      nextAction: "可从期刊官网或 PDF 页眉补充；阅读阶段允许先留空。",
    },
    issue: {
      reason: "开放元数据和 PDF 首页都没有给出可信期号。",
      nextAction: "可从期刊官网或 PDF 页眉补充；阅读阶段允许先留空。",
    },
    pages: {
      reason: "开放元数据和 PDF 首页都没有给出文章页码范围。",
      nextAction: "正式投稿前从期刊官网或 PDF 书目信息补充；阅读阶段允许先留空。",
    },
  };
  return { blocked: false, ...guides[field] };
}

function buildAiAbstractDraft(summary?: string | null) {
  const lines = cleanExtractedText(summary || "")
    .split(/\n+/)
    .map((line) => line.replace(/^(研究主题|方法线索|理论线索|可复核结论|结论状态|可读线索|局限或复核点)\s*[:：]\s*/i, "").trim())
    .filter(Boolean);

  return safeCleanValue(lines.join("；"), "", 900) || undefined;
}

function isUsefulAiAbstractDraft(value?: string | null) {
  const text = safeCleanValue(value, "", 1200);
  if (!text || text.length < 80) return false;
  if (/方法线索|理论线索|结论状态|可读线索|Acta\s*Ecologica\s*Sinica|A\s*C\s*T\s*A|DOI\s*[:：]?|stxb|http/i.test(text)) return false;
  const letters = text.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const compact = text.replace(/\s+/g, "");
  if (letters / Math.max(compact.length, 1) < 0.55) return false;
  if (/[A-Za-z]{36,}/.test(text.replace(/https?:\/\/\S+/g, ""))) return false;
  return true;
}

function isWeakTitle(title?: string | null) {
  const value = safeCleanValue(title, "", 220);
  return !value || isLikelyCorruptedPaperTitle(value) || !isUsefulMetadataTitle(value) || /^(待识别文献|untitled|unknown|document|paper|sr proof read|proof read)/i.test(value);
}

function fieldLabel(field: string) {
  return (
    {
      title: "题名",
      authors: "作者",
      journal: "期刊",
      year: "年份",
      doi: "DOI",
      keywords: "关键词",
      abstract: "摘要",
      volume: "卷号",
      issue: "期号",
      pages: "页码",
    }[field] || field
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("PDF metadata extraction timed out")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
