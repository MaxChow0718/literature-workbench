import { NextResponse } from "next/server";
import { getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { buildZoteroItem, getZoteroStatus, pushZoteroItem } from "@/lib/zotero-service";

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const body = (await request.json().catch(() => ({}))) as { paperId?: string; write?: boolean };
  const paperId = typeof body.paperId === "string" ? body.paperId : "";
  if (!paperId) return NextResponse.json({ error: "缺少 paperId。" }, { status: 400 });

  const paper = await prisma.paper.findFirst({
    where: { id: paperId, userId },
    include: { authors: { include: { author: true }, orderBy: { order: "asc" } } },
  });

  if (!paper) return NextResponse.json({ error: "文献不存在或无权访问。" }, { status: 404 });

  const item = buildZoteroItem(paper);
  const status = await getZoteroStatus();
  if (!body.write) {
    return NextResponse.json({
      mode: "preview",
      item,
      status,
      message: "已生成 Zotero 题录预览。确认题名、作者、年份、期刊和 DOI 后，可再执行写入。",
    });
  }

  const result = await pushZoteroItem(item);
  return NextResponse.json({
    mode: "write",
    item,
    status,
    result,
    message: result.message,
  });
}
