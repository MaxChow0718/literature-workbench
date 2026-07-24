import test from "node:test";
import assert from "node:assert/strict";
import { buildCoreVerificationPlan } from "../src/lib/review-verification.mjs";

function card(id, options = {}) {
  return {
    id,
    title: `文献 ${id}`,
    authors: "作者",
    year: "2025",
    journal: "农业经济问题",
    topic: options.topic || "农业社会化服务",
    theory: options.theory || "交易成本理论",
    method: options.method === undefined ? "固定效应模型" : options.method,
    finding: options.finding === undefined ? "社会化服务能够降低交易成本。" : options.finding,
    evidenceCount: options.evidenceCount ?? 3,
    score: options.score ?? 88,
    reviewed: options.reviewed ?? false,
    textQuality: options.textQuality || "good",
  };
}

test("large libraries are reduced to a manageable core verification queue", () => {
  const cards = Array.from({ length: 93 }, (_, index) => card(String(index + 1), { topic: index % 2 ? "数字农业" : "农业社会化服务" }));
  const clusters = [
    { papers: cards.filter((_, index) => index % 2 === 0) },
    { papers: cards.filter((_, index) => index % 2 === 1) },
  ];
  const plan = buildCoreVerificationPlan(cards, clusters);
  assert.equal(plan.targetCount, 12);
  assert.equal(plan.papers.length, 12);
  assert.equal(plan.requiredForDraft, 9);
  assert.ok(plan.papers.some((paper) => paper.topic === "数字农业"));
  assert.ok(plan.papers.some((paper) => paper.topic === "农业社会化服务"));
});

test("reviewed papers count toward the gate but are never auto-created", () => {
  const cards = [card("a", { reviewed: true }), card("b"), card("c"), card("d"), card("e"), card("f")];
  const plan = buildCoreVerificationPlan(cards, [{ papers: cards }]);
  assert.equal(plan.completedCount, 1);
  assert.equal(plan.requiredForDraft, 5);
  assert.equal(plan.completionScore, 20);
  assert.equal(plan.nextPaper?.reviewed, false);
  assert.equal(plan.papers.filter((paper) => paper.verified).length, 1);
});

test("weak text and missing academic fields stay visible as repair tasks", () => {
  const weak = card("weak", { textQuality: "weak", evidenceCount: 0, method: "待确认", finding: "待确认", score: 55 });
  const plan = buildCoreVerificationPlan([weak], [{ papers: [weak] }]);
  assert.equal(plan.papers[0].systemReady, false);
  assert.deepEqual(plan.papers[0].missing, ["正文质量", "原文证据", "主要结论", "研究方法"]);
  assert.equal(plan.papers[0].stage, "text");
  assert.match(plan.papers[0].reason, /先处理/);
});

test("pending key-info review routes to the academic cards before the reader", () => {
  const pending = card("pending", { score: 88 });
  pending.pendingKeyInfo = true;
  const plan = buildCoreVerificationPlan([pending], [{ papers: [pending] }]);
  assert.equal(plan.papers[0].systemReady, false);
  assert.equal(plan.papers[0].missing[0], "AI 精读卡片");
  assert.equal(plan.papers[0].stage, "analysis");
  assert.match(plan.papers[0].href, /^\/papers\/pending\?source=review-core&task=analysis/);
  assert.match(decodeURIComponent(plan.papers[0].href), /returnTo=\/review\?refreshCore=1&advanceCore=1#core-verification/);
});

test("an old read marker does not pass when evidence or core fields are missing", () => {
  const incomplete = card("read-but-incomplete", { reviewed: true, evidenceCount: 0, finding: "待确认" });
  const plan = buildCoreVerificationPlan([incomplete], [{ papers: [incomplete] }]);
  assert.equal(plan.completedCount, 0);
  assert.equal(plan.papers[0].reviewed, true);
  assert.equal(plan.papers[0].verified, false);
  assert.match(plan.papers[0].reason, /虽然已标记为已读/);
});

test("the queue exposes one ordered action and five visible quality gates", () => {
  const ready = card("ready");
  const plan = buildCoreVerificationPlan([ready], [{ papers: [ready] }]);
  assert.equal(plan.nextPaper?.stage, "finalize");
  assert.equal(plan.nextPaper?.actionLabel, "完成本篇核验");
  assert.deepEqual(plan.nextPaper?.checks.map((check) => check.label), ["题录", "全文", "精读卡片", "原文证据", "人工确认"]);
  assert.equal(plan.nextPaper?.dimensions.length, 8);
});

test("theoretical papers can pass the system gate without an empirical method", () => {
  const theoretical = card("theory", { method: "待确认", reviewed: true });
  theoretical.studyType = "theoretical";
  const plan = buildCoreVerificationPlan([theoretical], [{ papers: [theoretical] }]);
  assert.equal(plan.completedCount, 1);
  assert.equal(plan.papers[0].systemReady, true);
  assert.equal(plan.papers[0].studyTypeLabel, "理论文章");
  assert.equal(plan.papers[0].dimensions.find((item) => item.label === "研究方法")?.required, false);
});

test("empirical papers still require a method before final confirmation", () => {
  const empirical = card("empirical", { method: "待确认", reviewed: true });
  empirical.studyType = "empirical";
  const plan = buildCoreVerificationPlan([empirical], [{ papers: [empirical] }]);
  assert.equal(plan.completedCount, 0);
  assert.equal(plan.papers[0].systemReady, false);
  assert.equal(plan.papers[0].stage, "analysis");
  assert.ok(plan.papers[0].missing.includes("研究方法"));
});
