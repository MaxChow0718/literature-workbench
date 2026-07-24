import { PrismaClient } from "@prisma/client";
import { locateSourcePage } from "../src/lib/source-page-locator.mjs";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

try {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      pageTexts: { select: { pageNumber: true, content: true }, orderBy: { pageNumber: "asc" } },
      evidences: {
        where: { pageNumber: null },
        select: { id: true, excerptId: true, originalText: true, excerpt: { select: { id: true, pageNumber: true } } },
      },
      evidenceLinks: {
        select: { id: true, excerptId: true, originalText: true, excerpt: { select: { id: true, pageNumber: true } } },
      },
    },
  });

  const evidenceUpdates = [];
  const excerptCandidates = new Map();
  const skipped = { noPages: 0, tooShort: 0, noMatch: 0, ambiguous: 0, conflict: 0, noWritablePageField: 0 };

  for (const paper of papers) {
    if (!paper.pageTexts.length) {
      skipped.noPages += paper.evidences.length + paper.evidenceLinks.filter((item) => !item.excerpt?.pageNumber).length;
      continue;
    }

    for (const evidence of paper.evidences) {
      const match = locateSourcePage(evidence.originalText, paper.pageTexts);
      if (!match.ok) {
        skipped[match.reason] += 1;
        continue;
      }
      evidenceUpdates.push({ id: evidence.id, paperId: paper.id, paperTitle: paper.title, pageNumber: match.pageNumber, confidence: match.confidence, method: match.method });
      if (evidence.excerptId && !evidence.excerpt?.pageNumber) addExcerptCandidate(excerptCandidates, evidence.excerptId, match, paper.title);
    }

    for (const link of paper.evidenceLinks) {
      if (link.excerpt?.pageNumber) continue;
      const match = locateSourcePage(link.originalText, paper.pageTexts);
      if (!match.ok) {
        skipped[match.reason] += 1;
        continue;
      }
      if (!link.excerptId) {
        skipped.noWritablePageField += 1;
        continue;
      }
      addExcerptCandidate(excerptCandidates, link.excerptId, match, paper.title);
    }
  }

  const excerptUpdates = [];
  for (const [excerptId, candidates] of excerptCandidates) {
    const pages = new Set(candidates.map((item) => item.pageNumber));
    if (pages.size !== 1) {
      skipped.conflict += 1;
      continue;
    }
    const best = candidates.sort((left, right) => right.confidence - left.confidence)[0];
    excerptUpdates.push({ excerptId, ...best });
  }

  if (apply && (evidenceUpdates.length || excerptUpdates.length)) {
    await prisma.$transaction([
      ...evidenceUpdates.map((item) => prisma.evidence.update({ where: { id: item.id }, data: { pageNumber: item.pageNumber } })),
      ...excerptUpdates.map((item) => prisma.excerpt.update({ where: { id: item.excerptId }, data: { pageNumber: item.pageNumber } })),
    ]);
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "preview",
        paperCount: papers.length,
        evidencePageUpdates: evidenceUpdates.length,
        excerptPageUpdates: excerptUpdates.length,
        skipped,
        examples: evidenceUpdates.slice(0, 12).map(({ paperTitle, pageNumber, confidence, method }) => ({ paperTitle, pageNumber, confidence, method })),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}

function addExcerptCandidate(map, excerptId, match, paperTitle) {
  const candidates = map.get(excerptId) || [];
  candidates.push({ pageNumber: match.pageNumber, confidence: match.confidence, method: match.method, paperTitle });
  map.set(excerptId, candidates);
}
