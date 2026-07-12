import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { aiService } from "@/lib/ai-service";
import { KeyInfoLifecycleConflict, rejectOpenKeyInfoSuggestion } from "@/lib/key-info-lifecycle.mjs";

export async function GET(request: Request) {
  const userId = await getDefaultUserId();
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") || undefined;
  const status = searchParams.get("status") || undefined;
  const paperId = searchParams.get("paperId") || undefined;
  const suggestions = await prisma.aiSuggestion.findMany({
    where: {
      userId,
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(paperId ? { paperId } : {}),
    },
    include: { paper: true },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  return NextResponse.json({ suggestions });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = await request.json();
  const text = String(body.text || "");
  const paperId = body.paperId || null;
  const [tags, folder, nodes, claims] = await Promise.all([
    aiService.suggestTags({ text }),
    aiService.suggestFolder({ text }),
    aiService.suggestKnowledgeNodes({ text }),
    aiService.suggestClaims({ text }),
  ]);

  const payloads = [
    { type: "suggest_tags", content: JSON.stringify(tags), reason: "根据文本建议标签。" },
    { type: "suggest_folder", content: JSON.stringify(folder), reason: "根据文本建议文件夹。" },
    { type: "suggest_knowledge_nodes", content: JSON.stringify(nodes), reason: "根据文本建议知识网络节点。" },
    { type: "suggest_claims", content: JSON.stringify(claims), reason: "根据文本建议观点证据。" },
  ];

  const created = await Promise.all(
    payloads.map((payload) =>
      prisma.aiSuggestion.create({
        data: {
          userId,
          workspaceId,
          paperId,
          type: payload.type,
          content: payload.content,
          reason: payload.reason,
          sourceText: text,
          status: "pending",
        },
      }),
    ),
  );

  return NextResponse.json({ suggestions: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const userId = await getDefaultUserId();
  const body = await request.json();
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "缺少建议 ID。" }, { status: 400 });

  const requestedStatus = typeof body.status === "string" ? body.status : "accepted";
  if (!new Set(["accepted", "rejected"]).has(requestedStatus)) {
    return NextResponse.json({ error: "建议状态只能是 accepted 或 rejected。" }, { status: 400 });
  }

  const suggestion = await prisma.aiSuggestion.findFirst({ where: { id, userId } });
  if (!suggestion) return NextResponse.json({ error: "建议不存在。" }, { status: 404 });

  if (suggestion.type === "key_info_extraction") {
    if (requestedStatus !== "rejected") {
      return NextResponse.json(
        { error: "KeyInfo 建议只能通过文献详情页的 KeyInfo 确认接口采用。" },
        { status: 409 },
      );
    }

    try {
      const rejected = await rejectOpenKeyInfoSuggestion(prisma, { suggestionId: suggestion.id, userId });
      return NextResponse.json({ suggestion: rejected.suggestion });
    } catch (error) {
      if (error instanceof KeyInfoLifecycleConflict) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      throw error;
    }
  }

  const updated = await prisma.aiSuggestion.update({
    where: { id },
    data: { status: requestedStatus },
  });
  return NextResponse.json({ suggestion: updated });
}
