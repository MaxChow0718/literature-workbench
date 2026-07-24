import { PrismaClient } from "@prisma/client";
import { assessKnowledgeNodeQuality } from "../src/lib/knowledge-node-quality.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const nodes = await prisma.knowledgeNode.findMany({
    include: { papers: true, excerpts: true },
    orderBy: { updatedAt: "desc" },
  });
  const assessed = nodes.map((node) => ({ node, quality: assessKnowledgeNodeQuality(node) }));
  const invalidSuggestions = assessed.filter(({ node, quality }) => !node.confirmedByUser && node.aiSuggested && !quality.displayable);
  const invalidConfirmed = assessed.filter(({ node, quality }) => node.confirmedByUser && !quality.displayable);
  const semanticChanges = assessed.filter(({ quality }) => quality.displayable && (quality.suggestedType !== quality.type || quality.suggestedTitle !== quality.title));
  const detailConfirmed = assessed.filter(({ node, quality }) => node.confirmedByUser && quality.displayable && !quality.coreReady);
  const changed = [];
  const skipped = [];

  if (shouldFix) {
    if (invalidSuggestions.length) {
      await prisma.knowledgeNode.deleteMany({ where: { id: { in: invalidSuggestions.map(({ node }) => node.id) }, confirmedByUser: false } });
    }
    for (const { node, quality } of semanticChanges) {
      const conflict = await prisma.knowledgeNode.findFirst({
        where: { id: { not: node.id }, userId: node.userId, workspaceId: node.workspaceId, title: quality.suggestedTitle, type: quality.suggestedType },
        select: { id: true },
      });
      if (conflict) {
        skipped.push({ id: node.id, title: node.title, from: node.type, to: quality.suggestedType, suggestedTitle: quality.suggestedTitle, reason: "已有同名目标类型节点，留待合并" });
        continue;
      }
      await prisma.$transaction([
        prisma.knowledgeNode.update({ where: { id: node.id }, data: { title: quality.suggestedTitle, type: quality.suggestedType } }),
        prisma.knowledgeEdge.updateMany({
          where: { targetNodeId: node.id },
          data: { relationType: relationTypeForTarget(quality.suggestedType) },
        }),
      ]);
      changed.push({ id: node.id, title: node.title, suggestedTitle: quality.suggestedTitle, from: node.type, to: quality.suggestedType });
    }
  }

  console.log(JSON.stringify({
    mode: shouldFix ? "fix" : "dry-run",
    nodeCount: nodes.length,
    invalidSuggestionCount: invalidSuggestions.length,
    invalidConfirmedCount: invalidConfirmed.length,
    semanticChangeCount: semanticChanges.length,
    detailConfirmedCount: detailConfirmed.length,
    deletedSuggestionPreview: invalidSuggestions.slice(0, 15).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, reasons: quality.reasons })),
    invalidConfirmedPreview: invalidConfirmed.slice(0, 15).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, reasons: quality.reasons })),
    semanticChangePreview: semanticChanges.slice(0, 15).map(({ node, quality }) => ({ id: node.id, title: node.title, suggestedTitle: quality.suggestedTitle, from: node.type, to: quality.suggestedType })),
    changed,
    skipped,
    detailConfirmedPreview: detailConfirmed.slice(0, 15).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, score: quality.score, papers: node.papers.length, excerpts: node.excerpts.length })),
  }, null, 2));
} finally {
  await prisma.$disconnect();
}

function relationTypeForTarget(type) {
  if (type === "theory") return "uses_theory";
  if (type === "method") return "uses_method";
  if (type === "variable") return "has_variable";
  if (type === "data") return "uses_data";
  if (type === "finding") return "supports_finding";
  if (type === "gap") return "reveals_gap";
  return "relates_to";
}
