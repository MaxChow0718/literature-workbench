import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDefaultUserId } from "@/lib/bootstrap";
import { paperDetailInclude, parseTags, serializePaper, syncPaperAuthors, syncPaperTags } from "@/lib/papers";
import { removeStoredPdf } from "@/lib/storage";
import { isLikelyMojibake } from "@/lib/text-quality";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    include: paperDetailInclude,
  });

  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });
  return NextResponse.json({ paper: serializePaper(paper) });
}

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const body = await request.json();

  const corruptedFields = editableTextFields.filter((field) => typeof body[field] === "string" && isLikelyMojibake(body[field]));
  if (corruptedFields.length) {
    return NextResponse.json(
      {
        error: `检测到疑似乱码或问号串，已拒绝写入：${corruptedFields.join("、")}。请重新粘贴或从页面内编辑。`,
        corruptedFields,
      },
      { status: 400 },
    );
  }

  const existing = await prisma.paper.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  await prisma.paper.update({
    where: { id },
    data: {
      title: body.title ?? undefined,
      abstract: body.abstract ?? undefined,
      journal: body.journal ?? undefined,
      year: body.year === "" || body.year === null ? null : body.year ? Number(body.year) : undefined,
      doi: body.doi === "" || body.doi === null ? null : body.doi ?? undefined,
      volume: body.volume === "" || body.volume === null ? null : body.volume ?? undefined,
      issue: body.issue === "" || body.issue === null ? null : body.issue ?? undefined,
      pages: body.pages === "" || body.pages === null ? null : body.pages ?? undefined,
      publisher: body.publisher ?? undefined,
      url: body.url ?? undefined,
      keywords: body.keywords ?? undefined,
      sourceType: body.sourceType ?? undefined,
      sourceUrl: body.sourceUrl ?? undefined,
      openAccessUrl: body.openAccessUrl ?? undefined,
      externalDatabaseUrl: body.externalDatabaseUrl ?? undefined,
      databaseUrl: body.databaseUrl ?? undefined,
      language: body.language ?? undefined,
      status: body.status ?? undefined,
      readingStatus: body.readingStatus ?? body.status ?? undefined,
      isFavorite: body.isFavorite ?? undefined,
      isCore: body.isCore ?? undefined,
      folderId: body.folderId === "" ? null : body.folderId ?? undefined,
      researchArea: body.researchArea ?? undefined,
      researchMethod: body.researchMethod ?? undefined,
      researchRegion: body.researchRegion ?? undefined,
      researchTopic: body.researchTopic ?? undefined,
      researchObject: body.researchObject ?? undefined,
      dataSources: body.dataSources ?? undefined,
      theoreticalBases: body.theoreticalBases ?? undefined,
      coreVariables: body.coreVariables ?? undefined,
      researchHypotheses: body.researchHypotheses ?? undefined,
      mainArguments: body.mainArguments ?? undefined,
      secondaryArguments: body.secondaryArguments ?? undefined,
      mainFindings: body.mainFindings ?? undefined,
      academicContribution: body.academicContribution ?? undefined,
      researchGaps: body.researchGaps ?? undefined,
      futureDirections: body.futureDirections ?? undefined,
      innovations: body.innovations ?? undefined,
      limitations: body.limitations ?? undefined,
      quotableStatements: body.quotableStatements ?? undefined,
      relevanceToUser: body.relevanceToUser ?? undefined,
    },
  });

  if ("authors" in body) await syncPaperAuthors(id, Array.isArray(body.authors) ? body.authors : String(body.authors ?? "").split(/[;\n]+/));
  if ("tags" in body) await syncPaperTags(id, parseTags(body.tags));

  const paper = await prisma.paper.findUniqueOrThrow({ where: { id }, include: paperDetailInclude });
  return NextResponse.json({ paper: serializePaper(paper) });
}

const editableTextFields = [
  "title",
  "abstract",
  "journal",
  "doi",
  "volume",
  "issue",
  "pages",
  "publisher",
  "url",
  "keywords",
  "sourceUrl",
  "openAccessUrl",
  "externalDatabaseUrl",
  "databaseUrl",
  "researchArea",
  "researchMethod",
  "researchRegion",
  "researchTopic",
  "researchObject",
  "dataSources",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
] as const;

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  const userId = await getDefaultUserId();
  const paper = await prisma.paper.findFirst({ where: { id, userId } });
  if (!paper) return NextResponse.json({ error: "文献不存在。" }, { status: 404 });

  await prisma.paper.delete({ where: { id } });
  await removeStoredPdf(paper.storageKey);
  return NextResponse.json({ ok: true });
}
