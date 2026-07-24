import test from "node:test";
import assert from "node:assert/strict";
import {
  assertDirectUploadSize,
  assertExtractedPdfSize,
  assertZipManifestSafe,
  uploadSafetyLimits,
} from "../src/lib/upload-safety.mjs";

test("normal PDF batches pass the ZIP manifest gate", () => {
  const result = assertZipManifestSafe([
    { fileName: "paper-a.pdf", size: 8_000_000, compressedSize: 7_000_000, isDirectory: false },
    { fileName: "paper-b.pdf", size: 11_000_000, compressedSize: 9_000_000, isDirectory: false },
    { fileName: "notes.txt", size: 2_000, compressedSize: 500, isDirectory: false },
  ]);
  assert.deepEqual(result, { pdfCount: 2, expandedBytes: 19_000_000 });
});

test("oversized direct uploads are rejected before buffering", () => {
  assert.throws(
    () => assertDirectUploadSize({ fileName: "huge.pdf", size: uploadSafetyLimits.maxPdfBytes + 1, kind: "pdf" }),
    /超过 PDF上传上限/,
  );
  assert.throws(
    () => assertDirectUploadSize({ fileName: "huge.zip", size: uploadSafetyLimits.maxZipBytes + 1, kind: "zip" }),
    /超过 ZIP上传上限/,
  );
});

test("ZIP bombs and excessive batches are rejected before extraction", () => {
  assert.throws(
    () =>
      assertZipManifestSafe([
        { fileName: "bomb.pdf", size: 100_000_000, compressedSize: 100_000, isDirectory: false },
      ]),
    /压缩比例异常/,
  );
  assert.throws(
    () =>
      assertZipManifestSafe(
        Array.from({ length: uploadSafetyLimits.maxPdfCount + 1 }, (_, index) => ({
          fileName: `${index}.pdf`,
          size: 1_000,
          compressedSize: 900,
          isDirectory: false,
        })),
      ),
    /最多包含/,
  );
});

test("actual extracted size is checked even when archive metadata is wrong", () => {
  assert.throws(
    () =>
      assertExtractedPdfSize({
        fileName: "paper.pdf",
        size: uploadSafetyLimits.maxPdfBytes + 1,
        expandedBytesBefore: 0,
      }),
    /超过单篇 PDF 上限/,
  );
});
