import { PrismaClient } from "@prisma/client";
import { hasExactTag } from "../src/lib/tag-state.mjs";
import { canonicalPaperKey } from "../src/lib/paper-identity.mjs";
import { isGenericEvidenceClaimTitle } from "../src/lib/evidence-suggestion-policy.mjs";

const prisma = new PrismaClient();
const UNUSABLE = /不可采用|AI复核未通过|证据无法定位|原文无法定位/;
const TEMPLATE = /系统从可读原文|这是一条候选证据|请核对原文|待人工确认|根据文献内容生成|需要用户确认/;

try {
  const claims = await prisma.claim.findMany({
    include: {
      evidenceLinks: {
        select: {
          id: true,
          paperId: true,
          originalText: true,
          chineseExplanation: true,
          relevanceNote: true,
          paper: { select: { id: true, title: true, doi: true } },
          excerpt: { select: { pageNumber: true } },
        },
      },
      evidences: {
        select: {
          id: true,
          paperId: true,
          originalText: true,
          explanationZh: true,
          pageNumber: true,
          credibilityNote: true,
          tags: true,
          paper: { select: { id: true, title: true, doi: true } },
          excerpt: { select: { pageNumber: true } },
        },
      },
    },
  });

  const invalidatedClaims = claims.filter((claim) => UNUSABLE.test(String(claim.tags || "")));
  const activeClaims = claims.filter((claim) => !UNUSABLE.test(String(claim.tags || "")));
  const genericActiveClaims = activeClaims.filter((claim) =>
    isGenericEvidenceClaimTitle(claim.title || claim.statement),
  );
  const evidenceBackedClaims = activeClaims.filter((claim) => uniqueEvidenceForClaim(claim).length > 0);
  const confirmedClaims = evidenceBackedClaims.filter((claim) => hasExactTag(claim.tags, "用户确认"));
  const pendingClaims = evidenceBackedClaims.filter((claim) => !hasExactTag(claim.tags, "用户确认"));
  const activeEvidence = evidenceBackedClaims.flatMap((claim) => uniqueEvidenceForClaim(claim));
  const usableEvidence = activeEvidence.filter((item) => !item.unusable && isUsableSource(item.originalText));
  const pageReadyEvidence = usableEvidence.filter((item) => Number(item.pageNumber || 0) > 0);
  const cleanExplanationEvidence = usableEvidence.filter((item) => {
    const explanation = clean(item.explanation);
    return explanation.length >= 12 && !TEMPLATE.test(explanation);
  });
  const invalidEvidence = activeEvidence.filter((item) => !item.unusable && !isUsableSource(item.originalText));
  const unusableEvidence = activeEvidence.filter((item) => item.unusable);
  const templateExplanations = usableEvidence.filter((item) => TEMPLATE.test(clean(item.explanation)));
  const crossPaperClaims = evidenceBackedClaims.filter((claim) => usablePaperCount(claim) >= 2 && usableEvidenceCount(claim) >= 2);
  const confirmedCrossPaperClaims = crossPaperClaims.filter((claim) => hasExactTag(claim.tags, "用户确认"));

  const traceabilityScore = ratioScore(usableEvidence.length, activeEvidence.length);
  const pageReadinessScore = ratioScore(pageReadyEvidence.length, usableEvidence.length);
  const explanationQualityScore = ratioScore(cleanExplanationEvidence.length, usableEvidence.length);
  const userConfirmationScore = ratioScore(confirmedClaims.length, evidenceBackedClaims.length);
  const crossPaperSynthesisScore = Math.min(100, Math.round((confirmedCrossPaperClaims.length / 6) * 100));
  const materialReadinessScore = Math.round(
    traceabilityScore * 0.3 +
      pageReadinessScore * 0.2 +
      explanationQualityScore * 0.15 +
      userConfirmationScore * 0.2 +
      crossPaperSynthesisScore * 0.15,
  );

  const failures = [];
  if (!evidenceBackedClaims.length) failures.push("没有可用的观点证据链");
  if (genericActiveClaims.length) failures.push(`${genericActiveClaims.length} 条活动观点仍是泛化候选标题`);
  if (invalidEvidence.length) failures.push(`${invalidEvidence.length} 条活动证据缺少有效原文或疑似乱码`);
  if (templateExplanations.length) failures.push(`${templateExplanations.length} 条活动证据仍使用模板解释`);
  if (traceabilityScore < 90) failures.push(`原文可追溯率只有 ${traceabilityScore}%`);

  const systemAuditScore = Math.round(
    (invalidEvidence.length === 0 ? 30 : 0) +
      (templateExplanations.length === 0 ? 20 : 0) +
      20 +
      (traceabilityScore >= 90 ? 20 : Math.round(traceabilityScore * 0.2)) +
      (evidenceBackedClaims.length > 0 ? 10 : 0),
  );

  console.log(
    JSON.stringify(
      {
        claimCount: claims.length,
        activeClaimCount: activeClaims.length,
        invalidatedClaimCount: invalidatedClaims.length,
        evidenceBackedClaimCount: evidenceBackedClaims.length,
        confirmedClaimCount: confirmedClaims.length,
        pendingClaimCount: pendingClaims.length,
        genericActiveClaimCount: genericActiveClaims.length,
        uniqueEvidenceCount: activeEvidence.length,
        usableEvidenceCount: usableEvidence.length,
        unusableEvidenceCount: unusableEvidence.length,
        invalidEvidenceCount: invalidEvidence.length,
        pageReadyEvidenceCount: pageReadyEvidence.length,
        cleanExplanationEvidenceCount: cleanExplanationEvidence.length,
        templateExplanationCount: templateExplanations.length,
        crossPaperClaimCount: crossPaperClaims.length,
        confirmedCrossPaperClaimCount: confirmedCrossPaperClaims.length,
        traceabilityScore,
        pageReadinessScore,
        explanationQualityScore,
        userConfirmationScore,
        crossPaperSynthesisScore,
        materialReadinessScore,
        systemAuditScore,
        status: failures.length ? "FAIL" : "PASS",
        failures,
        crossPaperClaimPreview: crossPaperClaims.slice(0, 12).map((claim) => ({
          id: claim.id,
          title: claim.title,
          tags: claim.tags,
          paperCount: usablePaperCount(claim),
          evidenceCount: usableEvidenceCount(claim),
        })),
        genericActiveClaimPreview: genericActiveClaims.slice(0, 10).map((claim) => ({
          id: claim.id,
          title: claim.title || claim.statement,
          tags: claim.tags,
        })),
        unusableEvidencePreview: unusableEvidence.slice(0, 10).map((item) => ({
          claimId: item.claimId,
          claimTitle: item.claimTitle,
          paperId: item.paperId,
          text: clean(item.originalText).slice(0, 160),
        })),
      },
      null,
      2,
    ),
  );
  if (failures.length) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

function uniqueEvidenceForClaim(claim) {
  const byKey = new Map();
  const add = (item) => {
    const source = clean(item.originalText);
    const key = `${item.paperKey || item.paperId}:${normalize(source).slice(0, 180)}`;
    if (!item.paperId || !source || !normalize(source)) return;
    const previous = byKey.get(key);
    if (!previous || (!previous.pageNumber && item.pageNumber) || (previous.unusable && !item.unusable)) byKey.set(key, item);
  };
  for (const item of claim.evidenceLinks || []) {
    add({
      kind: "link",
      claimId: claim.id,
      claimTitle: claim.title,
      paperId: item.paperId,
      paperKey: canonicalPaperKey(item.paper),
      originalText: item.originalText,
      explanation: item.chineseExplanation,
      pageNumber: item.excerpt?.pageNumber || null,
      unusable: UNUSABLE.test(String(item.relevanceNote || "")),
    });
  }
  for (const item of claim.evidences || []) {
    add({
      kind: "evidence",
      claimId: claim.id,
      claimTitle: claim.title,
      paperId: item.paperId,
      paperKey: canonicalPaperKey(item.paper),
      originalText: item.originalText,
      explanation: item.explanationZh,
      pageNumber: item.pageNumber || item.excerpt?.pageNumber || null,
      unusable: UNUSABLE.test(`${item.tags || ""} ${item.credibilityNote || ""}`),
    });
  }
  return Array.from(byKey.values());
}

function usableEvidenceCount(claim) {
  return uniqueEvidenceForClaim(claim).filter((item) => !item.unusable && isUsableSource(item.originalText)).length;
}

function usablePaperCount(claim) {
  return new Set(
    uniqueEvidenceForClaim(claim)
      .filter((item) => !item.unusable && isUsableSource(item.originalText))
      .map((item) => item.paperKey),
  ).size;
}

function isUsableSource(value) {
  const text = clean(value);
  if (text.length < 24) return false;
  if (/[�]{2,}|(?:\d\s+){8,}\d|\(cid:\d+\)/i.test(text)) return false;
  if (TEMPLATE.test(text)) return false;
  return true;
}

function clean(value) {
  return String(value || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
}

function normalize(value) {
  return clean(value).toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

function ratioScore(value, total) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}
