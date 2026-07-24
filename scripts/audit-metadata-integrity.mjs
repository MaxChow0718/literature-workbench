import { PrismaClient } from "@prisma/client";
import { inspectPublicationJournalIntegrity, inspectPublicationYearIntegrity } from "../src/lib/metadata-integrity.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

function synchronizeCitationYear(text, year) {
  if (!text || !year) return text;
  return text.replace(/(《[^》]{2,180}》[（(])(?:19|20)\d{2}(?=[，,）)])/g, `$1${year}`);
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      fileName: true,
      year: true,
      journal: true,
      doi: true,
      extractedText: true,
      pdfText: true,
      pageTexts: {
        orderBy: { pageNumber: "asc" },
        take: 3,
        select: { pageNumber: true, content: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const conflicts = [];
  const repairs = [];
  const review = [];
  const journalConflicts = [];
  const journalRepairs = [];
  let synchronizedEvidenceLinks = 0;
  for (const paper of papers) {
    const inspection = inspectPublicationYearIntegrity(paper);
    const journalInspection = inspectPublicationJournalIntegrity(paper);
    const updateData = {};
    if (inspection.conflict || inspection.shouldFill) {
      const item = {
        id: paper.id,
        title: paper.title,
        journal: paper.journal,
        doi: paper.doi,
        currentYear: inspection.currentYear,
        candidateYear: inspection.candidateYear,
        confidence: inspection.confidence,
        reason: inspection.reason,
        sources: inspection.sources,
      };
      if (inspection.conflict) conflicts.push(item);
      if (inspection.shouldReplace || inspection.shouldFill) {
        repairs.push(item);
        updateData.year = inspection.candidateYear;
      } else {
        review.push(item);
      }
    }
    if (journalInspection.conflict || journalInspection.shouldFill) {
      const item = {
        id: paper.id,
        title: paper.title,
        currentJournal: journalInspection.currentJournal,
        candidateJournal: journalInspection.candidateJournal,
        confidence: journalInspection.confidence,
        reason: journalInspection.reason,
        sources: journalInspection.sources,
      };
      if (journalInspection.conflict) journalConflicts.push(item);
      if (journalInspection.shouldReplace || journalInspection.shouldFill) {
        journalRepairs.push(item);
        updateData.journal = journalInspection.candidateJournal;
      }
    }
    if (shouldFix && Object.keys(updateData).length) await prisma.paper.update({ where: { id: paper.id }, data: updateData });
  }

  if (shouldFix) {
    const links = await prisma.evidenceLink.findMany({
      where: { chineseExplanation: { not: null } },
      select: { id: true, chineseExplanation: true, paper: { select: { year: true } } },
    });
    for (const link of links) {
      const next = synchronizeCitationYear(link.chineseExplanation, link.paper.year);
      if (next === link.chineseExplanation) continue;
      await prisma.evidenceLink.update({ where: { id: link.id }, data: { chineseExplanation: next } });
      synchronizedEvidenceLinks += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "audit",
        totalPapers: papers.length,
        conflicts: conflicts.length,
        safeRepairs: repairs.length,
        needsReview: review.length,
        journalConflicts: journalConflicts.length,
        safeJournalRepairs: journalRepairs.length,
        synchronizedEvidenceLinks,
        repairs,
        journalRepairs,
        review,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
