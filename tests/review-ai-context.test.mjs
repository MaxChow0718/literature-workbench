import assert from "node:assert/strict";
import test from "node:test";
import { buildReviewAiContext, compactReviewText } from "../src/lib/review-ai-context.mjs";

function paper(index) {
  const long = `paper-${index} ` + "long academic evidence ".repeat(250);
  return {
    id: `paper-${index}`,
    title: long,
    authors: long,
    year: "2026",
    journal: long,
    topic: long,
    theory: long,
    method: long,
    data: long,
    variables: long,
    hypothesis: long,
    finding: long,
    contribution: long,
    limitation: long,
    explicitGap: long,
    future: long,
    evidenceCount: 20 - index,
    score: 90 - index,
    reviewed: true,
    evidenceCandidates: Array.from({ length: 4 }, (_, candidateIndex) => ({
      text: `${long}-${candidateIndex}`,
      explanation: long,
      writingUse: "literature review",
      pageNumber: candidateIndex + 1,
    })),
  };
}

test("compactReviewText normalizes whitespace and enforces a hard limit", () => {
  const result = compactReviewText("  a   b   c  ".repeat(30), 32);
  assert.ok(result.length <= 32);
  assert.doesNotMatch(result, /\s{2,}/);
});

test("review AI context remains bounded and representative for a large corpus", () => {
  const cards = Array.from({ length: 80 }, (_, index) => paper(index));
  const clusters = Array.from({ length: 12 }, (_, index) => ({
    label: `cluster-${index}`,
    papers: cards.slice(index * 2, index * 2 + 4),
    evidenceCount: 12,
    theories: ["theory ".repeat(100)],
    methods: ["method ".repeat(100)],
    dataSources: ["data ".repeat(100)],
    findings: ["finding ".repeat(100)],
    gaps: ["gap ".repeat(100)],
  }));
  const hugeAnalysisItem = {
    title: "analysis ".repeat(200),
    topic: "topic ".repeat(200),
    kind: "consensus",
    status: "verified",
    paperCount: 8,
    evidenceCount: 20,
    judgment: "judgment ".repeat(200),
    evidenceBoundary: "boundary ".repeat(200),
    conflictAxes: ["method", "region"],
    statements: ["statement ".repeat(200)],
    sources: Array.from({ length: 50 }, () => ({ text: "private raw source ".repeat(200) })),
    trace: { score: 92, pageCoverage: 100 },
  };
  const context = buildReviewAiContext({
    cards,
    clusters,
    localPackage: {
      thesis: { title: "thesis ".repeat(200), centralArgument: "argument ".repeat(200) },
      researchGaps: Array.from({ length: 8 }, () => ({ title: "gap ".repeat(200), whyGap: "why ".repeat(200) })),
      writingDirections: Array.from({ length: 8 }, () => ({ title: "direction ".repeat(200), pitch: "pitch ".repeat(200) })),
      qualityWarnings: Array.from({ length: 12 }, () => "warning ".repeat(200)),
      crossPaperAnalysis: {
        summary: { clusterCount: 12, statement: "summary ".repeat(200) },
        consensus: [hugeAnalysisItem, hugeAnalysisItem],
        disputes: [hugeAnalysisItem, hugeAnalysisItem],
        boundaries: [hugeAnalysisItem, hugeAnalysisItem],
        gaps: [hugeAnalysisItem, hugeAnalysisItem],
      },
    },
  });
  const serialized = JSON.stringify(context);

  assert.ok(serialized.length <= 28_000, `context was ${serialized.length} characters`);
  assert.ok(context.cards.length >= 3);
  assert.ok(context.cards.length <= 12);
  assert.equal(context.corpus.paperCount, 80);
  assert.equal(context.contextVersion, "review-ai-context-v2");
  assert.doesNotMatch(serialized, /private raw source/);
  assert.ok(context.cards.some((item) => item.id === "paper-0"));
});
