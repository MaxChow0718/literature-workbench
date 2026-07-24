import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { paperListSelect } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { analyzeResearchWorkspace, type PaperLike } from "@/lib/research-intelligence";
import { assessKnowledgeEvidenceLink, assessKnowledgePaperSupport } from "@/lib/knowledge-evidence-linking.mjs";
import { isGeneratedReviewEvidencePlaceholder, isReadableReviewEvidenceText } from "@/lib/review-quality.mjs";

type IntelligencePaperShape = {
  id: string;
  title: string;
  fileName: string | null;
  abstract: string | null;
  journal: string | null;
  year: number | null;
  doi: string | null;
  keywords: string | null;
  status: string;
  readingStatus: string | null;
  ocrStatus: string | null;
  researchTopic: string | null;
  researchMethod: string | null;
  theoreticalBases: string | null;
  coreVariables: string | null;
  researchGaps: string | null;
  futureDirections: string | null;
  limitations: string | null;
  authors: Array<{ author: { name: string } }>;
  excerpts: unknown[];
  knowledgeNodes: unknown[];
  keyInfoExtractions: Array<{ status: string }>;
  _count: { pageTexts: number; excerpts: number; evidenceLinks: number; evidences: number; knowledgeNodes: number };
};

export async function GET() {
  const userId = await getDefaultUserId();
  const [papers, claims, nodes] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      select: paperListSelect,
      orderBy: [{ updatedAt: "desc" }],
      take: 200,
    }),
    prisma.claim.findMany({
      where: { userId },
      select: {
        title: true,
        topic: true,
        statement: true,
        applicableSection: true,
        evidenceLinks: {
          select: {
            originalText: true,
            chineseExplanation: true,
            paperPosition: true,
            paper: { select: { title: true, doi: true, researchMethod: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
    prisma.knowledgeNode.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        writingUse: true,
        confirmedByUser: true,
        outgoingEdges: { select: { id: true, targetNodeId: true } },
        incomingEdges: { select: { id: true, sourceNodeId: true } },
        papers: {
          select: {
            paper: {
              select: {
                id: true,
                title: true,
                researchTopic: true,
                researchMethod: true,
                theoreticalBases: true,
                coreVariables: true,
                dataSources: true,
                mainFindings: true,
                mainArguments: true,
                researchGaps: true,
                futureDirections: true,
                quotableStatements: true,
                keywords: true,
                keyInfoExtractions: {
                  where: { status: "confirmed" },
                  select: { id: true },
                  take: 1,
                },
                _count: { select: { keyInfoExtractions: true } },
              },
            },
          },
        },
        excerpts: { select: { excerpt: { select: { id: true, content: true, tagText: true, comment: true } } } },
      },
      orderBy: { updatedAt: "desc" },
      take: 260,
    }),
  ]);

  const supportByNode = new Map(
    nodes.map((node) => {
      const paperIds = new Set(
        node.papers
          .filter((link) =>
            assessKnowledgePaperSupport({
              nodeTitle: node.title,
              nodeType: node.type,
              paper: {
                ...link.paper,
                keyInfoReviewStatus: link.paper.keyInfoExtractions.length > 0 ? "confirmed" : "unconfirmed",
                hasKeyInfoHistory: link.paper._count.keyInfoExtractions > 0,
              },
            }).ok,
          )
          .map((link) => link.paper.id),
      );
      const excerptIds = new Set(
        node.excerpts
          .filter((link) => {
            const excerpt = link.excerpt;
            if (isGeneratedReviewEvidencePlaceholder(excerpt.content) || !isReadableReviewEvidenceText(excerpt.content)) return false;
            return assessKnowledgeEvidenceLink({
              nodeTitle: node.title,
              nodeType: node.type,
              excerptText: excerpt.content,
              tagText: excerpt.tagText,
              comment: excerpt.comment,
            }).ok;
          })
          .map((link) => link.excerpt.id),
      );
      return [node.id, { paperIds, excerptIds }] as const;
    }),
  );
  const qualifiedNodes = nodes.map((node) => {
    const support = supportByNode.get(node.id) ?? { paperIds: new Set<string>(), excerptIds: new Set<string>() };
    return {
      id: node.id,
      title: node.title,
      type: node.type,
      status: node.status,
      writingUse: node.writingUse,
      evidenceCount: support.excerptIds.size,
      paperCount: support.paperIds.size,
      confirmedByUser: node.confirmedByUser,
      outgoingEdges: node.outgoingEdges
        .filter((edge) => hasSharedKnowledgeSupport(support, supportByNode.get(edge.targetNodeId)))
        .map((edge) => ({ id: edge.id })),
      incomingEdges: node.incomingEdges
        .filter((edge) => hasSharedKnowledgeSupport(support, supportByNode.get(edge.sourceNodeId)))
        .map((edge) => ({ id: edge.id })),
    };
  });

  const report = analyzeResearchWorkspace({
    papers: papers.map(toIntelligencePaperAnalysis),
    claims,
    nodes: qualifiedNodes,
  });

  return NextResponse.json({ report });
}

function hasSharedKnowledgeSupport(
  left: { paperIds: Set<string>; excerptIds: Set<string> },
  right?: { paperIds: Set<string>; excerptIds: Set<string> },
) {
  if (!right) return false;
  return hasSetIntersection(left.paperIds, right.paperIds) || hasSetIntersection(left.excerptIds, right.excerptIds);
}

function hasSetIntersection(left: Set<string>, right: Set<string>) {
  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
  for (const value of smaller) {
    if (larger.has(value)) return true;
  }
  return false;
}

function toIntelligencePaperAnalysis(paper: IntelligencePaperShape): PaperLike {
  const counts = paper._count;
  return {
    ...paper,
    extractedText: counts.pageTexts > 0 || paper.ocrStatus !== "needs_ocr" ? "可读文本".repeat(200) : "",
    pdfText: null,
    authorNames: paper.authors.map((item) => item.author.name),
    evidenceLinks: countArray(counts.evidenceLinks),
    evidences: countArray(counts.evidences),
    excerpts: countArray(Math.max(counts.excerpts, paper.excerpts.length)),
    knowledgeNodes: countArray(Math.max(counts.knowledgeNodes, paper.knowledgeNodes.length)),
    keyInfoReviewStatus: paper.keyInfoExtractions[0]?.status ?? null,
  };
}

function countArray(count: number) {
  return Array.from({ length: Math.min(count, 30) });
}
