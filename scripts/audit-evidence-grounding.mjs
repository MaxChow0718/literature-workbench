import { PrismaClient } from "@prisma/client";
import { buildGroundingCorpus, isSourceTextGrounded, sourceGroundingScore } from "../src/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";
import { assessClaimEvidenceSupport } from "../src/lib/claim-evidence-semantics.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const papers = await prisma.paper.findMany({
    where: { OR: [{ evidences: { some: {} } }, { evidenceLinks: { some: {} } }] },
    select: {
      id: true,
      title: true,
      abstract: true,
      pdfText: true,
      extractedText: true,
      pageTexts: { orderBy: { pageNumber: "asc" }, select: { pageNumber: true, content: true } },
      evidences: { select: { id: true, claimId: true, originalText: true, tags: true, claim: { select: { title: true, statement: true, explanation: true, topic: true } } } },
      evidenceLinks: { select: { id: true, claimId: true, originalText: true, relevanceNote: true, claim: { select: { title: true, statement: true, explanation: true, topic: true } } } },
    },
  });

  const grounded = [];
  const ungrounded = [];
  const invalidated = [];
  const semanticSupported = [];
  const semanticMismatch = [];
  for (const paper of papers) {
    const primaryPages = primaryArticlePageTexts(paper.pageTexts, paper.title);
    const corpus = buildGroundingCorpus(
      paper.title,
      paper.abstract,
      trimPrimaryArticleBackMatter(paper.pdfText, { minCutIndex: 420 }).content,
      trimPrimaryArticleBackMatter(paper.extractedText, { minCutIndex: 420 }).content,
      ...primaryPages.map((item) => item.content),
    );
    for (const evidence of paper.evidences) {
      const score = sourceGroundingScore(evidence.originalText, corpus);
      const claimTitle = evidence.claim?.statement || evidence.claim?.title || "";
      const semantic = assessClaimEvidenceSupport({ claimTitle, explanation: evidence.claim?.explanation, originalText: evidence.originalText, topic: evidence.claim?.topic });
      const item = { kind: "evidence", id: evidence.id, claimId: evidence.claimId, paperId: paper.id, paperTitle: paper.title, claimTitle, originalText: evidence.originalText, score, semantic, tags: evidence.tags };
      if (/原文无法定位|语义不支持|不可采用/.test(evidence.tags || "")) invalidated.push(item);
      else if (isSourceTextGrounded(evidence.originalText, corpus)) {
        grounded.push(item);
        (semantic.ok ? semanticSupported : semanticMismatch).push(item);
      } else ungrounded.push(item);
    }
    for (const link of paper.evidenceLinks) {
      const score = sourceGroundingScore(link.originalText, corpus);
      const claimTitle = link.claim?.statement || link.claim?.title || "";
      const semantic = assessClaimEvidenceSupport({ claimTitle, explanation: link.claim?.explanation, originalText: link.originalText, topic: link.claim?.topic });
      const item = { kind: "link", id: link.id, claimId: link.claimId, paperId: paper.id, paperTitle: paper.title, claimTitle, originalText: link.originalText, score, semantic, relevanceNote: link.relevanceNote };
      if (/原文无法定位|语义不支持|不可采用/.test(link.relevanceNote || "")) invalidated.push(item);
      else if (isSourceTextGrounded(link.originalText, corpus)) {
        grounded.push(item);
        (semantic.ok ? semanticSupported : semanticMismatch).push(item);
      } else ungrounded.push(item);
    }
  }

  if (shouldFix && ungrounded.length) {
    for (const item of ungrounded) {
      if (item.kind === "evidence") {
        await prisma.evidence.update({
          where: { id: item.id },
          data: { tags: addTag(item.tags, "原文无法定位,不可采用"), credibilityNote: "系统无法在当前 PDF 文本中重新定位该句；它可能是旧版 AI 概括而非原文。请回到阅读页重新选句。" },
        });
      } else {
        await prisma.evidenceLink.update({
          where: { id: item.id },
          data: { relevanceNote: "【原文无法定位，不可采用】系统无法在当前 PDF 文本中重新定位该句；请回到阅读页重新选句。" },
        });
      }
    }
    const affectedClaimIds = Array.from(new Set(ungrounded.map((item) => item.claimId)));
    for (const claimId of affectedClaimIds) {
      const claim = await prisma.claim.findUnique({
        where: { id: claimId },
        include: { evidences: { select: { tags: true } }, evidenceLinks: { select: { relevanceNote: true } } },
      });
      if (!claim) continue;
      const allUnusable = [
        ...claim.evidences.map((item) => /原文无法定位|不可采用/.test(item.tags || "")),
        ...claim.evidenceLinks.map((item) => /原文无法定位|不可采用/.test(item.relevanceNote || "")),
      ].every(Boolean);
      if (allUnusable) {
        await prisma.claim.update({ where: { id: claim.id }, data: { tags: addTag(claim.tags, "证据无法定位,不可采用") } });
      }
    }
  }

  if (shouldFix && semanticMismatch.length) {
    for (const item of semanticMismatch) {
      if (item.kind === "evidence") {
        await prisma.evidence.update({
          where: { id: item.id },
          data: {
            tags: addTag(item.tags, "观点与原文语义不支持,不可采用"),
            credibilityNote: `系统能在 PDF 中定位这段原文，但它不能充分支持当前观点：${item.semantic.reason}。请修改观点或重新选择证据。`,
          },
        });
      } else {
        await prisma.evidenceLink.update({
          where: { id: item.id },
          data: { relevanceNote: `【观点与原文语义不支持，不可采用】${item.semantic.reason}。请修改观点或重新选择证据。` },
        });
      }
    }
  }

  if (shouldFix && semanticMismatch.length) {
    const affectedClaimIds = Array.from(new Set(semanticMismatch.map((item) => item.claimId)));
    for (const claimId of affectedClaimIds) {
      const claim = await prisma.claim.findUnique({
        where: { id: claimId },
        include: { evidences: { select: { tags: true } }, evidenceLinks: { select: { relevanceNote: true } } },
      });
      if (!claim) continue;
      const records = [
        ...claim.evidences.map((item) => /原文无法定位|语义不支持|不可采用/.test(item.tags || "")),
        ...claim.evidenceLinks.map((item) => /原文无法定位|语义不支持|不可采用/.test(item.relevanceNote || "")),
      ];
      if (records.length && records.every(Boolean)) {
        await prisma.claim.update({ where: { id: claim.id }, data: { tags: addTag(claim.tags, "证据语义不支持,不可采用") } });
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "audit",
        paperCount: papers.length,
        evidenceRecordCount: grounded.length + ungrounded.length + invalidated.length,
        groundedRecordCount: grounded.length,
        ungroundedRecordCount: shouldFix ? 0 : ungrounded.length,
        invalidatedRecordCount: invalidated.length + (shouldFix ? ungrounded.length : 0),
        newlyInvalidatedCount: shouldFix ? ungrounded.length : 0,
        activeGroundedRatio:
          grounded.length + (shouldFix ? 0 : ungrounded.length)
            ? Math.round((grounded.length / (grounded.length + (shouldFix ? 0 : ungrounded.length))) * 100)
            : 100,
        semanticSupportedRecordCount: shouldFix ? semanticSupported.length : semanticSupported.length,
        semanticMismatchCount: shouldFix ? 0 : semanticMismatch.length,
        newlySemanticInvalidatedCount: shouldFix ? semanticMismatch.length : 0,
        activeSemanticSupportRatio:
          semanticSupported.length + (shouldFix ? 0 : semanticMismatch.length)
            ? Math.round((semanticSupported.length / (semanticSupported.length + (shouldFix ? 0 : semanticMismatch.length))) * 100)
            : 100,
        ungroundedPreview: ungrounded.slice(0, 15).map((item) => ({
          kind: item.kind,
          id: item.id,
          paperTitle: item.paperTitle,
          score: item.score,
          text: String(item.originalText || "").slice(0, 180),
        })),
        semanticMismatchPreview: semanticMismatch.slice(0, 15).map((item) => ({
          kind: item.kind,
          id: item.id,
          paperTitle: item.paperTitle,
          claim: String(item.claimTitle || "").slice(0, 140),
          reason: item.semantic.reason,
          text: String(item.originalText || "").slice(0, 180),
        })),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}

function addTag(tags, tagText) {
  return Array.from(new Set(`${tags || ""},${tagText}`.split(/[,;，；]+/).map((item) => item.trim()).filter(Boolean))).join(",");
}
