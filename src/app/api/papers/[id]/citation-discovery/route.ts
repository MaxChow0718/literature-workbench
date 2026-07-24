import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import {
  discoverCitationNetwork,
  normalizeDoi,
  normalizeTitle,
  type CitationDiscoveryCandidate,
} from "@/lib/citation-discovery";
import { createPaper, serializePaper } from "@/lib/papers";
import { prisma } from "@/lib/prisma";
import { safeCleanValue } from "@/lib/text-quality";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const userId = await getDefaultUserId();
  const { id } = await context.params;
  const paper = await prisma.paper.findFirst({
    where: { id, userId },
    select: { id: true, title: true, doi: true },
  });
  if (!paper) return NextResponse.json({ error: "文献不存在或无权访问。" }, { status: 404 });

  const result = await discoverCitationNetwork({ title: paper.title, doi: paper.doi, limit: 8 });
  const localPapers = await prisma.paper.findMany({
    where: { userId },
    select: { id: true, title: true, doi: true },
  });
  const localByDoi = new Map(
    localPapers
      .map((item) => [normalizeDoi(item.doi).toLowerCase(), item.id] as const)
      .filter(([doi]) => Boolean(doi)),
  );
  const localByTitle = new Map(
    localPapers
      .map((item) => [normalizeTitle(item.title), item.id] as const)
      .filter(([title]) => Boolean(title)),
  );

  const annotate = (candidate: CitationDiscoveryCandidate) => ({
    ...candidate,
    localPaperId:
      (candidate.doi ? localByDoi.get(normalizeDoi(candidate.doi).toLowerCase()) : undefined) ||
      localByTitle.get(normalizeTitle(candidate.title)) ||
      null,
  });

  return NextResponse.json({
    ...result,
    references: result.references.map(annotate),
    citations: result.citations.map(annotate),
  });
}

export async function POST(request: Request, context: RouteContext) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const { id } = await context.params;
  const origin = await prisma.paper.findFirst({
    where: { id, userId },
    select: { id: true, title: true },
  });
  if (!origin) return NextResponse.json({ error: "文献不存在或无权访问。" }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as { candidate?: CitationDiscoveryCandidate };
  const candidate = sanitizeCandidate(body.candidate);
  if (!candidate) {
    return NextResponse.json({ error: "候选文献数据不完整，无法确认导入。" }, { status: 400 });
  }

  const localPapers = await prisma.paper.findMany({
    where: { userId },
    select: { id: true, title: true, doi: true },
  });
  const duplicate = localPapers.find((paper) => {
    const doiMatches = candidate.doi && normalizeDoi(paper.doi).toLowerCase() === candidate.doi.toLowerCase();
    return doiMatches || normalizeTitle(paper.title) === normalizeTitle(candidate.title);
  });
  if (duplicate) {
    return NextResponse.json({
      status: "exists",
      paperId: duplicate.id,
      message: "这篇文献已经在本地文献库中，没有重复导入。",
    });
  }

  const paper = await createPaper({
    title: candidate.title,
    authors: candidate.authors,
    abstract: candidate.abstract || null,
    journal: candidate.venue || null,
    year: candidate.year || null,
    doi: candidate.doi || null,
    sourceType: "citation_discovery",
    sourceUrl: candidate.url || candidate.openAccessUrl || null,
    openAccessUrl: candidate.openAccessUrl || null,
    externalDatabaseUrl: candidate.url || null,
    status: "to_read",
  });

  await prisma.$transaction([
    prisma.importRecord.create({
      data: {
        userId,
        workspaceId,
        paperId: paper.id,
        sourceType: "citation_discovery",
        recordCount: 1,
        status: "success",
        message: `由“${origin.title}”的${candidate.relation === "reference" ? "参考文献" : "后续引用"}确认导入。`,
      },
    }),
    prisma.aiSuggestion.create({
      data: {
        userId,
        workspaceId,
        paperId: origin.id,
        type: "citation_relation",
        status: "accepted",
        content: JSON.stringify({
          sourcePaperId: origin.id,
          targetPaperId: paper.id,
          relation: candidate.relation,
          provider: candidate.provider,
          externalPaperId: candidate.externalPaperId,
        }),
        reason: candidate.reason,
        sourceText: candidate.title,
      },
    }),
  ]);

  return NextResponse.json({
    status: "imported",
    paperId: paper.id,
    paper: serializePaper(paper),
    message: "已加入本地文献库。它仍是外部题录候选，上传合法 PDF 后才能进入精读、证据链和正式知识网络。",
  });
}

function sanitizeCandidate(value?: CitationDiscoveryCandidate | null): CitationDiscoveryCandidate | null {
  const title = safeCleanValue(value?.title, "", 400);
  const externalPaperId = safeCleanValue(value?.externalPaperId, "", 120);
  const relation = value?.relation === "citation" ? "citation" : value?.relation === "reference" ? "reference" : null;
  if (title.length < 5 || !externalPaperId || !relation) return null;
  return {
    externalPaperId,
    relation,
    title,
    authors: Array.isArray(value?.authors)
      ? value.authors.map((name) => safeCleanValue(name, "", 160)).filter(Boolean).slice(0, 12)
      : [],
    year: Number.isFinite(value?.year) ? Number(value?.year) : undefined,
    venue: safeCleanValue(value?.venue, "", 240) || undefined,
    doi: normalizeDoi(value?.doi) || undefined,
    abstract: safeCleanValue(value?.abstract, "", 3000) || undefined,
    url: safeExternalUrl(value?.url),
    openAccessUrl: safeExternalUrl(value?.openAccessUrl),
    citationCount: Math.max(0, Number(value?.citationCount || 0)),
    confidence: Math.max(0.5, Math.min(0.99, Number(value?.confidence || 0.7))),
    provider: "Semantic Scholar",
    reason:
      relation === "reference"
        ? "本文将它列为参考来源，适合追溯理论、方法或事实依据。"
        : "这篇研究引用了当前文献，适合跟踪后续检验、扩展和争议。",
  };
}

function safeExternalUrl(value?: string | null) {
  const url = safeCleanValue(value, "", 600);
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}
