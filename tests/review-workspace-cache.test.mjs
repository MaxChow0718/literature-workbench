import test from "node:test";
import assert from "node:assert/strict";
import { buildReviewWorkspaceFingerprint } from "../src/lib/review-workspace-cache.mjs";

const basePaper = {
  id: "paper-1",
  title: "数字农业与农民增收",
  updatedAt: "2026-07-20T00:00:00.000Z",
  status: "processed",
  mainFindings: "数字技术降低信息成本。",
};

test("review fingerprint is stable across input ordering", () => {
  const first = buildReviewWorkspaceFingerprint({
    papers: [basePaper, { ...basePaper, id: "paper-2", title: "农业社会化服务" }],
    selectedIds: ["paper-2", "paper-1"],
    topic: "数字农业",
  });
  const second = buildReviewWorkspaceFingerprint({
    papers: [{ ...basePaper, id: "paper-2", title: "农业社会化服务" }, basePaper],
    selectedIds: ["paper-1", "paper-2"],
    topic: "数字农业",
  });
  assert.equal(first, second);
});

test("review fingerprint changes when a paper judgement is corrected", () => {
  const before = buildReviewWorkspaceFingerprint({ papers: [basePaper], topic: "数字农业" });
  const after = buildReviewWorkspaceFingerprint({
    papers: [{ ...basePaper, mainFindings: "数字技术的增收效应受数字能力约束。", updatedAt: "2026-07-21T00:00:00.000Z" }],
    topic: "数字农业",
  });
  assert.notEqual(before, after);
});

test("review fingerprint changes when evidence confirmation changes", () => {
  const before = buildReviewWorkspaceFingerprint({
    papers: [basePaper],
    claims: [{ id: "claim-1", statement: "数字技术促进增收", evidenceLinks: [] }],
    topic: "数字农业",
  });
  const after = buildReviewWorkspaceFingerprint({
    papers: [basePaper],
    claims: [{ id: "claim-1", statement: "数字技术促进增收", evidenceLinks: [{ id: "e-1", paper: { id: "paper-1" }, originalText: "实证结果显示收入显著提高。" }] }],
    topic: "数字农业",
  });
  assert.notEqual(before, after);
});

test("review fingerprint uses the current cache schema version", () => {
  const fingerprint = buildReviewWorkspaceFingerprint({ papers: [], topic: "cache schema" });
  assert.match(fingerprint, /^review-v3-/);
});
