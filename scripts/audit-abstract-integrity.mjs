import { PrismaClient } from "@prisma/client";
import { inspectAbstractIntegrity } from "../src/lib/metadata-integrity.mjs";

const prisma = new PrismaClient();
const fix = process.argv.includes("--fix");
const strict = process.argv.includes("--strict");

async function main() {
  const papers = await prisma.paper.findMany({
    select: { id: true, title: true, abstract: true, extractedText: true, pdfText: true },
    orderBy: { updatedAt: "desc" },
  });
  const repairs = [];
  for (const paper of papers) {
    const review = inspectAbstractIntegrity(paper);
    if (!review.replace) continue;
    repairs.push({
      id: paper.id,
      title: paper.title,
      reason: review.reason,
      currentOverlap: Number(review.currentOverlap.toFixed(3)),
      candidateOverlap: Number(review.candidateOverlap.toFixed(3)),
      before: review.current.slice(0, 240),
      after: review.candidate.slice(0, 240),
    });
    if (fix) await prisma.paper.update({ where: { id: paper.id }, data: { abstract: review.candidate } });
  }
  console.log(JSON.stringify({ mode: fix ? "fixed" : "audit_only", papers: papers.length, repairCount: repairs.length, examples: repairs.slice(0, 16) }, null, 2));
  if (strict && repairs.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
