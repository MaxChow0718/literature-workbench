import tesseract from "tesseract.js";
import { existsSync } from "node:fs";
import path from "node:path";
import { orderOcrBlocks } from "../src/lib/ocr-layout.mjs";

const { createWorker, PSM } = tesseract;

const imagePath = process.argv[2];
const language = process.argv[3] || "eng";

if (!imagePath) {
  console.error("Missing image path");
  process.exit(1);
}

let worker;
try {
  const tessdataPath = path.join(process.cwd(), "tessdata");
  const localLanguageFiles = language
    .split("+")
    .map((item) => path.join(tessdataPath, `${item}.traineddata`))
    .every((file) => existsSync(file));
  worker = await createWorker(
    language,
    undefined,
    localLanguageFiles
      ? {
          langPath: tessdataPath,
          cachePath: tessdataPath,
          gzip: false,
        }
      : undefined,
  );
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  const result = await worker.recognize(imagePath, {}, { text: true, blocks: true });
  process.stdout.write(
    JSON.stringify({
      text: orderOcrBlocks(result.data.blocks) || result.data.text || "",
      confidence: result.data.confidence,
    }),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
} finally {
  await worker?.terminate().catch(() => undefined);
}
