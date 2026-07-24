import test from "node:test";
import assert from "node:assert/strict";
import { buildReviewAuditCopy } from "../src/lib/review-audit-copy.mjs";

test("review-state warnings tell the user to verify evidence instead of rewriting gaps", () => {
  const result = buildReviewAuditCopy([
    { id: "actionability", status: "pass", detail: "每个研究方向都有问题和核验动作。" },
    { id: "review_state", status: "warning", detail: "已复核 1/100 篇，但没有已确认的跨文献判断。" },
  ], "核心文献已完成 1/12 篇，形成正文前至少需要 9 篇。");

  assert.equal(result.level, "warning");
  assert.match(result.summary, /已复核 1\/100 篇/);
  assert.doesNotMatch(result.summary, /缺少明确核验动作/);
  assert.match(result.nextAction, /核心文献已完成 1\/12 篇/);
});

test("actionability warnings still point to the missing research question", () => {
  const result = buildReviewAuditCopy([
    { id: "actionability", status: "warning", detail: "1 个方向缺少明确研究问题或补证动作。" },
  ]);

  assert.match(result.summary, /缺少明确研究问题/);
  assert.match(result.nextAction, /明确问题/);
});
