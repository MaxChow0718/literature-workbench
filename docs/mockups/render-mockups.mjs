import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..", "..");
const htmlPath = path.join(__dirname, "literature-workbench-mockup.html");
const outputDir = path.join(__dirname, "screenshots");

const targets = [
  ["#mock-library", "01-library-upload.png"],
  ["#mock-reader", "02-reader-workflow.png"],
  ["#mock-knowledge", "03-knowledge-tree.png"],
  ["#mock-evidence-matrix", "04-evidence-matrix.png"],
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1520, height: 980 }, deviceScaleFactor: 1 });
await page.goto(`file://${htmlPath.replaceAll("\\", "/")}`);

for (const [selector, fileName] of targets) {
  await page.locator(selector).screenshot({ path: path.join(outputDir, fileName) });
}

await browser.close();
console.log(`Rendered ${targets.length} mockups in ${path.relative(root, outputDir)}`);
