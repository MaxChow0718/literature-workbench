import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

async function main() {
  const [openDrafts, pendingSuggestions] = await Promise.all([
    prisma.keyInfoExtraction.findMany({
      where: { status: { in: ["pending", "needs_review"] } },
      select: { id: true, userId: true, workspaceId: true, paperId: true, resultJson: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.aiSuggestion.findMany({
      where: { type: "key_info_extraction", status: "pending" },
      select: { id: true, paperId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const draftsByPaper = groupByPaper(openDrafts);
  const suggestionsByPaper = groupByPaper(pendingSuggestions.filter((item) => item.paperId));
  const supersedeIds = pendingSuggestions.filter((item) => !item.paperId).map((item) => item.id);
  const createData = [];

  for (const [paperId, drafts] of draftsByPaper) {
    if (drafts.length !== 1) throw new Error(`Paper ${paperId} has ${drafts.length} open KeyInfo drafts; repair that lifecycle first`);
    const suggestions = suggestionsByPaper.get(paperId) ?? [];
    supersedeIds.push(...suggestions.slice(1).map((item) => item.id));
    if (!suggestions.length) {
      const draft = drafts[0];
      createData.push({
        userId: draft.userId,
        workspaceId: draft.workspaceId,
        paperId,
        type: "key_info_extraction",
        content: draft.resultJson,
        reason: "生命周期修复：为现有 KeyInfo 待审草稿补建一一对应的待审建议。",
        status: "pending",
      });
    }
  }

  for (const [paperId, suggestions] of suggestionsByPaper) {
    if (!draftsByPaper.has(paperId)) supersedeIds.push(...suggestions.map((item) => item.id));
  }

  const uniqueSupersedeIds = [...new Set(supersedeIds)];
  if (shouldFix && (uniqueSupersedeIds.length || createData.length)) {
    const operations = [];
    if (uniqueSupersedeIds.length) operations.push(prisma.aiSuggestion.updateMany({ where: { id: { in: uniqueSupersedeIds } }, data: { status: "superseded" } }));
    if (createData.length) operations.push(prisma.aiSuggestion.createMany({ data: createData }));
    await prisma.$transaction(operations);
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        openDrafts: openDrafts.length,
        pendingSuggestions: pendingSuggestions.length,
        suggestionsToSupersede: uniqueSupersedeIds.length,
        suggestionsToCreate: createData.length,
      },
      null,
      2,
    ),
  );
}

function groupByPaper(items) {
  const groups = new Map();
  for (const item of items) {
    const list = groups.get(item.paperId) ?? [];
    list.push(item);
    groups.set(item.paperId, list);
  }
  return groups;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
