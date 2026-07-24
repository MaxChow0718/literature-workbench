import { PrismaClient } from "@prisma/client";
import {
  assessKnowledgeEvidenceLink,
  assessKnowledgePaperSupport,
} from "../src/lib/knowledge-evidence-linking.mjs";
import { assessKnowledgeNodeQuality } from "../src/lib/knowledge-node-quality.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const manualRelationPattern = /用户手动|手动关联|人工确认|用户确认/;
const systemNotePattern = /^(?:系统整理状态：|辅助人工审核：)/;
const preferredAliases = new Map([
  ["案例分析", "案例研究"],
  ["规范分析", "规范分析/政策分析"],
  ["问卷/调查研究", "问卷调查"],
  ["问卷调查分析", "问卷调查"],
]);

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function hasCustomUserContent(node) {
  return Boolean(
    (clean(node.userNote) && !systemNotePattern.test(clean(node.userNote))) ||
      clean(node.researchQuestion),
  );
}

function paperAssessment(node, link) {
  const latest = link.paper.keyInfoExtractions?.[0];
  return assessKnowledgePaperSupport({
    nodeTitle: node.title,
    nodeType: node.type,
    paper: {
      ...link.paper,
      keyInfoReviewStatus: latest?.status || "",
      hasKeyInfoHistory: Boolean(link.paper._count?.keyInfoExtractions),
    },
  });
}

function excerptAssessment(node, link) {
  return assessKnowledgeEvidenceLink({
    nodeTitle: node.title,
    nodeType: node.type,
    excerptText: link.excerpt.content,
    tagText: link.excerpt.tagText,
    comment: link.excerpt.comment,
  });
}

function statusFor(node, paperCount, evidenceCount, confirmed) {
  if (!confirmed) return "reviewed";
  if (paperCount > 0 && evidenceCount > 0 && node.writingUse) return "completed";
  if (paperCount >= 3) return "frequent";
  if (paperCount > 0 || evidenceCount > 0) return "appeared";
  return "draft";
}

function parseNodeId(content) {
  try {
    return String(JSON.parse(content || "{}").nodeId || "");
  } catch {
    return "";
  }
}

async function loadNodes() {
  return prisma.knowledgeNode.findMany({
    include: {
      papers: {
        include: {
          paper: {
            include: {
              keyInfoExtractions: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
              _count: { select: { keyInfoExtractions: true } },
            },
          },
        },
      },
      excerpts: { include: { excerpt: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

async function main() {
  const nodes = await loadNodes();
  const badPaperLinks = [];
  const badExcerptLinks = [];

  for (const node of nodes) {
    for (const link of node.papers) {
      const assessment = paperAssessment(node, link);
      if (!assessment.ok && !manualRelationPattern.test(link.note || "")) {
        badPaperLinks.push({ id: link.id, nodeId: node.id, nodeTitle: node.title, paperTitle: link.paper.title, reasons: assessment.reasons });
      }
    }
    for (const link of node.excerpts) {
      const assessment = excerptAssessment(node, link);
      if (!assessment.ok && !manualRelationPattern.test(link.note || "")) {
        badExcerptLinks.push({ id: link.id, nodeId: node.id, nodeTitle: node.title, reasons: assessment.reasons });
      }
    }
  }

  if (shouldFix) {
    await prisma.$transaction(async (tx) => {
      if (badPaperLinks.length) await tx.paperKnowledgeNode.deleteMany({ where: { id: { in: badPaperLinks.map((item) => item.id) } } });
      if (badExcerptLinks.length) await tx.excerptKnowledgeNode.deleteMany({ where: { id: { in: badExcerptLinks.map((item) => item.id) } } });
    });
  }

  const postNodes = shouldFix ? await loadNodes() : nodes.map((node) => ({
    ...node,
    papers: node.papers.filter((link) => !badPaperLinks.some((item) => item.id === link.id)),
    excerpts: node.excerpts.filter((link) => !badExcerptLinks.some((item) => item.id === link.id)),
  }));
  const preferredTitles = new Set(postNodes.map((node) => node.title));
  const confirm = [];
  const demote = [];
  const reviewed = [];
  const remove = [];

  for (const node of postNodes) {
    const paperCount = node.papers.length;
    const evidenceCount = node.excerpts.length;
    const quality = assessKnowledgeNodeQuality({ ...node, paperCount, evidenceCount });
    const aliasTarget = preferredAliases.get(node.title);
    const shadowedByPreferredAlias = aliasTarget && preferredTitles.has(aliasTarget);
    const canConfirm =
      !node.confirmedByUser &&
      !shadowedByPreferredAlias &&
      quality.coreReady &&
      (paperCount >= 2 || evidenceCount > 0);
    const shouldDemote = node.confirmedByUser && paperCount + evidenceCount === 0;
    const shouldRemove = !node.confirmedByUser && node.aiSuggested && paperCount + evidenceCount === 0 && !hasCustomUserContent(node);

    const item = { id: node.id, title: node.title, type: node.type, paperCount, evidenceCount, score: quality.score };
    if (canConfirm) confirm.push(item);
    else if (shouldDemote) demote.push(item);
    else if (shouldRemove) remove.push(item);
    else if (!node.confirmedByUser) reviewed.push({ ...item, reason: shadowedByPreferredAlias ? `与“${aliasTarget}”语义重复` : quality.reasons[0] || "支撑厚度尚不足以进入正式网络" });
  }

  if (shouldFix) {
    for (const item of confirm) {
      const node = postNodes.find((candidate) => candidate.id === item.id);
      await prisma.knowledgeNode.update({
        where: { id: item.id },
        data: {
          confirmedByUser: true,
          aiSuggested: true,
          paperCount: item.paperCount,
          evidenceCount: item.evidenceCount,
          status: statusFor(node, item.paperCount, item.evidenceCount, true),
          userNote: hasCustomUserContent(node)
            ? node.userNote
            : `辅助人工审核：节点题名和类型有效，已有 ${item.paperCount} 篇语义匹配文献、${item.evidenceCount} 条可定位摘录。正式写作前仍需核对代表性原文和反向证据。`,
          lastLitAt: new Date(),
        },
      });
    }
    for (const item of demote) {
      const node = postNodes.find((candidate) => candidate.id === item.id);
      await prisma.knowledgeNode.update({
        where: { id: item.id },
        data: {
          confirmedByUser: false,
          aiSuggested: false,
          paperCount: 0,
          evidenceCount: 0,
          status: "reviewed",
          userNote: hasCustomUserContent(node) ? node.userNote : "辅助人工审核：旧节点没有通过语义核验的文献或摘录支撑，已退出正式知识网络。",
        },
      });
    }
    for (const item of reviewed) {
      const node = postNodes.find((candidate) => candidate.id === item.id);
      await prisma.knowledgeNode.update({
        where: { id: item.id },
        data: {
          aiSuggested: false,
          paperCount: item.paperCount,
          evidenceCount: item.evidenceCount,
          status: "reviewed",
          userNote: hasCustomUserContent(node)
            ? node.userNote
            : `辅助人工审核：${item.reason}，当前不点亮；已保留 ${item.paperCount} 篇文献和 ${item.evidenceCount} 条摘录线索。`,
        },
      });
    }
    if (remove.length) await prisma.knowledgeNode.deleteMany({ where: { id: { in: remove.map((item) => item.id) }, confirmedByUser: false } });

    const remaining = await prisma.knowledgeNode.findMany({ include: { papers: { select: { paperId: true } }, excerpts: { select: { excerptId: true } } } });
    for (const node of remaining) {
      if (confirm.some((item) => item.id === node.id) || demote.some((item) => item.id === node.id) || reviewed.some((item) => item.id === node.id)) continue;
      const paperCount = node.papers.length;
      const evidenceCount = node.excerpts.length;
      await prisma.knowledgeNode.update({
        where: { id: node.id },
        data: {
          paperCount,
          evidenceCount,
          status: statusFor(node, paperCount, evidenceCount, node.confirmedByUser),
          lastLitAt: new Date(),
        },
      });
    }

    const refreshed = await prisma.knowledgeNode.findMany({
      select: {
        id: true,
        confirmedByUser: true,
        status: true,
        papers: { select: { paperId: true } },
        excerpts: { select: { excerptId: true } },
      },
    });
    const supportByNode = new Map(refreshed.map((node) => [node.id, { papers: new Set(node.papers.map((item) => item.paperId)), excerpts: new Set(node.excerpts.map((item) => item.excerptId)) }]));
    const edges = await prisma.knowledgeEdge.findMany();
    const unsupportedEdgeIds = edges.filter((edge) => {
      const source = supportByNode.get(edge.sourceNodeId);
      const target = supportByNode.get(edge.targetNodeId);
      if (!source || !target) return true;
      return !intersects(source.papers, target.papers) && !intersects(source.excerpts, target.excerpts);
    }).map((edge) => edge.id);
    if (unsupportedEdgeIds.length) await prisma.knowledgeEdge.deleteMany({ where: { id: { in: unsupportedEdgeIds } } });

    const suggestions = await prisma.aiSuggestion.findMany({ where: { type: "knowledge_node", status: "pending" }, select: { id: true, content: true } });
    const finalNodes = new Map((await prisma.knowledgeNode.findMany({ select: { id: true, confirmedByUser: true, status: true } })).map((node) => [node.id, node]));
    for (const suggestion of suggestions) {
      const node = finalNodes.get(parseNodeId(suggestion.content));
      const status = !node ? "dismissed" : node.confirmedByUser ? "accepted" : "reviewed";
      const reason = !node
        ? "辅助人工审核：对应节点无有效文献或摘录支撑，已清除。"
        : node.confirmedByUser
          ? "辅助人工审核通过：节点已由语义匹配文献或可定位摘录支撑，并进入正式知识网络。"
          : "辅助人工审核完成：当前支撑厚度不足或与正式节点重复，保留为非正式线索，不再要求用户确认。";
      await prisma.aiSuggestion.update({ where: { id: suggestion.id }, data: { status, reason } });
    }
  }

  console.log(JSON.stringify({
    mode: shouldFix ? "fixed" : "audit_only",
    nodeCount: nodes.length,
    removedPaperLinkCount: badPaperLinks.length,
    removedExcerptLinkCount: badExcerptLinks.length,
    confirmedNodeCount: confirm.length,
    demotedNodeCount: demote.length,
    reviewedNodeCount: reviewed.length,
    deletedNodeCount: remove.length,
    confirmedPreview: confirm.slice(0, 30),
    demotedPreview: demote.slice(0, 20),
    deletedPreview: remove.slice(0, 20),
    invalidPaperLinkPreview: badPaperLinks.slice(0, 16),
  }, null, 2));
}

function intersects(left, right) {
  for (const value of left) if (right.has(value)) return true;
  return false;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
