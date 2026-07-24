import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("knowledge page exposes one current action and defers the complete workflow", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "knowledge-tree-client.tsx"), "utf8");
  assert.match(source, /当前研究动作/);
  assert.match(source, /查看完整四步路径/);
  assert.doesNotMatch(source, />用户路径</);
  assert.doesNotMatch(source, /2xl:grid-cols-\[0\.92fr_1\.08fr\]/);
  assert.doesNotMatch(source, /查看当前节点证据摘要/);
});

test("knowledge graph is primary while diagnostics and long explanations stay collapsed", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "knowledge-tree-client.tsx"), "utf8");
  const disclosureStart = source.indexOf("查看节点完整解释与网络质量");
  const legend = source.indexOf("<KnowledgeNodeTypeLegend />", disclosureStart);
  const diagnostic = source.indexOf("<KnowledgeNetworkDiagnostic", disclosureStart);
  const summary = source.indexOf("<FocusedNodeSummaryPanel", disclosureStart);
  assert.ok(disclosureStart > -1);
  assert.ok(legend > disclosureStart);
  assert.ok(diagnostic > legend);
  assert.ok(summary > diagnostic);
  assert.match(source, /图谱视图/);
  assert.match(source, /点一个相邻节点，右侧只解释关系、依据和下一步/);
  assert.doesNotMatch(source, /个核心 \/ \{totalConfirmedCount\} 个正式/);
  assert.match(source, /<InsightBlock title="它是什么"/);
  assert.match(source, /<InsightBlock title="凭什么"/);
  assert.match(source, /<InsightBlock title="下一步"/);
  assert.match(source, /<InsightBlock title="它是什么" text=\{insight\.summary\}/);
  assert.match(source, /<InsightBlock title="下一步" text=\{insight\.nextAction\}/);
  assert.doesNotMatch(source, /text=\{`\$\{insight\.summary\} \$\{insight\.relationText\}`\}/);
  assert.match(source, /\? "放入综述比较"/);
  assert.match(source, /深入整理关系、证据和综述位置/);
  assert.match(source, /当前从 \$\{stats\.confirmed\} 个正式节点中筛出/);
  assert.match(source, /support\.sharedExcerptCount >= 2/);
  assert.match(source, /label: "有共同原文"/);
  assert.match(source, /label: "仅有共同文献"/);
  assert.match(source, /knowledgeNeighborNodes\(node\)\.length/);
  assert.match(source, /\.filter\(\(neighbor\) => neighbor\.id !== node\.id\)/);
  assert.doesNotMatch(source, /support\.sharedPaperCount >= 3\) \{\s*return \{ level: "strong"/);
});
