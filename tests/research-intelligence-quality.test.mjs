import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("paper health cannot reach the excellent tier without deep-read judgments", async () => {
  const source = await readFile(path.join(projectRoot, "src", "lib", "research-intelligence.ts"), "utf8");
  assert.match(source, /const hasDeepReadJudgment = deepReadCount >= 2/);
  assert.match(source, /check\(\s*"deepRead"/);
  assert.match(source, /deepRead:\s*10/);
});

test("assisted review turns missing judgments into an evidence gap instead of another confirmation task", async () => {
  const source = await readFile(path.join(projectRoot, "src", "lib", "research-intelligence.ts"), "utf8");
  assert.match(source, /已完成辅助审核；缺失字段没有通过原文定位和语义支撑门/);
  assert.match(source, /补充更强文献或可定位原文/);
  assert.match(source, /本篇已完成用户确认或辅助审核/);
});
