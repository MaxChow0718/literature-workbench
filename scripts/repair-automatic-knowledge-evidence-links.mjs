import { PrismaClient } from "@prisma/client";
import { assessKnowledgeEvidenceLink } from "../src/lib/knowledge-evidence-linking.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const links = await prisma.excerptKnowledgeNode.findMany({
    where: { note: { contains: "系统根据文献-节点关系" } },
    include: {
      node: { select: { id: true, title: true, type: true, confirmedByUser: true, writingUse: true } },
      excerpt: { select: { id: true, content: true, tagText: true, comment: true, paper: { select: { title: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });

  const kept = [];
  const removed = [];
  const touchedNodeIds = new Set();

  for (const link of links) {
    const assessment = assessKnowledgeEvidenceLink({
      nodeTitle: link.node.title,
      nodeType: link.node.type,
      excerptText: link.excerpt.content,
      tagText: link.excerpt.tagText,
      comment: link.excerpt.comment,
    });
    touchedNodeIds.add(link.nodeId);
    if (assessment.ok) {
      kept.push({
        id: link.id,
        nodeTitle: link.node.title,
        paperTitle: link.excerpt.paper.title,
        score: assessment.score,
        matchedTerms: assessment.matchedTerms,
      });
    } else {
      removed.push({
        id: link.id,
        nodeTitle: link.node.title,
        paperTitle: link.excerpt.paper.title,
        reasons: assessment.reasons,
      });
    }
  }

  if (shouldFix) {
    await prisma.$transaction([
      ...removed.map((item) => prisma.excerptKnowledgeNode.delete({ where: { id: item.id } })),
      ...kept.map((item) =>
        prisma.excerptKnowledgeNode.update({
          where: { id: item.id },
          data: { note: `系统按节点题名与摘录语义建立的候选关联（匹配分 ${item.score}；命中 ${item.matchedTerms.join("、")}），需人工复核。` },
        }),
      ),
    ]);
    for (const nodeId of touchedNodeIds) await refreshNode(nodeId);
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        legacyAutomaticLinkCount: links.length,
        keptCount: kept.length,
        removedCount: removed.length,
        keptPreview: kept.slice(0, 8),
        removedPreview: removed.slice(0, 12),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}

async function refreshNode(nodeId) {
  const [paperCount, evidenceCount, node] = await Promise.all([
    prisma.paperKnowledgeNode.count({ where: { nodeId } }),
    prisma.excerptKnowledgeNode.count({ where: { nodeId } }),
    prisma.knowledgeNode.findUnique({ where: { id: nodeId }, select: { confirmedByUser: true, writingUse: true } }),
  ]);
  if (!node) return;
  const status = node.confirmedByUser
    ? evidenceCount > 0 && paperCount > 0 && node.writingUse
      ? "completed"
      : paperCount >= 3
        ? "frequent"
        : paperCount > 0
          ? "appeared"
          : "draft"
    : "suggested";
  await prisma.knowledgeNode.update({ where: { id: nodeId }, data: { paperCount, evidenceCount, status, lastLitAt: new Date() } });
}
