import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("cross-paper evidence explanations name sources and distinguish evidence roles", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "knowledge-client.tsx"), "utf8");
  assert.match(source, /const source = displayPaperSource\(item\.paper\)/);
  assert.match(source, /这些证据承担的作用并不相同/);
  assert.match(source, /垂直协作可降低服务外包交易成本/);
  assert.match(source, /追溯到主体与制度冲突/);
  assert.match(source, /服务供需结构调整和市场转型的驱动因素/);
  assert.match(source, /MiniStat label="方法类型"/);
  assert.match(source, /MiniStat label="方法类型" value=\{methodLabels\.length\}/);
  assert.match(source, /AI 已解释，作用待确认/);
  assert.match(source, /确认后可用于/);
  assert.match(source, /方法：\$\{methodLabels\.join/);
  assert.match(source, /params\.set\("page", String\(item\.pageNumber\)\)/);
});

test("completed guided review never renders a fake unnamed current claim", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "knowledge-client.tsx"), "utf8");
  assert.match(source, /reviewMode && pendingCount/);
  assert.match(source, /本轮待确认观点已处理完毕。下一步补齐页码和第二篇文献/);
});
