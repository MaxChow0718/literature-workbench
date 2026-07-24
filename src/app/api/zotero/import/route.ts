import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { normalizeTitle } from "@/lib/citation-discovery";
import { createPaper, serializePaper, syncPaperAuthors } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import {
  getZoteroItemByKey,
  listZoteroItems,
  mapZoteroItemToPaper,
  normalizeZoteroDoi,
} from "@/lib/zotero-service";

export async function GET() {
  const userId = await getDefaultUserId();
  const result = await listZoteroItems(12);
  const localPapers = await prisma.paper.findMany({
    where: { userId },
    select: { id: true, title: true, doi: true },
  });
  const localByDoi = new Map(
    localPapers
      .map((paper) => [normalizeZoteroDoi(paper.doi).toLowerCase(), paper.id] as const)
      .filter(([doi]) => Boolean(doi)),
  );
  const localByTitle = new Map(localPapers.map((paper) => [normalizeTitle(paper.title), paper.id] as const));

  return NextResponse.json({
    ...result,
    items: result.items.map((item) => {
      const metadata = mapZoteroItemToPaper(item);
      return {
        key: item.key,
        version: item.version,
        ...metadata,
        localPaperId:
          (metadata.doi ? localByDoi.get(metadata.doi.toLowerCase()) : undefined) ||
          localByTitle.get(normalizeTitle(metadata.title)) ||
          null,
      };
    }),
  });
}

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const body = (await request.json().catch(() => ({}))) as { key?: string; mode?: "import" | "update" };
  const item = body.key ? await getZoteroItemByKey(body.key) : null;
  if (!item) return NextResponse.json({ error: "没有找到这条 Zotero 题录，请刷新预览后重试。" }, { status: 404 });

  const metadata = mapZoteroItemToPaper(item);
  if (!metadata.title) return NextResponse.json({ error: "该 Zotero 条目缺少题名，暂时不能导入。" }, { status: 400 });
  const localPapers = await prisma.paper.findMany({
    where: { userId },
    select: { id: true, title: true, doi: true },
  });
  const existing = localPapers.find((paper) => {
    const doiMatches = metadata.doi && normalizeZoteroDoi(paper.doi).toLowerCase() === metadata.doi.toLowerCase();
    return doiMatches || normalizeTitle(paper.title) === normalizeTitle(metadata.title);
  });

  if (existing && body.mode !== "update") {
    return NextResponse.json({
      status: "exists",
      paperId: existing.id,
      message: "本地文献库已有同一 DOI 或题名，没有重复导入。需要时可选择“用 Zotero 更新”。",
    });
  }

  if (existing) {
    const updated = await prisma.paper.update({
      where: { id: existing.id },
      data: {
        title: metadata.title || undefined,
        abstract: metadata.abstract || undefined,
        journal: metadata.journal || undefined,
        year: metadata.year || undefined,
        doi: metadata.doi || undefined,
        volume: metadata.volume || undefined,
        issue: metadata.issue || undefined,
        pages: metadata.pages || undefined,
        publisher: metadata.publisher || undefined,
        url: metadata.url || undefined,
        keywords: metadata.keywords || undefined,
      },
    });
    if (metadata.authors.length) await syncPaperAuthors(existing.id, metadata.authors);
    await prisma.importRecord.create({
      data: {
        userId,
        workspaceId,
        paperId: existing.id,
        sourceType: "zotero_update",
        fileName: item.key,
        recordCount: 1,
        status: "success",
        message: "按 DOI 或题名匹配后，用 Zotero 非空题录字段更新本地文献。",
      },
    });
    return NextResponse.json({
      status: "updated",
      paperId: existing.id,
      paper: updated,
      message: "已用 Zotero 的非空题录字段更新本地文献；本地 PDF、摘录、证据和知识节点未被改动。",
    });
  }

  const paper = await createPaper({
    title: metadata.title,
    authors: metadata.authors,
    abstract: metadata.abstract || null,
    journal: metadata.journal || null,
    year: metadata.year || null,
    doi: metadata.doi || null,
    volume: metadata.volume || null,
    issue: metadata.issue || null,
    pages: metadata.pages || null,
    publisher: metadata.publisher || null,
    url: metadata.url || null,
    keywords: metadata.keywords || null,
    sourceType: "zotero_import",
    sourceUrl: metadata.url || null,
    status: "to_read",
  });
  await prisma.importRecord.create({
    data: {
      userId,
      workspaceId,
      paperId: paper.id,
      sourceType: "zotero_import",
      fileName: item.key,
      recordCount: 1,
      status: "success",
      message: "用户确认后从 Zotero 导入题录；未导入附件全文。",
    },
  });

  return NextResponse.json({
    status: "imported",
    paperId: paper.id,
    paper: serializePaper(paper),
    message: "题录已加入本地文献库。Zotero 附件不会自动上传，请在合法访问前提下另行添加 PDF。",
  });
}
