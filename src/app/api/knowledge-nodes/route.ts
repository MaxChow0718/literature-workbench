import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { isUsefulKnowledgeNodeTitle, normalizeKnowledgeTitle } from "@/lib/knowledge-extraction";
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
        take: 6,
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
              authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" } },
            },
          },
        },
      },
      excerpts: {
        take: 4,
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
    },
    orderBy: [{ confirmedByUser: "asc" }, { updatedAt: "desc" }],
  });
  return NextResponse.json({ nodes: nodes.map(serializeKnowledgeNode) });
}

function serializeKnowledgeNode<T extends { papers?: { paper: Record<string, unknown> }[]; excerpts?: { excerpt: { paper?: Record<string, unknown> | null } }[] }>(node: T) {
  return {
    ...node,
    papers: node.papers?.map((item) => ({ ...item, paper: serializePaper(item.paper) })) ?? [],
    excerpts:
      node.excerpts?.map((item) => ({
        ...item,
        excerpt: {
          ...item.excerpt,
          paper: item.excerpt.paper ? serializePaper(item.excerpt.paper) : null,
        },
      })) ?? [],
  };
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const title = normalizeKnowledgeTitle(body.title || "");
  const type = body.type || body.nodeType || "topic";

  if (!isUsefulKnowledgeNodeTitle(title, type)) {
    return NextResponse.json({ error: "节点标题不像稳定知识点，请改成主题、理论、方法或变量名称。" }, { status: 400 });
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
    return NextResponse.json({ node }, { status: 200 });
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
  return NextResponse.json({ node }, { status: 201 });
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
