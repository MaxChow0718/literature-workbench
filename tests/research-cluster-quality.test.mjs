import test from "node:test";
import assert from "node:assert/strict";
import {
  researchClusterReviewCap,
  researchEvidenceReviewCap,
  researchWorkspaceReviewCap,
  scoreResearchCluster,
} from "../src/lib/research-cluster-quality.mjs";

test("many unconfirmed candidate papers cannot create a perfect research cluster", () => {
  const score = scoreResearchCluster({
    paperCount: 43,
    evidenceCount: 0,
    confirmedPaperCount: 0,
    theoryCount: 6,
    methodCount: 6,
    traceablePaperCount: 6,
  });
  assert.ok(score <= 58);
});

test("semantic evidence without any confirmed close reading remains a candidate", () => {
  const score = scoreResearchCluster({
    paperCount: 20,
    evidenceCount: 4,
    confirmedPaperCount: 0,
    theoryCount: 3,
    methodCount: 3,
    traceablePaperCount: 6,
  });
  assert.ok(score <= 84);
  assert.equal(researchClusterReviewCap(0), 72);
});

test("confirmed papers and node-specific evidence can reach the high-quality range", () => {
  const score = scoreResearchCluster({
    paperCount: 8,
    evidenceCount: 6,
    confirmedPaperCount: 3,
    theoryCount: 2,
    methodCount: 2,
    traceablePaperCount: 6,
  });
  assert.ok(score >= 85 && score <= 96);
  assert.equal(researchClusterReviewCap(3), 96);
});

test("a large automatically parsed library is not review-ready without close reading", () => {
  assert.equal(researchWorkspaceReviewCap({ paperCount: 93, reviewedCount: 2 }), 68);
  assert.equal(researchEvidenceReviewCap(2), 58);
});

test("workspace readiness rises only after a meaningful confirmed sample", () => {
  assert.equal(researchWorkspaceReviewCap({ paperCount: 30, reviewedCount: 3 }), 86);
  assert.equal(researchWorkspaceReviewCap({ paperCount: 30, reviewedCount: 22 }), 96);
  assert.equal(researchEvidenceReviewCap(10), 96);
});
