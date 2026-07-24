import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { canonicalizeKnowledgeCandidate, isUsefulKnowledgeNodeTitle } from "@/lib/knowledge-extraction";
import { assessKnowledgeEvidenceLink, assessKnowledgePaperSupport } from "@/lib/knowledge-evidence-linking.mjs";
import { isGeneratedReviewEvidencePlaceholder, isReadableReviewEvidenceText } from "@/lib/review-quality.mjs";
import { serializePaper } from "@/lib/papers";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") || undefined;
  const status = searchParams.get("status") || undefined;
  const q = searchParams.get("q") || undefined;
  const nodes = await prisma.knowledgeNode.findMany({
    where: {
      userId,
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ title: { contains: q } }, { description: { contains: q } }, { userNote: { contains: q } }] } : {}),
    },
    include: {
      papers: {
        take: 100,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          relationType: true,
          note: true,
          createdAt: true,
          paper: {
            select: {
              id: true,
              title: true,
              journal: true,
              year: true,
              doi: true,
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
              authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
            },
          },
        },
      },
      excerpts: {
        take: 100,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          createdAt: true,
          excerpt: {
            select: {
              id: true,
              content: true,
              pageNumber: true,
              sourceSection: true,
              comment: true,
              tagText: true,
              isKeySentence: true,
              createdAt: true,
              paper: {
                select: {
                  id: true,
                  title: true,
                  journal: true,
                  year: true,
                  doi: true,
                  authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
                },
              },
            },
          },
        },
      },
      outgoingEdges: {
        take: 8,
        select: {
          id: true,
          relationType: true,
          description: true,
          targetNode: { select: { id: true, title: true, type: true, status: true, evidenceCount: true, paperCount: true } },
        },
      },
      incomingEdges: {
        take: 8,
        select: {
          id: true,
          relationType: true,
          description: true,
          sourceNode: { select: { id: true, title: true, type: true, status: true, evidenceCount: true, paperCount: true } },
        },
      },
      _count: { select: { papers: true, excerpts: true, outgoingEdges: true, incomingEdges: true } },
    },
    orderBy: [{ confirmedByUser: "asc" }, { updatedAt: "desc" }],
  });
  const nodeIds = nodes.map((node) => node.id);
  const paperLinks = nodes.flatMap((node) =>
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
      .map((link) => ({ nodeId: node.id, paperId: link.paper.id })),
  );
  const excerptLinks = nodes.flatMap((node) =>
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
      .map((link) => ({ nodeId: node.id, excerptId: link.excerpt.id })),
  );
  const supportByNode = buildSupportMap(nodeIds, paperLinks, excerptLinks);
  return NextResponse.json({ nodes: nodes.map((node) => serializeKnowledgeNode(node, supportByNode)) });
}

type NodeSupport = { paperIds: Set<string>; excerptIds: Set<string> };

function buildSupportMap(
  nodeIds: string[],
  paperLinks: Array<{ nodeId: string; paperId: string }>,
  excerptLinks: Array<{ nodeId: string; excerptId: string }>,
) {
  const support = new Map<string, NodeSupport>(nodeIds.map((nodeId) => [nodeId, { paperIds: new Set<string>(), excerptIds: new Set<string>() }]));
  for (const link of paperLinks) support.get(link.nodeId)?.paperIds.add(link.paperId);
  for (const link of excerptLinks) support.get(link.nodeId)?.excerptIds.add(link.excerptId);
  return support;
}

function serializeKnowledgeNode<
  T extends {
    id: string;
    papers?: { paper: Record<string, unknown> & { id: string } }[];
    excerpts?: { excerpt: Record<string, unknown> & { id: string; paper?: Record<string, unknown> | null } }[];
    outgoingEdges?: Array<{ targetNode: { id: string } }>;
    incomingEdges?: Array<{ sourceNode: { id: string } }>;
    _count?: { papers: number; excerpts: number; outgoingEdges: number; incomingEdges: number };
  },
>(node: T, supportByNode: Map<string, NodeSupport>) {
  const centerSupport = supportByNode.get(node.id);
  const papers = (node.papers ?? []).filter((item) => centerSupport?.paperIds.has(String(item.paper.id))).slice(0, 6);
  const excerpts = (node.excerpts ?? []).filter((item) => centerSupport?.excerptIds.has(String(item.excerpt.id))).slice(0, 4);
  return {
    ...node,
    paperCount: centerSupport?.paperIds.size ?? 0,
    evidenceCount: centerSupport?.excerptIds.size ?? 0,
    candidatePaperCount: node._count?.papers,
    candidateEvidenceCount: node._count?.excerpts,
    relationCount: node._count ? node._count.outgoingEdges + node._count.incomingEdges : undefined,
    papers: papers.map((item) => ({ ...item, paper: serializePaper(item.paper) })),
    excerpts:
      excerpts.map((item) => ({
        ...item,
        excerpt: {
          ...item.excerpt,
          paper: item.excerpt.paper ? serializePaper(item.excerpt.paper) : null,
        },
      })) ?? [],
    outgoingEdges:
      node.outgoingEdges?.map((edge) => ({
        ...edge,
        targetNode: {
          ...edge.targetNode,
          paperCount: supportByNode.get(edge.targetNode.id)?.paperIds.size ?? 0,
          evidenceCount: supportByNode.get(edge.targetNode.id)?.excerptIds.size ?? 0,
          ...sharedSupport(centerSupport, supportByNode.get(edge.targetNode.id)),
        },
      })) ?? [],
    incomingEdges:
      node.incomingEdges?.map((edge) => ({
        ...edge,
        sourceNode: {
          ...edge.sourceNode,
          paperCount: supportByNode.get(edge.sourceNode.id)?.paperIds.size ?? 0,
          evidenceCount: supportByNode.get(edge.sourceNode.id)?.excerptIds.size ?? 0,
          ...sharedSupport(centerSupport, supportByNode.get(edge.sourceNode.id)),
        },
      })) ?? [],
  };
}

function sharedSupport(left?: NodeSupport, right?: NodeSupport) {
  if (!left || !right) return { sharedPaperCount: 0, sharedExcerptCount: 0 };
  return {
    sharedPaperCount: intersectionSize(left.paperIds, right.paperIds),
    sharedExcerptCount: intersectionSize(left.excerptIds, right.excerptIds),
  };
}

function intersectionSize(left: Set<string>, right: Set<string>) {
  let count = 0;
  const [smaller, larger] = left.size <= right.size ? [left, right] : [right, left];
  for (const value of smaller) {
    if (larger.has(value)) count += 1;
  }
  return count;
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const requestedType = body.type || body.nodeType || "topic";
  const canonical = canonicalizeKnowledgeCandidate({ title: body.title || "", type: requestedType, reason: "", confidence: 1 });
  const title = canonical?.title || "";
  const type = canonical?.type || requestedType;

  if (!isUsefulKnowledgeNodeTitle(title, type)) {
    return NextResponse.json({ error: "节点标题不像稳定知识点，请改成简短的主题、理论、方法、数据来源或变量名称。" }, { status: 400 });
  }

  const confirmed = Boolean(body.confirmedByUser);
  const existing = await prisma.knowledgeNode.findFirst({ where: { userId, type, title } });
  if (existing) {
    const node = await prisma.knowledgeNode.update({
      where: { id: existing.id },
      data: {
        description: body.description || existing.description,
        userNote: body.userNote || existing.userNote,
        writingUse: body.writingUse || existing.writingUse,
        researchQuestion: body.researchQuestion || existing.researchQuestion,
        aiSuggested: existing.aiSuggested || Boolean(body.aiSuggested),
        confirmedByUser: existing.confirmedByUser || confirmed,
        status: confirmed ? existing.status === "frequent" ? "frequent" : "appeared" : existing.status,
      },
    });
    return NextResponse.json({ node, normalizedType: type !== requestedType ? type : undefined }, { status: 200 });
  }

  const node = await prisma.knowledgeNode.create({
    data: {
      userId,
      workspaceId,
      title,
      type,
      description: body.description || null,
      status: confirmed ? "appeared" : body.status || "draft",
      userNote: body.userNote || null,
      writingUse: body.writingUse || null,
      researchQuestion: body.researchQuestion || null,
      aiSuggested: Boolean(body.aiSuggested),
      confirmedByUser: confirmed,
    },
  });
  return NextResponse.json({ node, normalizedType: type !== requestedType ? type : undefined }, { status: 201 });
}

export async function PUT(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const suggestion = await aiService.suggestKnowledgeNodes({ text: body.text || "" });
  const created = await prisma.aiSuggestion.create({
    data: {
      userId,
      workspaceId,
      paperId: body.paperId || null,
      type: "suggest_knowledge_nodes",
      content: JSON.stringify(suggestion),
      reason: "根据文本建议知识网络节点，等待用户确认。",
      sourceText: body.text || "",
      status: "pending",
    },
  });
  return NextResponse.json({ suggestion: created, payload: suggestion });
}
