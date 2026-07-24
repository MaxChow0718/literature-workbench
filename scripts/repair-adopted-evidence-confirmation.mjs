import { PrismaClient } from "@prisma/client";
import { assessAdoptedEvidenceConfirmation, markEvidenceTagsConfirmed } from "../src/lib/evidence-confirmation.mjs";
import { hasExactTag } from "../src/lib/tag-state.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const candidateClaims = await prisma.claim.findMany({
    where: {
      tags: { contains: "AI建议已采用" },
    },
    include: {
      evidenceLinks: { select: { id: true, originalText: true, chineseExplanation: true, paperId: true } },
      evidences: { select: { id: true, originalText: true, explanationZh: true, paperId: true, tags: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const claims = candidateClaims.filter((claim) => !hasExactTag(claim.tags, "用户确认"));

  const accepted = [];
  const rejected = [];

  for (const claim of claims) {
    const candidates = [
      ...claim.evidences.map((item) => ({
        originalText: item.originalText,
        explanation: item.explanationZh || claim.explanation,
        paperId: item.paperId,
      })),
      ...claim.evidenceLinks.map((item) => ({
        originalText: item.originalText,
        explanation: item.chineseExplanation || claim.explanation,
        paperId: item.paperId,
      })),
    ];
    const assessments = candidates.map((candidate) => ({
      candidate,
      result: assessAdoptedEvidenceConfirmation({
        title: claim.title,
        statement: claim.statement,
        originalText: candidate.originalText,
        explanation: candidate.explanation,
      }),
    }));
    const passing = assessments.find((item) => item.result.ok);
    if (!passing) {
      rejected.push({
        id: claim.id,
        title: claim.title || claim.statement,
        reasons: Array.from(new Set(assessments.flatMap((item) => item.result.reasons))).slice(0, 5),
      });
      continue;
    }
    accepted.push({ id: claim.id, title: claim.title || claim.statement, evidencePaperId: passing.candidate.paperId });
  }

  if (shouldFix && accepted.length) {
    for (const item of accepted) {
      const claim = claims.find((candidate) => candidate.id === item.id);
      if (!claim) continue;
      await prisma.$transaction([
        prisma.claim.update({ where: { id: claim.id }, data: { tags: markEvidenceTagsConfirmed(claim.tags) } }),
        ...claim.evidences.map((evidence) =>
          prisma.evidence.update({ where: { id: evidence.id }, data: { tags: markEvidenceTagsConfirmed(evidence.tags || "AI建议已采用") } }),
        ),
      ]);
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        legacyAdoptedClaimCount: claims.length,
        safeToConfirmCount: accepted.length,
        keptForManualReviewCount: rejected.length,
        acceptedPreview: accepted.slice(0, 8),
        rejectedPreview: rejected.slice(0, 8),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}
