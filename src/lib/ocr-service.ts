import { execFile } from "node:child_process";
import { readdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { storagePathForKey } from "@/lib/storage";
import { assessTextQuality, cleanReadablePageText, isUsefulMetadataTitle, normalizeAcademicLine, safeCleanValue } from "@/lib/text-quality";
import { resolvePdfUtility } from "@/lib/pdf-runtime";

const execFileAsync = promisify(execFile);
const pdfToPpmCommand = resolvePdfUtility("pdftoppm", "PDFTOPPM_PATH");

export type OcrTitleResult = {
  title?: string;
  text?: string;
  confidence?: number;
  reason?: string;
};

export type PdfOcrOptions = {
  maxPages?: number;
  language?: string;
  dpi?: number;
};

export type PdfOcrResult = {
  text: string;
  pages: { pageNumber: number; content: string; confidence?: number }[];
  averageConfidence?: number;
  language: string;
  maxPages: number;
  quality: ReturnType<typeof assessTextQuality>;
  reason?: string;
};

export async function getOcrRuntimeStatus() {
  const pdftoppm = await commandAvailable(pdfToPpmCommand, ["-h"]);
  return {
    pdftoppm,
    tesseractJs: true,
    defaultLanguage: defaultOcrLanguage(),
    autoOnUpload: process.env.OCR_AUTO_ON_UPLOAD === "true",
    maxPages: numberEnv("OCR_MAX_PAGES", 20),
  };
}

export async function extractFirstPageTitleWithOcr(storageKey: string): Promise<OcrTitleResult> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "literature-workbench-ocr-"));
  const outputBase = path.join(tempDir, "page-1");
  const imagePath = `${outputBase}.png`;

  try {
    await renderPdfToImages(storageKey, outputBase, { firstPage: 1, lastPage: 1, dpi: 180 });
    const ocr = await runTesseractWorker(imagePath, defaultOcrLanguage());
    const text = ocr.text.replace(/\r/g, "\n").trim();
    const title = extractTitleFromOcrText(text);
    return {
      title,
      text,
      confidence: ocr.confidence,
      reason: title ? "通过首页 OCR 识别标题" : "首页 OCR 未识别到可信标题",
    };
  } catch (error) {
    return {
      reason: error instanceof Error ? error.message : "首页 OCR 失败",
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export async function runPdfOcr(storageKey: string, options: PdfOcrOptions = {}): Promise<PdfOcrResult> {
  const maxPages = Math.max(1, Math.min(options.maxPages || numberEnv("OCR_MAX_PAGES", 20), 30));
  const language = options.language || defaultOcrLanguage();
  const dpi = options.dpi || numberEnv("OCR_DPI", 180);
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "literature-workbench-ocr-"));
  const outputBase = path.join(tempDir, "page");

  try {
    await renderPdfToImages(storageKey, outputBase, { firstPage: 1, lastPage: maxPages, dpi });
    const imageFiles = (await readdir(tempDir))
      .filter((file) => /\.png$/i.test(file))
      .sort((a, b) => pageNumberFromImage(a) - pageNumberFromImage(b));

    const pages: PdfOcrResult["pages"] = [];
    for (const [index, file] of imageFiles.entries()) {
      const imagePath = path.join(tempDir, file);
      const ocr = await runTesseractWorker(imagePath, language);
      pages.push({
        pageNumber: pageNumberFromImage(file) || index + 1,
        content: cleanReadablePageText(ocr.text),
        confidence: ocr.confidence,
      });
    }

    const text = pages.map((page) => page.content).filter(Boolean).join("\n\n").trim();
    const confidences = pages.map((page) => page.confidence).filter((value): value is number => typeof value === "number");
    const averageConfidence = confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : undefined;
    const quality = assessTextQuality(text);
    return {
      text,
      pages,
      averageConfidence,
      language,
      maxPages,
      quality,
      reason: quality.usable ? "OCR 文本可用于基础解析，仍需人工复核。" : quality.reason,
    };
  } catch (error) {
    const text = "";
    return {
      text,
      pages: [],
      language,
      maxPages,
      quality: assessTextQuality(text),
      reason: error instanceof Error ? error.message : "OCR 失败",
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export function extractTitleFromOcrText(text: string) {
  const lines = text
    .split("\n")
    .map((line) => cleanOcrLine(line))
    .filter(Boolean);

  const articleIndex = lines.findIndex((line) => /^article$/i.test(line));
  if (articleIndex >= 0) {
    const titleLines: string[] = [];
    for (const line of lines.slice(articleIndex + 1)) {
      if (isOcrTitleStopLine(line)) break;
      if (isOcrNoiseLine(line)) continue;
      titleLines.push(line);
      if (titleLines.join(" ").length > 220) break;
    }
    const title = normalizeOcrTitle(titleLines.join(" "));
    if (isUsefulMetadataTitle(title)) return title;
  }

  const fallback = lines.find((line) => line.length >= 12 && line.length <= 220 && !isOcrNoiseLine(line) && !isOcrTitleStopLine(line));
  const title = normalizeOcrTitle(fallback || "");
  return isUsefulMetadataTitle(title) ? title : undefined;
}

async function renderPdfToImages(storageKey: string, outputBase: string, options: { firstPage: number; lastPage: number; dpi: number }) {
  await execFileAsync(
    pdfToPpmCommand,
    ["-f", String(options.firstPage), "-l", String(options.lastPage), "-png", "-r", String(options.dpi), storagePathForKey(storageKey), outputBase],
    {
      windowsHide: true,
      timeout: 60_000,
      maxBuffer: 2_000_000,
    },
  );
}

async function runTesseractWorker(imagePath: string, language: string) {
  const workerPath = path.join(process.cwd(), "scripts", "ocr-title-worker.mjs");
  const { stdout } = await execFileAsync(process.execPath, [workerPath, imagePath, language], {
    windowsHide: true,
    timeout: 120_000,
    maxBuffer: 4_000_000,
  });
  const parsed = JSON.parse(stdout) as { text?: string; confidence?: number };
  return {
    text: parsed.text || "",
    confidence: parsed.confidence,
  };
}

async function commandAvailable(command: string, args: string[]) {
  try {
    await execFileAsync(command, args, { windowsHide: true, timeout: 5_000 });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return message.length > 0 && /Usage|SYNOPSIS|Copyright|version/i.test(message);
  }
}

function cleanOcrLine(line: string) {
  return normalizeAcademicLine(line.replace(/[|娄]+/g, " "));
}

function normalizeOcrTitle(value: string) {
  return safeCleanValue(value.replace(/\s+-\s+/g, "-").replace(/\s+/g, " "), "", 240);
}

function isOcrTitleStopLine(line: string) {
  return /^(open access|abstract|摘要|keywords?|关键词|received|email|affiliation|query details|there is no author query|back to main page)\b/i.test(line);
}

function isOcrNoiseLine(line: string) {
  if (line.length < 3) return true;
  if (/^(article|query details|back to main page)$/i.test(line)) return true;
  if (/creative commons|creativecommons|license|permission|copyright/i.test(line)) return true;
  if (/^email\s*[:：]|@/.test(line)) return true;
  return false;
}

function pageNumberFromImage(fileName: string) {
  const match = fileName.match(/-(\d+)\.png$/) || fileName.match(/(\d+)\.png$/);
  return match ? Number(match[1]) : 0;
}

function defaultOcrLanguage() {
  return process.env.OCR_LANGUAGE || "eng+chi_sim";
}

function numberEnv(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
