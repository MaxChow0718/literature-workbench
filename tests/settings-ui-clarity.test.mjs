import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("settings keeps status visible and puts low-frequency tools behind clear disclosures", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "settings-client.tsx"), "utf8");
  assert.match(source, /真实 AI 已配置/);
  assert.match(source, /<details className="lw-disclosure">\s*<summary>\s*<span>翻译术语与引用模板<\/span>/);
  assert.match(source, /<details id="ai-settings" className="lw-disclosure scroll-mt-24">/);
  assert.match(source, /<span>OCR 与 Zotero<\/span>/);
  assert.match(source, /<span>数据导出<\/span>/);
});

test("deep links open their containing settings disclosure before scrolling", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "settings-client.tsx"), "utf8");
  assert.match(source, /target instanceof HTMLDetailsElement\) target\.open = true/);
  assert.match(source, /target\.closest\("details"\)/);
  assert.match(source, /parentDisclosure instanceof HTMLDetailsElement\) parentDisclosure\.open = true/);
  assert.match(source, /window\.addEventListener\("hashchange", openHashTarget\)/);
});
