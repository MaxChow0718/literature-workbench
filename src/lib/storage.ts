import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export const pdfStorageDir = process.env.WORKBENCH_STORAGE_ROOT
  ? path.resolve(process.env.WORKBENCH_STORAGE_ROOT)
  : path.join(process.cwd(), "storage", "pdfs");

export async function ensurePdfStorage() {
  await mkdir(pdfStorageDir, { recursive: true });
}

export function sanitizeFileName(fileName: string) {
  const fallback = "paper.pdf";
  const clean = fileName
    .replace(/[^\w.\-\u4e00-\u9fa5]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return clean || fallback;
}

export async function createStorageKey(fileName: string) {
  await ensurePdfStorage();
  return `${crypto.randomUUID()}-${sanitizeFileName(fileName)}`;
}

export function storagePathForKey(storageKey: string) {
  return path.join(pdfStorageDir, path.basename(storageKey));
}

export async function removeStoredPdf(storageKey?: string | null) {
  if (!storageKey) return;
  try {
    await unlink(storagePathForKey(storageKey));
  } catch {
    // File may have already been removed manually; database cleanup should continue.
  }
}
