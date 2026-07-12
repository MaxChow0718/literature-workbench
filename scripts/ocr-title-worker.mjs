import tesseract from "tesseract.js";
import { existsSync } from "node:fs";
import path from "node:path";

const { recognize } = tesseract;

const imagePath = process.argv[2];
const language = process.argv[3] || "eng";

if (!imagePath) {
  console.error("Missing image path");
  process.exit(1);
}

try {
  const tessdataPath = path.join(process.cwd(), "tessdata");
  const localLanguageFiles = language
    .split("+")
    .map((item) => path.join(tessdataPath, `${item}.traineddata`))
    .every((file) => existsSync(file));
  const result = await recognize(
    imagePath,
    language,
    localLanguageFiles
      ? {
          langPath: tessdataPath,
          cachePath: tessdataPath,
          gzip: false,
        }
      : undefined,
  );
  process.stdout.write(
    JSON.stringify({
      text: result.data.text || "",
      confidence: result.data.confidence,
    }),
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
