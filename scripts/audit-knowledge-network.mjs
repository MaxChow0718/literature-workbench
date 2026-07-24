import { PrismaClient } from "@prisma/client";
import { assessKnowledgeEvidenceLink, assessKnowledgePaperSupport } from "../src/lib/knowledge-evidence-linking.mjs";
import { assessKnowledgeNodeQuality } from "../src/lib/knowledge-node-quality.mjs";

const prisma = new PrismaClient();

try {
  const nodes = await prisma.knowledgeNode.findMany({
    include: {
      papers: {
        include: {
          paper: {
            select: {
              id: true,
              title: true,
              researchTopic: true,
              researchMethod: true,
              dataSources: true,
              theoreticalBases: true,
              coreVariables: true,
              mainArguments: true,
              mainFindings: true,
              researchGaps: true,
              futureDirections: true,
              keyInfoExtractions: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
              _count: { select: { keyInfoExtractions: true } },
            },
          },
        },
      },
      excerpts: {
        include: { excerpt: { select: { content: true, tagText: true, comment: true } } },
      },
      outgoingEdges: { select: { id: true, targetNodeId: true, relationType: true } },
    },
  });

  const confirmed = nodes.filter((node) => node.confirmedByUser);
  const pending = nodes.filter((node) => !node.confirmedByUser && node.aiSuggested && !["reviewed", "dismissed"].includes(node.status));
  const reviewedUnconfirmed = nodes.filter((node) => !node.confirmedByUser && !pending.includes(node));
  const qualityAssessments = nodes.map((node) => ({ node, quality: assessKnowledgeNodeQuality(node) }));
  const invalidTitles = qualityAssessments.filter((item) => !item.quality.displayable);
  const typeMismatches = qualityAssessments.filter((item) => item.quality.displayable && !item.quality.typeMatched);
  const titleNormalizationMismatches = qualityAssessments.filter((item) => item.quality.displayable && !item.quality.titleNormalized);
  const coreConfirmed = qualityAssessments.filter((item) => item.node.confirmedByUser && item.quality.coreReady);
  const detailConfirmed = qualityAssessments.filter((item) => item.node.confirmedByUser && item.quality.displayable && !item.quality.coreReady);
  const duplicateNodeGroups = findDuplicateNodeGroups(nodes);
  const unsupportedConfirmed = confirmed.filter((node) => node.papers.length === 0 && node.excerpts.length === 0);
  const edges = nodes.flatMap((node) => node.outgoingEdges.map((edge) => ({ ...edge, sourceNodeId: node.id })));
  const duplicateEdgeCount = duplicateCount(edges.map((edge) => `${edge.sourceNodeId}:${edge.targetNodeId}:${edge.relationType || "related"}`));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const evidenceBackedEdges = edges.filter((edge) => {
    const source = nodeById.get(edge.sourceNodeId);
    const target = nodeById.get(edge.targetNodeId);
    if (!source || !target) return false;
    return intersects(source.papers.map((item) => item.paperId), target.papers.map((item) => item.paperId)) ||
      intersects(source.excerpts.map((item) => item.excerptId), target.excerpts.map((item) => item.excerptId));
  });

  const automaticExcerptLinks = nodes.flatMap((node) =>
    node.excerpts
      .filter((link) => /系统按节点题名与摘录语义|系统根据文献-节点关系/.test(String(link.note || "")))
      .map((link) => ({ node, link })),
  );
  const automaticLinkAssessments = automaticExcerptLinks.map(({ node, link }) => ({
    nodeId: node.id,
    nodeTitle: node.title,
    linkId: link.id,
    assessment: assessKnowledgeEvidenceLink({
      nodeTitle: node.title,
      nodeType: node.type,
      excerptText: link.excerpt.content,
      tagText: link.excerpt.tagText,
      comment: link.excerpt.comment,
    }),
  }));
  const semanticMismatches = automaticLinkAssessments.filter((item) => !item.assessment.ok);
  const paperLinkAssessments = nodes.flatMap((node) =>
    node.papers.map((link) => {
      const latest = link.paper.keyInfoExtractions[0];
      return {
        nodeId: node.id,
        nodeTitle: node.title,
        paperId: link.paperId,
        paperTitle: link.paper.title,
        assessment: assessKnowledgePaperSupport({
          nodeTitle: node.title,
          nodeType: node.type,
          paper: {
            ...link.paper,
            keyInfoReviewStatus: latest?.status || "",
            hasKeyInfoHistory: link.paper._count.keyInfoExtractions > 0,
          },
        }),
      };
    }),
  );
  const paperLinkMismatches = paperLinkAssessments.filter((item) => !item.assessment.ok);

  const evidenceCoverageScore = ratioScore(confirmed.length - unsupportedConfirmed.length, confirmed.length);
  const edgeEvidenceScore = ratioScore(evidenceBackedEdges.length, edges.length);
  const semanticLinkScore = ratioScore(automaticLinkAssessments.length - semanticMismatches.length, automaticLinkAssessments.length);
  const semanticPaperLinkScore = ratioScore(paperLinkAssessments.length - paperLinkMismatches.length, paperLinkAssessments.length);
  const titleQualityScore = ratioScore(nodes.length - invalidTitles.length, nodes.length);
  const semanticTypeScore = ratioScore(nodes.length - typeMismatches.length, nodes.length);
  const coreNetworkCoverageScore = Math.min(100, coreConfirmed.length * 10);
  const structuralIntegrityScore = Math.max(0, 100 - Math.min(40, duplicateEdgeCount * 5) - Math.min(30, duplicateNodeGroups.length * 5));
  const systemAuditScore = Math.round(
    evidenceCoverageScore * 0.18 +
      edgeEvidenceScore * 0.16 +
      semanticLinkScore * 0.12 +
      semanticPaperLinkScore * 0.12 +
      titleQualityScore * 0.11 +
      semanticTypeScore * 0.11 +
      coreNetworkCoverageScore * 0.1 +
      structuralIntegrityScore * 0.1,
  );

  const failures = [];
  if (!confirmed.length) failures.push("没有正式确认节点");
  if (invalidTitles.length) failures.push(`${invalidTitles.length} 个节点题名疑似乱码、正文碎片或泛化词`);
  if (typeMismatches.length) failures.push(`${typeMismatches.length} 个节点类型与题名语义不匹配`);
  if (titleNormalizationMismatches.length) failures.push(`${titleNormalizationMismatches.length} 个节点题名需要规范化`);
  if (unsupportedConfirmed.length) failures.push(`${unsupportedConfirmed.length} 个正式节点没有文献或摘录支撑`);
  if (duplicateNodeGroups.length) failures.push(`${duplicateNodeGroups.length} 组节点题名重复`);
  if (duplicateEdgeCount) failures.push(`${duplicateEdgeCount} 条重复关系边`);
  if (semanticMismatches.length) failures.push(`${semanticMismatches.length} 条自动摘录关联没有通过语义校验`);
  if (paperLinkMismatches.length) failures.push(`${paperLinkMismatches.length} 条文献—节点关联没有通过已确认字段语义校验`);
  if (edges.length && edgeEvidenceScore < 80) failures.push(`仅 ${edgeEvidenceScore}% 的关系边有共同文献或摘录来源`);

  console.log(
    JSON.stringify(
      {
        nodeCount: nodes.length,
        confirmedNodeCount: confirmed.length,
        pendingNodeCount: pending.length,
        reviewedUnconfirmedNodeCount: reviewedUnconfirmed.length,
        edgeCount: edges.length,
        evidenceBackedEdgeCount: evidenceBackedEdges.length,
        automaticExcerptLinkCount: automaticLinkAssessments.length,
        semanticMismatchCount: semanticMismatches.length,
        paperLinkCount: paperLinkAssessments.length,
        paperLinkMismatchCount: paperLinkMismatches.length,
        unsupportedConfirmedNodeCount: unsupportedConfirmed.length,
        invalidTitleCount: invalidTitles.length,
        semanticTypeMismatchCount: typeMismatches.length,
        titleNormalizationMismatchCount: titleNormalizationMismatches.length,
        coreReadyConfirmedNodeCount: coreConfirmed.length,
        detailConfirmedNodeCount: detailConfirmed.length,
        duplicateNodeGroupCount: duplicateNodeGroups.length,
        duplicateEdgeCount,
        evidenceCoverageScore,
        edgeEvidenceScore,
        semanticLinkScore,
        semanticPaperLinkScore,
        titleQualityScore,
        semanticTypeScore,
        coreNetworkCoverageScore,
        structuralIntegrityScore,
        systemAuditScore,
        status: failures.length ? "FAIL" : "PASS",
        failures,
        invalidTitlePreview: invalidTitles.slice(0, 12).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, reasons: quality.reasons })),
        typeMismatchPreview: typeMismatches.slice(0, 12).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, suggestedType: quality.suggestedType, reasons: quality.reasons })),
        titleNormalizationPreview: titleNormalizationMismatches.slice(0, 12).map(({ node, quality }) => ({ id: node.id, title: node.title, suggestedTitle: quality.suggestedTitle, reasons: quality.reasons })),
        detailConfirmedPreview: detailConfirmed.slice(0, 12).map(({ node, quality }) => ({ id: node.id, title: node.title, type: node.type, score: quality.score, papers: node.papers.length, excerpts: node.excerpts.length })),
        unsupportedConfirmedPreview: unsupportedConfirmed.slice(0, 12).map((node) => ({ id: node.id, title: node.title, type: node.type })),
        duplicateNodePreview: duplicateNodeGroups.slice(0, 8).map((ids) =>
          ids.map((id) => {
            const node = nodeById.get(id);
            return { id, title: node?.title, type: node?.type, confirmedByUser: node?.confirmedByUser };
          }),
        ),
        semanticMismatchPreview: semanticMismatches.slice(0, 8).map((item) => ({
          nodeTitle: item.nodeTitle,
          score: item.assessment.score,
          reasons: item.assessment.reasons,
        })),
        paperLinkMismatchPreview: paperLinkMismatches.slice(0, 12).map((item) => ({
          nodeTitle: item.nodeTitle,
          paperTitle: item.paperTitle,
          reasons: item.assessment.reasons,
        })),
      },
      null,
      2,
    ),
  );
  if (failures.length) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

function findDuplicateNodeGroups(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    const key = String(node.title || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), node.id]);
  }
  return Array.from(groups.values()).filter((ids) => ids.length > 1);
}

function duplicateCount(keys) {
  return keys.length - new Set(keys).size;
}

function intersects(left, right) {
  const set = new Set(left);
  return right.some((item) => set.has(item));
}

function ratioScore(value, total) {
  if (!total) return 100;
  return Math.round((value / total) * 100);
}
