const MEBIBYTE = 1024 * 1024;

export const uploadSafetyLimits = Object.freeze({
  maxPdfBytes: 120 * MEBIBYTE,
  maxZipBytes: 300 * MEBIBYTE,
  maxExpandedBytes: 750 * MEBIBYTE,
  maxPdfCount: 100,
  maxCompressionRatio: 200,
});

export function assertDirectUploadSize({ fileName, size, kind }) {
  const normalizedSize = finiteNonNegative(size);
  const limit = kind === "zip" ? uploadSafetyLimits.maxZipBytes : uploadSafetyLimits.maxPdfBytes;
  if (normalizedSize > limit) {
    throw new Error(
      `${fileName} 超过${kind === "zip" ? " ZIP" : " PDF"}上传上限（${formatMebibytes(limit)}）。请拆分后再上传。`,
    );
  }
}

export function assertZipManifestSafe(entries) {
  const pdfEntries = entries.filter((entry) => !entry.isDirectory && /\.pdf$/i.test(entry.fileName));
  if (pdfEntries.length > uploadSafetyLimits.maxPdfCount) {
    throw new Error(`单个 ZIP 最多包含 ${uploadSafetyLimits.maxPdfCount} 篇 PDF。请拆分压缩包后再上传。`);
  }

  let expandedBytes = 0;
  for (const entry of pdfEntries) {
    const size = finiteNonNegative(entry.size);
    const compressedSize = finiteNonNegative(entry.compressedSize);
    if (size > uploadSafetyLimits.maxPdfBytes) {
      throw new Error(`${entry.fileName} 解压后超过单篇 PDF 上限（${formatMebibytes(uploadSafetyLimits.maxPdfBytes)}）。`);
    }
    if (compressedSize > 0 && size / compressedSize > uploadSafetyLimits.maxCompressionRatio) {
      throw new Error(`${entry.fileName} 的压缩比例异常，已停止解压。请直接上传原始 PDF。`);
    }
    expandedBytes += size;
    if (expandedBytes > uploadSafetyLimits.maxExpandedBytes) {
      throw new Error(`ZIP 解压后的 PDF 总量超过 ${formatMebibytes(uploadSafetyLimits.maxExpandedBytes)}。请拆分后再上传。`);
    }
  }

  return { pdfCount: pdfEntries.length, expandedBytes };
}

export function assertExtractedPdfSize({ fileName, size, expandedBytesBefore = 0 }) {
  const normalizedSize = finiteNonNegative(size);
  if (normalizedSize > uploadSafetyLimits.maxPdfBytes) {
    throw new Error(`${fileName} 解压后超过单篇 PDF 上限（${formatMebibytes(uploadSafetyLimits.maxPdfBytes)}）。`);
  }
  if (finiteNonNegative(expandedBytesBefore) + normalizedSize > uploadSafetyLimits.maxExpandedBytes) {
    throw new Error(`本次上传的 PDF 总量超过 ${formatMebibytes(uploadSafetyLimits.maxExpandedBytes)}。请分批上传。`);
  }
}

function finiteNonNegative(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function formatMebibytes(bytes) {
  return `${Math.round(bytes / MEBIBYTE)} MB`;
}
