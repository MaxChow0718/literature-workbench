import test from "node:test";
import assert from "node:assert/strict";
import { buildCrossPaperAnalysis } from "../src/lib/cross-paper-analysis.mjs";

function evidence(id, paperId, decision, statement) {
  return {
    id,
    paperId,
    excerptId: `excerpt-${id}`,
    originalText: `${statement}，原文在实证结果部分报告了完整的方向、样本和统计结果。`,
    explanationZh: statement,
    pageNumber: 8,
    tags: `人工核验:${decision}`,
    paper: {
      id: paperId,
      title: `文献${paperId}`,
      journal: "中国农村经济",
      year: 2024,
      doi: `10.1000/${paperId}`,
      authors: [{ author: { name: "作者" } }],
    },
    excerpt: { id: `excerpt-${id}`, pageNumber: 8, sourceSection: "实证结果" },
  };
}

function claim(overrides = {}) {
  return {
    id: "claim-1",
    title: "数字技术与农户增收",
    topic: "数字技术促进农户增收",
    statement: "数字技术通过降低信息成本促进农户增收",
    explanation: "信息获取成本下降是主要机制。",
    tags: "用户确认",
    evidences: [
      evidence("1", "p1", "支持", "数字技术显著降低信息成本并提高农户收入"),
      evidence("2", "p2", "支持", "互联网使用提高了农户经营收入"),
    ],
    evidenceLinks: [],
    ...overrides,
  };
}

test("verified evidence from independent papers forms an auditable consensus cluster", () => {
  const result = buildCrossPaperAnalysis([claim()], ["p1", "p2"]);
  assert.equal(result.consensus.length, 1);
  assert.equal(result.consensus[0].verified, true);
  assert.equal(result.consensus[0].trace.pageCoverage, 100);
  assert.match(result.consensus[0].judgment, /当前已核验/);
});

test("counter evidence creates a dispute and an evidence-bounded gap candidate", () => {
  const disputed = claim({
    evidences: [
      evidence("1", "p1", "支持", "数字技术显著提高农户收入"),
      evidence("2", "p2", "反向", "数字技术投入在小农户样本中没有显著增收作用"),
    ],
  });
  const result = buildCrossPaperAnalysis([disputed], ["p1", "p2"]);
  assert.equal(result.disputes.length, 1);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].type, "controversy");
  assert.match(result.gaps[0].whyCandidate, /不能仅凭本地库缺少文献/);
});

test("missing local evidence alone is never labeled as an academic research gap", () => {
  const result = buildCrossPaperAnalysis([
    claim({
      tags: "待用户确认",
      evidences: [evidence("1", "p1", "支持", "数字技术显著提高农户收入")],
    }),
  ], ["p1"]);
  assert.equal(result.gaps.length, 0);
  assert.equal(result.clusters[0].kind, "single");
});

test("boundary evidence produces a boundary research question", () => {
  const bounded = claim({
    evidences: [
      evidence("1", "p1", "支持", "数字技术显著提高农户收入"),
      evidence("2", "p2", "限定", "该效应只在高人力资本农户中显著"),
    ],
  });
  const result = buildCrossPaperAnalysis([bounded], ["p1", "p2"]);
  assert.equal(result.boundaries.length, 1);
  assert.equal(result.gaps[0].type, "boundary");
  assert.match(result.gaps[0].suggestedQuestion, /不同地区、研究对象、数据和方法条件/);
});

test("opposite claim wording stays unverified until both sides are confirmed", () => {
  const positive = claim({
    id: "claim-positive",
    statement: "数字技术显著提高农户收入",
    evidences: [evidence("positive", "p1", "支持", "数字技术显著提高农户收入")],
  });
  const negative = claim({
    id: "claim-negative",
    statement: "数字技术显著降低农户收入",
    tags: "待用户确认",
    evidences: [evidence("negative", "p2", "支持", "数字技术显著降低农户收入")],
  });
  const result = buildCrossPaperAnalysis([positive, negative], ["p1", "p2"]);

  assert.equal(result.disputes.length, 1);
  assert.equal(result.disputes[0].verified, false);
  assert.equal(result.gaps[0].status, "verification_required");
  assert.ok(result.gaps[0].missingEvidence.includes("分别确认相反方向的跨文献判断"));
});

test("a broad shared topic cannot merge unrelated academic judgments", () => {
  const literacy = claim({
    id: "claim-literacy",
    topic: "数字乡村",
    statement: "农民数字素养短板阻碍学习型社会建设",
    evidences: [evidence("literacy", "p1", "支持", "农民数字素养不足限制了在线学习参与")],
  });
  const income = claim({
    id: "claim-income",
    topic: "数字乡村",
    statement: "数字乡村建设通过就业渠道提高农户收入",
    evidences: [evidence("income", "p2", "支持", "数字乡村建设通过增加就业机会提高农户收入")],
  });
  const result = buildCrossPaperAnalysis([literacy, income], ["p1", "p2"]);

  assert.equal(result.clusters.length, 2);
  assert.equal(result.consensus.length, 0);
  assert.ok(result.clusters.every((cluster) => cluster.kind === "single"));
});
