export function scoreResearchCluster(input = {}) {
  const paperCount = finiteCount(input.paperCount);
  const evidenceCount = finiteCount(input.evidenceCount);
  const confirmedPaperCount = finiteCount(input.confirmedPaperCount);
  const theoryCount = finiteCount(input.theoryCount);
  const methodCount = finiteCount(input.methodCount);
  const traceablePaperCount = finiteCount(input.traceablePaperCount);
  const traceabilityPenalty = traceablePaperCount === 0 ? 32 : traceablePaperCount === 1 ? 12 : 0;
  const rawScore = Math.round(
    Math.min(paperCount, 5) * 6 +
      Math.min(evidenceCount, 6) * 5 +
      Math.min(theoryCount, 4) * 2 +
      Math.min(methodCount, 4) * 2 +
      Math.min(confirmedPaperCount, 3) * 6 -
      traceabilityPenalty,
  );
  const evidenceCap = researchClusterEvidenceCap({ evidenceCount, confirmedPaperCount });
  return clamp(Math.min(rawScore, evidenceCap), 0, 96);
}

export function researchClusterEvidenceCap(input = {}) {
  const evidenceCount = finiteCount(input.evidenceCount);
  const confirmedPaperCount = finiteCount(input.confirmedPaperCount);
  if (evidenceCount >= 3) return confirmedPaperCount ? 96 : 84;
  if (evidenceCount >= 1) return confirmedPaperCount ? 88 : 76;
  if (confirmedPaperCount >= 2) return 76;
  if (confirmedPaperCount === 1) return 68;
  return 58;
}

export function researchClusterReviewCap(confirmedPaperCount) {
  const count = finiteCount(confirmedPaperCount);
  if (count >= 3) return 96;
  if (count >= 2) return 90;
  if (count === 1) return 82;
  return 72;
}

export function researchWorkspaceReviewCap(input = {}) {
  const paperCount = finiteCount(input.paperCount);
  const reviewedCount = finiteCount(input.reviewedCount);
  const reviewedRatio = paperCount ? reviewedCount / paperCount : 0;
  if (!paperCount) return 48;
  if (!reviewedCount) return 58;
  if (reviewedCount < 3) return 68;
  if (reviewedRatio < 0.1) return 76;
  if (reviewedRatio < 0.35) return 86;
  if (reviewedRatio < 0.7) return 92;
  return 96;
}

export function researchEvidenceReviewCap(reviewedCount) {
  const count = finiteCount(reviewedCount);
  if (!count) return 45;
  if (count < 3) return 58;
  if (count < 5) return 72;
  if (count < 10) return 84;
  return 96;
}

function finiteCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
