import assert from "node:assert/strict";
import test from "node:test";
import { buildUnifiedReviewGate } from "../src/lib/review-overall-gate.mjs";

function input(overrides = {}) {
  return {
    readiness: { score: 96, systemSynthesisScore: 96, humanVerificationScore: 96 },
    verificationPlan: { targetCount: 10, completedCount: 10, requiredForDraft: 8, completionScore: 100 },
    crossPaperSynthesis: { confirmedCount: 3, pendingCount: 0, verifiedParagraphCount: 3, pending: [] },
    submissionCandidate: { status: "review_ready", score: 93, blockers: [] },
    outputAudit: { level: "pass", score: 100, summary: "内容门禁通过。" },
    researchGaps: [{ formalParagraphReady: true, maturityScore: 91 }],
    meta: { aiEnhanced: true, provider: "deepseek:deepseek-chat" },
    ...overrides,
  };
}

test("all hard gates must pass before the review is marked ready", () => {
  const result = buildUnifiedReviewGate(input());
  assert.equal(result.status, "review_ready");
  assert.ok(result.score >= 90);
  assert.equal(result.dimensions.length, 6);
});

test("high structure scores cannot hide the absence of confirmed cross-paper judgments", () => {
  const result = buildUnifiedReviewGate(input({
    crossPaperSynthesis: { confirmedCount: 0, pendingCount: 4, verifiedParagraphCount: 0, pending: [{ verificationHref: "/evidence?claimId=c1" }] },
    submissionCandidate: { status: "preflight", score: 88, blockers: ["判断待确认"] },
    researchGaps: [{ formalParagraphReady: false, maturityScore: 94 }],
  }));
  assert.equal(result.status, "blocked");
  assert.ok(result.score <= 45);
  assert.equal(result.actionHref, "/evidence?claimId=c1");
});

test("local-rule fallback is clearly capped even when all other diagnostics look strong", () => {
  const result = buildUnifiedReviewGate(input({ meta: { aiEnhanced: false, fallbackReason: "模型连接失败" } }));
  assert.ok(result.score <= 60);
  assert.notEqual(result.status, "review_ready");
  assert.equal(result.actionHref, "/settings#ai-settings");
});

test("unfinished core-paper verification routes the user to the next paper", () => {
  const result = buildUnifiedReviewGate(input({
    verificationPlan: {
      targetCount: 10,
      completedCount: 3,
      requiredForDraft: 8,
      completionScore: 30,
      nextPaper: { href: "/papers/p4?task=analysis" },
    },
  }));
  assert.ok(result.score < 90);
  assert.equal(result.actionHref, "/papers/p4?task=analysis");
  assert.match(result.nextAction, /已核验 3\/8 篇（候选池 10 篇）/);
});
