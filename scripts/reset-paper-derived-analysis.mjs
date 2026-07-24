import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const paperIds = (process.argv.find((item) => item.startsWith("--ids="))?.slice("--ids=".length) || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

if (!paperIds.length) throw new Error("必须使用 --ids=paperId1,paperId2 明确指定需要重建的文献。");

const structuredFields = {
  researchTopic: null,
  researchObject: null,
  researchRegion: null,
  dataSources: null,
  researchMethod: null,
  theoreticalBases: null,
  coreVariables: null,
  researchHypotheses: null,
  mainArguments: null,
  secondaryArguments: null,
  mainFindings: null,
  academicContribution: null,
  researchGaps: null,
  futureDirections: null,
  innovations: null,
  limitations: null,
  quotableStatements: null,
  relevanceToUser: null,
};

async function main() {
  const papers = await prisma.paper.findMany({
    where: { id: { in: paperIds } },
    select: {
      id: true,
      title: true,
      _count: {
        select: {
          keyInfoExtractions: true,
          aiSuggestions: true,
          knowledgeNodes: true,
          excerpts: true,
          evidences: true,
          evidenceLinks: true,
          notes: true,
        },
      },
    },
  });
  if (papers.length !== paperIds.length) {
    const found = new Set(papers.map((paper) => paper.id));
    throw new Error(`以下文献不存在：${paperIds.filter((id) => !found.has(id)).join("、")}`);
  }

  if (shouldFix) {
    await prisma.$transaction([
      prisma.keyInfoExtraction.deleteMany({ where: { paperId: { in: paperIds } } }),
      prisma.aiSuggestion.deleteMany({ where: { paperId: { in: paperIds } } }),
      prisma.paperKnowledgeNode.deleteMany({ where: { paperId: { in: paperIds } } }),
      prisma.paperTheory.deleteMany({ where: { paperId: { in: paperIds } } }),
      prisma.paper.updateMany({ where: { id: { in: paperIds } }, data: structuredFields }),
    ]);
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "audit",
        papers,
        preservedUserContent: ["notes", "excerpts", "evidences", "evidenceLinks"],
        clearedDerivedContent: ["keyInfoExtractions", "aiSuggestions", "paperKnowledgeNodes", "paperTheories", ...Object.keys(structuredFields)],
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
  .finally(async () => prisma.$disconnect());
