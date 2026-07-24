import assert from "node:assert/strict";
import test from "node:test";
import { assessKnowledgeNodeQuality, normalizeKnowledgeNodeTitle, suggestedKnowledgeNodeType } from "../src/lib/knowledge-node-quality.mjs";

test("high-support research topics are core network nodes", () => {
  const quality = assessKnowledgeNodeQuality({ title: "农业社会化服务", type: "topic", paperCount: 48, evidenceCount: 20, confirmedByUser: true });
  assert.equal(quality.coreReady, true);
  assert.equal(quality.level, "core");
  assert.ok(quality.score >= 90);
});

test("single-paper generic methods stay as details instead of becoming the network center", () => {
  const quality = assessKnowledgeNodeQuality({ title: "机制检验", type: "method", paperCount: 1, evidenceCount: 0, confirmedByUser: true });
  assert.equal(quality.displayable, true);
  assert.equal(quality.coreReady, false);
  assert.equal(quality.level, "detail");
});

test("climate measures are variables rather than data sources", () => {
  assert.equal(suggestedKnowledgeNodeType("降水", "data"), "variable");
  const quality = assessKnowledgeNodeQuality({ title: "降水", type: "data", paperCount: 1, confirmedByUser: true });
  assert.equal(quality.typeMatched, false);
  assert.equal(quality.coreReady, false);
});

test("databases and survey samples remain valid data-source nodes", () => {
  const quality = assessKnowledgeNodeQuality({ title: "中国家庭金融调查（CHFS）", type: "data", paperCount: 4, confirmedByUser: true });
  assert.equal(quality.typeMatched, true);
  assert.equal(quality.coreReady, true);
});

test("established methods and theories are not mistaken for noise", () => {
  for (const title of ["工具变量法", "合成控制法", "文献研究", "非期望产出 MinDS 超效率 MetaFrontier-Malmquist 指数"]) {
    assert.equal(assessKnowledgeNodeQuality({ title, type: "method" }).displayable, true, title);
  }
  for (const title of ["信息经济学", "动态综合气候经济(DICE)模型"]) {
    assert.equal(assessKnowledgeNodeQuality({ title, type: "theory" }).displayable, true, title);
  }
});

test("broken English fragments and generic theory fragments are rejected", () => {
  assert.equal(assessKnowledgeNodeQuality({ title: "Chengdu and through", type: "topic" }).displayable, false);
  assert.equal(assessKnowledgeNodeQuality({ title: "产出", type: "theory" }).displayable, false);
});

test("a noun phrase cannot masquerade as a research gap", () => {
  const quality = assessKnowledgeNodeQuality({ title: "plantation structure", type: "gap", paperCount: 1 });
  assert.equal(quality.suggestedType, "concept");
  assert.equal(quality.coreReady, false);
});

test("truncated data and pseudo-gap fragments are rejected while stable sources survive", () => {
  for (const title of ["个试点", "现有材料显示然而", "并借助其中证监会行业分类选项", "以识别促进养殖与种植户合作的障碍"]) {
    assert.equal(assessKnowledgeNodeQuality({ title, type: "gap" }).displayable, false, title);
  }
  assert.equal(assessKnowledgeNodeQuality({ title: "黑龙江省兰西县案例材料", type: "data" }).typeMatched, true);
  assert.equal(assessKnowledgeNodeQuality({ title: "政策文件与文献资料", type: "data" }).typeMatched, true);
  assert.equal(suggestedKnowledgeNodeType("文献综述与政策分析", "data"), "method");
  assert.equal(suggestedKnowledgeNodeType("养殖户外包处理畜禽粪污的比例较低", "gap"), "finding");
});

test("method abbreviations keep balanced parentheses", () => {
  assert.equal(normalizeKnowledgeNodeTitle("含交互项的随机前沿生产函数模型（SFA）"), "含交互项的随机前沿生产函数模型（SFA）");
  assert.equal(normalizeKnowledgeNodeTitle("随机前沿生产函数模型(SFA)"), "随机前沿生产函数模型(SFA)");
});
