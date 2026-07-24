import test from "node:test";
import assert from "node:assert/strict";
import { calculateTaskCost, estimateTokenUsage, summarizeTaskRuns } from "../src/lib/task-metrics.mjs";

test("task metrics calculate configurable token cost", () => {
  const cost = calculateTaskCost({
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    inputCostPerMillion: 1,
    outputCostPerMillion: 2,
  });
  assert.equal(cost, 2_000_000);
});

test("task metrics estimate mixed Chinese and English tokens", () => {
  const usage = estimateTokenUsage("农业经济 research design", "证据约束综述");
  assert.ok(usage.inputTokens > 0);
  assert.ok(usage.outputTokens > 0);
  assert.equal(usage.source, "estimated");
});

test("task metrics expose success, correction rate and unit cost", () => {
  const summary = summarizeTaskRuns([
    {
      taskType: "paper_close_reading",
      provider: "deepseek",
      modelVersion: "v2",
      skillName: "paper_close_reading",
      skillVersion: "2.0.0",
      promptVersion: "p2",
      createdAt: "2026-07-24T02:00:00.000Z",
      status: "success",
      successItems: 2,
      failedItems: 0,
      humanReviewedItems: 2,
      humanCorrections: 1,
      costMicros: 1200,
      inputTokens: 100,
      outputTokens: 50,
      durationMs: 1000,
    },
    {
      taskType: "paper_close_reading",
      provider: "deepseek",
      modelVersion: "v1",
      skillName: "paper_close_reading",
      skillVersion: "1.0.0",
      promptVersion: "p1",
      createdAt: "2026-07-23T02:00:00.000Z",
      status: "failed",
      successItems: 0,
      failedItems: 1,
      costMicros: 300,
      durationMs: 500,
    },
  ]);
  assert.equal(summary.completeTaskSuccessRate, 50);
  assert.equal(summary.itemSuccessRate, 66.7);
  assert.equal(summary.humanCorrectionRate, 50);
  assert.equal(summary.unitTaskCostMicros, 750);
  assert.equal(summary.currentVersionTaskSuccessRate, 100);
  assert.equal(summary.currentVersionRunCount, 1);
  assert.equal(summary.currentVersionsByTask[0].taskType, "paper_close_reading");
  assert.equal(summary.currentVersionsByTask[0].successRate, 100);
  assert.equal(summary.recentTaskSuccessRate, 50);
});

test("human review records do not inflate model task success rate", () => {
  const summary = summarizeTaskRuns([
    { taskType: "paper_close_reading", provider: "deepseek", status: "failed", failedItems: 1 },
    {
      taskType: "paper_close_reading",
      provider: "human",
      status: "success",
      successItems: 4,
      humanReviewedItems: 4,
      humanCorrections: 1,
    },
  ]);

  assert.equal(summary.runCount, 2);
  assert.equal(summary.operationalRunCount, 1);
  assert.equal(summary.completeTaskSuccessRate, 0);
  assert.equal(summary.humanReviewedItems, 4);
  assert.equal(summary.humanCorrectionRate, 25);
});

test("an empty human-review sample is reported as unknown instead of zero correction", () => {
  const summary = summarizeTaskRuns([
    {
      taskType: "summarize_paper",
      status: "success",
      provider: "deepseek",
      modelVersion: "deepseek-v4-flash",
      humanReviewedItems: 0,
      humanCorrections: 0,
    },
  ]);

  assert.equal(summary.humanReviewedItems, 0);
  assert.equal(summary.humanCorrectionRate, null);
  assert.equal(summary.byTask[0].correctionRate, null);
});

test("current version success is calculated independently for each task type", () => {
  const summary = summarizeTaskRuns([
    {
      taskType: "top_journal_literature_review",
      provider: "deepseek",
      modelVersion: "review-model",
      skillName: "evidence_review_synthesis",
      skillVersion: "4.2.0",
      promptVersion: "review-v6",
      createdAt: "2026-07-24T03:00:00.000Z",
      status: "success",
      successItems: 1,
      costMicros: 2000,
    },
    {
      taskType: "translate_text",
      provider: "deepseek",
      modelVersion: "translation-model",
      skillName: "academic_translation",
      skillVersion: "2.2.0",
      promptVersion: "translation-v3",
      createdAt: "2026-07-24T04:00:00.000Z",
      status: "failed",
      failedItems: 1,
      costMicros: 100,
    },
  ]);

  const review = summary.currentVersionsByTask.find((item) => item.taskType === "top_journal_literature_review");
  const translation = summary.currentVersionsByTask.find((item) => item.taskType === "translate_text");
  assert.equal(review.successRate, 100);
  assert.equal(translation.successRate, 0);
});
