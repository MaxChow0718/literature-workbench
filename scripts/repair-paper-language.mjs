import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function inferLanguage(...values) {
  const sample = values.filter(Boolean).join("\n").slice(0, 20_000);
  const chinese = sample.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const latin = sample.match(/[A-Za-z]/g)?.length ?? 0;
  if (chinese >= 20 && chinese >= latin * 0.22) return "zh";
  if (latin >= 40 && latin > chinese * 2) return "en";
  return chinese >= latin ? "zh" : "en";
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: { id: true, title: true, abstract: true, extractedText: true, pdfText: true, language: true },
  });
  const repairs = papers
    .map((paper) => ({ id: paper.id, from: paper.language, to: inferLanguage(paper.title, paper.abstract, paper.extractedText, paper.pdfText) }))
    .filter((paper) => paper.from !== paper.to);

  for (const repair of repairs) {
    await prisma.paper.update({ where: { id: repair.id }, data: { language: repair.to } });
  }

  console.log(JSON.stringify({ checked: papers.length, repaired: repairs.length, zh: repairs.filter((item) => item.to === "zh").length, en: repairs.filter((item) => item.to === "en").length }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
