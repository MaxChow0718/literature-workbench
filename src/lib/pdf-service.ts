import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { storagePathForKey } from "@/lib/storage";
import { assessReadableTextIntegrity, assessTextQuality, cleanExtractedText, cleanReadablePageText, safeCleanValue } from "@/lib/text-quality";
import { resolvePdfUtility } from "@/lib/pdf-runtime";

const require = createRequire(import.meta.url);
const execFileAsync = promisify(execFile);
const popplerPdfToTextCommand = resolvePdfUtility("pdftotext", "PDFTOTEXT_PATH");
const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (
  buffer: Buffer,
  options?: { pagerender?: (pageData: PdfJsPage) => Promise<string>; max?: number; version?: string },
) => Promise<{ text: string; numpages?: number; numrender?: number; info?: { Title?: string } }>;

type PdfJsTextItem = {
  str?: string;
  transform?: number[];
  width?: number;
};

type PdfJsPage = {
  getTextContent(options: { normalizeWhitespace: boolean; disableCombineTextItems: boolean }): Promise<{ items: PdfJsTextItem[] }>;
};

export type ExtractedPdfText = {
  text: string;
  metadataText?: string;
  pageCount: number;
  pages: { pageNumber: number; content: string }[];
  extraction: {
    method: "pdf_text_layer" | "poppler_pdftotext";
    layoutMode?: "raw" | "layout";
    renderedPages: number;
    qualityUsable: boolean;
    qualityScore: number;
    qualityReason: string;
    readablePages: number;
    totalTextPages: number;
  };
  sections: {
    metadataTitle?: string;
    titleGuess?: string;
    abstractGuess?: string;
    keywordsGuess?: string;
    headings: string[];
    referencesStart?: number;
  };
};

export async function extractPdfText(storageKey: string): Promise<ExtractedPdfText> {
  const pdfPath = storagePathForKey(storageKey);
  const bestPopplerExtraction = await tryExtractBestWithPoppler(pdfPath, {});
  if (bestPopplerExtraction) return bestPopplerExtraction;

  const buffer = await readFile(pdfPath);
  const pages: { pageNumber: number; content: string }[] = [];
  const result = await pdfParse(buffer, {
    pagerender: createPageRenderer(pages),
    max: 0,
    version: "v1.10.100",
  });
  let metadataRawText = result.text;
  try {
    const metadataResult = await pdfParse(buffer, {
      max: 0,
      version: "v1.10.100",
    });
    metadataRawText = metadataResult.text || metadataRawText;
  } catch {
    // The rendered page text remains available if the default parser cannot run.
  }

  const fallbackText = cleanExtractedText(metadataRawText || result.text);
  const readablePageTexts = pages.length
    ? stripRepeatedPageFurniture(pages.map((page) => ({ pageNumber: page.pageNumber, content: cleanReadablePageText(page.content) })))
    : [];
  const pageTexts = readablePageTexts.length
    ? readablePageTexts.filter((page) => page.content.length > 0)
    : fallbackText
      ? [{ pageNumber: 1, content: fallbackText }]
      : [];
  const text = cleanExtractedText(pageTexts.map((page) => page.content).join("\n\n"));
  const quality = adjustQualityForPageCoverage(assessTextQuality(text || fallbackText), pageTexts);
  const sections = detectPdfSections(text || fallbackText);
  const metadataTitle = safeCleanValue(result.info?.Title, "", 220);

  const pdfJsExtraction: ExtractedPdfText = {
    text,
    metadataText: fallbackText || text,
    pageCount: result.numpages ?? 0,
    pages: pageTexts,
    extraction: {
      method: "pdf_text_layer",
      renderedPages: result.numrender ?? pageTexts.length,
      qualityUsable: quality.usable,
      qualityScore: quality.score,
      qualityReason: quality.reason,
      readablePages: quality.readablePages,
      totalTextPages: quality.totalTextPages,
    },
    sections: {
      ...sections,
      metadataTitle: metadataTitle || undefined,
    },
  };

  return pdfJsExtraction;
}

type PopplerContext = {
  metadataText?: string;
  metadataTitle?: string;
  expectedPageCount?: number;
};

async function tryExtractBestWithPoppler(pdfPath: string, context: PopplerContext) {
  // Both commands are concurrent, but selection must be deterministic. The old
  // race made dual-column reading order depend on which process finished first.
  const [raw, layout] = await Promise.all([
    tryExtractWithPoppler(pdfPath, context, "raw"),
    tryExtractWithPoppler(pdfPath, context, "layout"),
  ]);
  return chooseBestPopplerExtraction(raw, layout);
}

async function tryExtractWithPoppler(
  pdfPath: string,
  context: PopplerContext,
  mode: "raw" | "layout",
  signal?: AbortSignal,
): Promise<ExtractedPdfText | null> {
  const startedAt = performance.now();
  const tempDir = await mkdtemp(path.join(tmpdir(), "literature-workbench-pdftext-"));
  const outPath = path.join(tempDir, "text.txt");

  try {
    const args = mode === "layout" ? ["-layout", "-enc", "UTF-8", pdfPath, outPath] : ["-raw", "-enc", "UTF-8", pdfPath, outPath];
    await execFileAsync(popplerPdfToTextCommand, args, {
      timeout: 45_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024 * 32,
      signal,
    });

    const raw = await readFile(outPath, "utf8");
    const rawPages = raw
      .split(/\f/g)
      .map((page) => cleanPopplerPageText(page))
      .filter(Boolean);

    if (!rawPages.length) return null;

    const pages = stripRepeatedPageFurniture(
      rawPages.map((content, index) => ({
        pageNumber: index + 1,
        content: cleanReadablePageText(content),
      })),
    ).filter((page) => page.content.length > 0);

    const text = cleanExtractedText(pages.map((page) => page.content).join("\n\n"));
    const quality = adjustQualityForPageCoverage(assessTextQuality(text), pages);
    const sections = detectPdfSections(text);

    const extraction: ExtractedPdfText = {
      text,
      metadataText: text || context.metadataText,
      pageCount: context.expectedPageCount || rawPages.length,
      pages,
      extraction: {
        method: "poppler_pdftotext",
        layoutMode: mode,
        renderedPages: rawPages.length,
        qualityUsable: quality.usable,
        qualityScore: quality.score,
        qualityReason: quality.reason,
        readablePages: quality.readablePages,
        totalTextPages: quality.totalTextPages,
      },
      sections: {
        ...sections,
        metadataTitle: context.metadataTitle || sections.metadataTitle,
      },
    };
    if (process.env.WORKBENCH_DEBUG_PDF === "1") {
      console.info(
        `[pdf-text] ${path.basename(pdfPath)} ${mode} ${(performance.now() - startedAt).toFixed(0)}ms ${text.length} chars score ${quality.score.toFixed(2)} usable ${quality.usable}`,
      );
    }
    return extraction;
  } catch (error) {
    if (process.env.WORKBENCH_DEBUG_PDF === "1") {
      const message = error instanceof Error ? error.message : String(error);
      console.info(`[pdf-text] ${path.basename(pdfPath)} ${mode} failed after ${(performance.now() - startedAt).toFixed(0)}ms: ${message}`);
    }
    return null;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function chooseBestPopplerExtraction(raw: ExtractedPdfText | null, layout: ExtractedPdfText | null) {
  if (!raw) return layout;
  if (!layout) return raw;
  const rawScore = extractionSelectionScore(raw);
  const layoutScore = extractionSelectionScore(layout);
  const rawPenalty = extractionLayoutPenalty(raw.text);
  const layoutPenalty = extractionLayoutPenalty(layout.text);
  if (!raw.extraction.qualityUsable && layout.extraction.qualityUsable) return layout;
  if (raw.extraction.qualityUsable && !layout.extraction.qualityUsable) return raw;

  const rawRetainsBody = raw.text.length >= Math.max(600, layout.text.length * 0.78);
  const rawIsNotMateriallyNoisier = rawPenalty <= layoutPenalty + 0.06;
  const rawIsCompetitive = rawScore >= layoutScore - 0.16;
  if (rawRetainsBody && rawIsNotMateriallyNoisier && rawIsCompetitive) return raw;

  if (layoutScore >= rawScore + 0.22 && layoutPenalty <= rawPenalty && layout.text.length >= raw.text.length * 0.85) return layout;
  return rawScore >= layoutScore ? raw : layout;
}

function cleanPopplerPageText(text: string) {
  return text
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/\u00ad\s*/g, "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/[ \t]{3,}/g, "  ")
    .replace(/\n{4,}/g, "\n\n")
    .trim();
}

function extractionSelectionScore(extraction: ExtractedPdfText) {
  const quality = extraction.extraction.qualityScore;
  const readableRatio = extraction.extraction.readablePages / Math.max(extraction.extraction.totalTextPages, 1);
  const lengthScore = Math.min(extraction.text.length / 18_000, 1);
  const sectionScore = (extraction.sections.abstractGuess ? 0.08 : 0) + (extraction.sections.headings.length >= 3 ? 0.08 : 0);
  return quality * 0.62 + readableRatio * 0.18 + lengthScore * 0.12 + sectionScore - extractionLayoutPenalty(extraction.text);
}

function extractionLayoutPenalty(text: string) {
  const sample = text.slice(0, 32_000);
  if (!sample) return 0.2;
  let penalty = 0;
  const severeBrokenEnglish = (sample.match(/\b(?:ag ricultural|pr ovision|la rgely|coun tries|serv ices|deli very|mod alities|analys is|coun ty|res earch|inter ference)\b/gi) || []).length;
  const tableNoise = (sample.match(/(?:\d+\.\d+%?\s*){4,}|(?:\[\d+\]\s*){5,}|[|\\`]{2,}/g) || []).length;
  const mixedLanguageNoise = (sample.match(/[A-Za-z]{8,}[\u4e00-\u9fff]{2,}|[\u4e00-\u9fff]{2,}[A-Za-z]{8,}/g) || []).length;
  const integrityPenalty = assessReadableTextIntegrity(sample).penalty;
  penalty += Math.min(severeBrokenEnglish * 0.018, 0.16);
  penalty += Math.min(tableNoise * 0.02, 0.18);
  penalty += Math.min(mixedLanguageNoise * 0.012, 0.12);
  return Math.min(penalty + integrityPenalty, 0.65);
}

function adjustQualityForPageCoverage(
  quality: ReturnType<typeof assessTextQuality>,
  pages: { pageNumber: number; content: string }[],
): ReturnType<typeof assessTextQuality> & { readablePages: number; totalTextPages: number } {
  const totalTextPages = pages.length;
  const readablePages = pages.filter((page) => hasReadablePdfPageText(page.content)).length;
  if (totalTextPages >= 5 && readablePages <= Math.max(1, Math.floor(totalTextPages * 0.35))) {
    return {
      ...quality,
      usable: false,
      score: Math.min(quality.score, 0.42),
      reason: `PDF 文本层只有 ${readablePages}/${totalTextPages} 页可读，正文大面积是页码、数字或符号；建议运行 OCR 后再生成摘要、矩阵和知识网络。`,
      readablePages,
      totalTextPages,
    };
  }
  return { ...quality, readablePages, totalTextPages };
}

function hasReadablePdfPageText(text: string) {
  const cleaned = cleanExtractedText(text);
  const compact = cleaned.replace(/\s/g, "");
  if (compact.length < 120) return false;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const punctuation = compact.match(/[()[\]{}.,;:，。；：、'"“”‘’!?？!\\/\-]/g)?.length ?? 0;
  const length = Math.max(compact.length, 1);
  const semanticRatio = letters / length;
  const digitRatio = digits / length;
  const punctuationRatio = punctuation / length;
  return letters >= 160 && semanticRatio >= 0.4 && digitRatio <= 0.45 && punctuationRatio <= 0.45;
}

function stripRepeatedPageFurniture(pages: { pageNumber: number; content: string }[]) {
  if (pages.length < 3) return pages;

  const linePages = new Map<string, Set<number>>();
  for (const page of pages) {
    const uniqueLines = new Set(page.content.split("\n").map(normalizeFurnitureLine).filter(Boolean));
    for (const line of uniqueLines) {
      if (!linePages.has(line)) linePages.set(line, new Set());
      linePages.get(line)?.add(page.pageNumber);
    }
  }

  const repeatedThreshold = Math.max(3, Math.ceil(pages.length * 0.25));
  return pages.map((page) => {
    const lines = page.content
      .split("\n")
      .filter((line) => {
        const normalized = normalizeFurnitureLine(line);
        if (!normalized) return false;
        if (isObviousPageFurniture(line)) return false;
        const seenPages = linePages.get(normalized)?.size ?? 0;
        if (seenPages < repeatedThreshold) return true;
        return !isLikelyRepeatedPageFurniture(line);
      })
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { ...page, content: lines };
  });
}

function normalizeFurnitureLine(line: string) {
  return line
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "")
    .trim();
}

function isObviousPageFurniture(line: string) {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text) return true;
  if ((text.match(/│/g)?.length ?? 0) >= 2 && text.length < 180) return true;
  if (/^(基金项目|作者简介|通讯作者|收稿日期)\s*[:：]/.test(text)) return true;
  if (/^第?\s*\d+\s*页?$/.test(text)) return true;
  if (/^\d{1,4}$/.test(text)) return true;
  if (/^[-–—_]{2,}$/.test(text)) return true;
  if (/^(doi|issn|cn)\s*[:：]/i.test(text) && text.length < 90) return true;
  return false;
}

function isLikelyRepeatedPageFurniture(line: string) {
  const text = line.replace(/\s+/g, " ").trim();
  if (text.length < 3 || text.length > 120) return false;
  if (/^(摘要|Abstract|关键词|关键字|Keywords?|Key words?|引言|绪论|结论|参考文献|References)\b/i.test(text)) return false;
  if (/^[一二三四五六七八九十]+[、.．]\s*/.test(text)) return false;
  if (/^\d+(?:\.\d+)*[.．、]?\s+/.test(text)) return false;
  if (/[。！？!?；;]$/.test(text) && text.length > 30) return false;
  return true;
}

export function detectPdfSections(text: string): ExtractedPdfText["sections"] {
  const normalized = text.replace(/\r/g, "\n");
  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const firstMeaningfulLines = lines.slice(0, 10);
  const titleGuess = firstMeaningfulLines.find((line) => line.length > 12 && line.length < 220) ?? lines[0];
  const modernAbstractMatch =
    normalized.match(
      /(?:^|\n)\s*(?:内容提要|摘要|Abstract)\s*[:：]?\s*([\s\S]{80,1800}?)(?=\n\s*(?:关键词|关键字|Keywords?|Key\s*words?|一[、.．]\s*引言|引言|1\.?\s+Introduction|Introduction))/i,
    ) || undefined;
  const modernKeywordsMatch =
    normalized.match(/(?:^|\n)\s*(?:关键词|关键字|Keywords?|Key\s*words?)\s*[:：]?\s*([^\n]{8,400})/i) || undefined;
  const modernReferencesMatch = normalized.search(/\n\s*(?:参考文献|References|Bibliography)\s*\n/i);

  const abstractMatch = normalized.match(
    /(?:abstract|摘\s*要|摘要)\s*[:：\n]\s*([\s\S]{80,1800}?)(?:\n\s*(keywords?|key words|关\s*键\s*词|关键词|introduction|引言|1\.?\s+introduction|一、)\b)/i,
  );
  const keywordsMatch = normalized.match(/(?:keywords?|key words|关\s*键\s*词|关键词)\s*[:：]?\s*([^\n]{8,400})/i);
  const referencesMatch = normalized.search(/\n\s*(references|bibliography|参考文献)\s*\n/i);

  const headings = lines
    .filter((line) => {
      const numbered = /^(第[一二三四五六七八九十]+[章节]|[一二三四五六七八九十]+[、.]|\d+(\.\d+)*\s+)[A-Z\u4e00-\u9fa5]/.test(line);
      const compactTitle = line.length >= 4 && line.length <= 90 && line === line.toUpperCase() && /[A-Z]/.test(line);
      const modernNumbered = /^(?:第\s*[一二三四五六七八九十0-9]+\s*[章节]|[一二三四五六七八九十]+[、.．]|（[一二三四五六七八九十]+）|\d+(?:\.\d+)*[.、]?\s+)[A-Z\u4e00-\u9fa5]/.test(line);
      return modernNumbered || numbered || compactTitle;
    })
    .slice(0, 24);

  return {
    titleGuess,
    abstractGuess: (modernAbstractMatch?.[1] || abstractMatch?.[1])?.replace(/\s+/g, " ").trim(),
    keywordsGuess: (modernKeywordsMatch?.[1] || keywordsMatch?.[1])?.trim(),
    headings,
    referencesStart: modernReferencesMatch >= 0 ? modernReferencesMatch : referencesMatch >= 0 ? referencesMatch : undefined,
  };
}

function createPageRenderer(pages: { pageNumber: number; content: string }[]) {
  let pageNumber = 0;
  return async (pageData: PdfJsPage) => {
    pageNumber += 1;
    const content = await pageData.getTextContent({
      normalizeWhitespace: true,
      disableCombineTextItems: false,
    });
    const text = renderTextItems(content.items);
    pages.push({ pageNumber, content: text });
    return text;
  };
}

function renderTextItems(items: PdfJsTextItem[]) {
  type PositionedItem = { str: string; x: number; y: number; width: number };
  type TextLine = { y: number; items: PositionedItem[] };
  type LineSegment = { text: string; xMin: number; xMax: number; y: number; row: number };

  const positioned = items
    .map((item) => {
      const str = String(item.str || "").trim();
      if (!str) return null;
      const transform = item.transform || [];
      const x = Number(transform[4] || 0);
      const y = Number(transform[5] || 0);
      return { str, x, y, width: Number(item.width || 0) };
    })
    .filter((item): item is PositionedItem => Boolean(item));

  const lines: TextLine[] = [];
  for (const item of positioned.sort((left, right) => (Math.abs(right.y - left.y) > 2.2 ? right.y - left.y : left.x - right.x))) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 2.2);
    if (line) {
      line.items.push(item);
      line.y = (line.y * (line.items.length - 1) + item.y) / line.items.length;
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }

  const sortedLines = lines.sort((left, right) => right.y - left.y);
  const segments: LineSegment[] = sortedLines.flatMap((line, row) => splitLineSegments(line.items.sort((left, right) => left.x - right.x), line.y, row));
  const text = renderSegmentsInReadingOrder(segments);

  return improvePdfLineBreaks(text);
}

function renderSegmentsInReadingOrder(segments: Array<{ text: string; xMin: number; xMax: number; y: number; row: number }>) {
  if (!segments.length) return "";
  if (!looksLikeTwoColumnPage(segments)) return segments.sort((left, right) => (left.row === right.row ? left.xMin - right.xMin : left.row - right.row)).map((segment) => segment.text).filter(Boolean).join("\n");

  const minX = Math.min(...segments.map((segment) => segment.xMin));
  const maxX = Math.max(...segments.map((segment) => segment.xMax));
  const pageWidth = Math.max(maxX - minX, 1);
  const mid = minX + pageWidth / 2;
  const firstColumnRow = firstPairedColumnRow(segments, mid);
  const topSegments = segments.filter((segment) => segment.row < firstColumnRow).sort(sortByRowThenX);
  const bodySegments = segments.filter((segment) => segment.row >= firstColumnRow);
  const output = renderTwoColumnBodyWithFullWidthBreaks(bodySegments, mid, pageWidth);
  const allOutput = [...topSegments.map((segment) => segment.text), ...output].filter(Boolean);
  return allOutput.join("\n");
}

function renderTwoColumnBodyWithFullWidthBreaks(
  bodySegments: Array<{ text: string; xMin: number; xMax: number; y: number; row: number }>,
  mid: number,
  pageWidth: number,
) {
  if (!bodySegments.length) return [];
  const output: string[] = [];
  const fullWidthSegments = bodySegments.filter((segment) => isFullWidthSegment(segment, mid, pageWidth)).sort(sortByRowThenX);
  let bandStartRow = Math.min(...bodySegments.map((segment) => segment.row));
  let index = 0;

  function pushColumnBand(beforeRow: number) {
    const band = bodySegments.filter((segment) => segment.row >= bandStartRow && segment.row < beforeRow && !isFullWidthSegment(segment, mid, pageWidth));
    output.push(...renderColumnBand(band, mid));
  }

  while (index < fullWidthSegments.length) {
    const row = fullWidthSegments[index].row;
    pushColumnBand(row);

    const sameRow = fullWidthSegments.filter((segment) => segment.row === row).sort(sortByRowThenX);
    output.push(...sameRow.map((segment) => segment.text).filter(Boolean));
    while (index < fullWidthSegments.length && fullWidthSegments[index].row === row) index += 1;
    bandStartRow = row + 1;
  }

  pushColumnBand(Number.POSITIVE_INFINITY);
  return output;
}

function renderColumnBand(segments: Array<{ text: string; xMin: number; y: number }>, mid: number) {
  if (!segments.length) return [];
  const leftColumn = segments.filter((segment) => segment.xMin < mid).sort(sortTopDown);
  const rightColumn = segments.filter((segment) => segment.xMin >= mid).sort(sortTopDown);
  return [...leftColumn, ...rightColumn].map((segment) => segment.text).filter(Boolean);
}

function sortByRowThenX(left: { row: number; xMin: number }, right: { row: number; xMin: number }) {
  return left.row === right.row ? left.xMin - right.xMin : left.row - right.row;
}

function sortTopDown(left: { y: number; xMin: number }, right: { y: number; xMin: number }) {
  return Math.abs(right.y - left.y) > 2.2 ? right.y - left.y : left.xMin - right.xMin;
}

function firstPairedColumnRow(segments: Array<{ row: number; xMin: number }>, mid: number) {
  const pairedRows = new Set<number>();
  for (const segment of segments) {
    if (segment.xMin >= mid) continue;
    if (segments.some((candidate) => candidate.row === segment.row && candidate.xMin >= mid)) pairedRows.add(segment.row);
  }
  return pairedRows.size ? Math.min(...pairedRows) : 0;
}

function looksLikeTwoColumnPage(segments: Array<{ text: string; xMin: number; xMax: number; row: number }>) {
  if (segments.length < 18) return false;
  const minX = Math.min(...segments.map((segment) => segment.xMin));
  const maxX = Math.max(...segments.map((segment) => segment.xMax));
  const pageWidth = Math.max(maxX - minX, 1);
  const mid = minX + pageWidth / 2;
  const narrowSegments = segments.filter((segment) => segment.text.length >= 4 && segment.xMax - segment.xMin < pageWidth * 0.58);
  const leftCount = narrowSegments.filter((segment) => segment.xMin < mid && segment.xMax < mid + pageWidth * 0.18).length;
  const rightCount = narrowSegments.filter((segment) => segment.xMin > mid - pageWidth * 0.18).length;
  const rowsWithBothColumns = new Set(
    narrowSegments
      .filter((segment) => segment.xMin < mid)
      .map((segment) => segment.row)
      .filter((row) => narrowSegments.some((segment) => segment.row === row && segment.xMin >= mid)),
  ).size;
  return leftCount >= 8 && rightCount >= 8 && rowsWithBothColumns >= 4;
}

function isFullWidthSegment(segment: { xMin: number; xMax: number }, mid: number, pageWidth: number) {
  const width = segment.xMax - segment.xMin;
  return width > pageWidth * 0.58 || (segment.xMin < mid - pageWidth * 0.16 && segment.xMax > mid + pageWidth * 0.16);
}

function splitLineSegments(items: Array<{ str: string; x: number; y: number; width: number }>, y: number, row: number) {
  const segments: Array<{ text: string; xMin: number; xMax: number; y: number; row: number }> = [];
  let current: Array<{ str: string; x: number; width: number }> = [];
  let lastX: number | undefined;
  let lastWidth = 0;

  function flush() {
    if (!current.length) return;
    const text = renderLine(current);
    if (text) {
      segments.push({
        text,
        xMin: Math.min(...current.map((item) => item.x)),
        xMax: Math.max(...current.map((item) => item.x + item.width)),
        y,
        row,
      });
    }
    current = [];
  }

  for (const item of items) {
    const gap = lastX === undefined ? 0 : item.x - (lastX + lastWidth);
    if (current.length && gap > 12 && hasSegmentText(current) && hasSegmentText([item])) flush();
    current.push(item);
    lastX = item.x;
    lastWidth = item.width;
  }

  flush();
  return segments;
}

function hasSegmentText(items: Array<{ str: string }>) {
  return items.some((item) => /[A-Za-z\u4e00-\u9fff0-9]/.test(item.str));
}

function renderLine(items: Array<{ str: string; x: number; width: number }>) {
  let text = "";
  let lastX: number | undefined;
  let lastWidth = 0;

  for (const item of items) {
    if (!text) {
      text += item.str;
    } else {
      const gap = lastX === undefined ? 0 : item.x - (lastX + lastWidth);
      text += shouldInsertSpace(text, item.str, gap) ? ` ${item.str}` : item.str;
    }

    lastX = item.x;
    lastWidth = item.width;
  }

  return text;
}

function shouldInsertSpace(currentText: string, next: string, gap: number) {
  const prev = currentText.slice(-1);
  const nextFirst = next[0] || "";
  if (!prev) return false;
  if (/[\u4e00-\u9fff]/.test(prev) || /[\u4e00-\u9fff]/.test(nextFirst)) return false;
  if (/\s|[-/([{]/.test(prev) || /[,.;:!?%)]/.test(nextFirst)) return false;
  return gap > 1.5 || /[A-Za-z0-9]/.test(prev + nextFirst);
}

function improvePdfLineBreaks(text: string) {
  return text
    .replace(/\r/g, "\n")
    .replace(/-\n(?=[a-z])/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
