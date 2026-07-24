import { prisma } from "@/lib/prisma";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { inferAcademicLanguage } from "@/lib/text-quality";

export const paperDetailInclude = {
  folder: true,
  authors: { include: { author: true }, orderBy: { order: "asc" as const } },
  tags: { include: { tag: true } },
  notes: { orderBy: { createdAt: "desc" as const } },
  excerpts: { orderBy: { createdAt: "desc" as const } },
  translations: { orderBy: { createdAt: "desc" as const } },
  rewrites: { orderBy: { createdAt: "desc" as const } },
  theories: { include: { theory: true } },
  evidenceLinks: { include: { claim: true } },
  evidences: { include: { claim: true }, orderBy: { createdAt: "desc" as const } },
  knowledgeNodes: { include: { node: true } },
  pageTexts: { orderBy: { pageNumber: "asc" as const } },
  keyInfoExtractions: { orderBy: { createdAt: "desc" as const }, take: 5 },
};

export const paperListSelect = {
  id: true,
  title: true,
  abstract: true,
  journal: true,
  year: true,
  doi: true,
  volume: true,
  issue: true,
  pages: true,
  publisher: true,
  url: true,
  keywords: true,
  sourceType: true,
  sourceUrl: true,
  openAccessUrl: true,
  externalDatabaseUrl: true,
  databaseUrl: true,
  language: true,
  status: true,
  readingStatus: true,
  isFavorite: true,
  isCore: true,
  researchArea: true,
  researchMethod: true,
  researchRegion: true,
  fileName: true,
  storageKey: true,
  mimeType: true,
  fileSize: true,
  ocrStatus: true,
  researchTopic: true,
  researchObject: true,
  dataSources: true,
  theoreticalBases: true,
  coreVariables: true,
  researchHypotheses: true,
  mainArguments: true,
  secondaryArguments: true,
  mainFindings: true,
  academicContribution: true,
  researchGaps: true,
  futureDirections: true,
  innovations: true,
  limitations: true,
  quotableStatements: true,
  relevanceToUser: true,
  createdAt: true,
  updatedAt: true,
  folder: { select: { id: true, name: true } },
  authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" as const } },
  tags: { select: { tag: { select: { name: true, color: true } } } },
  excerpts: {
    select: {
      id: true,
      content: true,
      pageNumber: true,
      sourceSection: true,
      comment: true,
      tagText: true,
      isKeySentence: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" as const },
    take: 3,
  },
  keyInfoExtractions: {
    select: {
      id: true,
      resultJson: true,
      status: true,
      aiGenerated: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
  knowledgeNodes: {
    select: {
      node: {
        select: {
          id: true,
          title: true,
          type: true,
          status: true,
          evidenceCount: true,
          paperCount: true,
          aiSuggested: true,
          confirmedByUser: true,
        },
      },
    },
  },
  _count: {
    select: {
      pageTexts: true,
      excerpts: true,
      evidenceLinks: true,
      evidences: true,
      knowledgeNodes: true,
    },
  },
} as const;

export const paperExportSelect = {
  id: true,
  title: true,
  abstract: true,
  journal: true,
  year: true,
  doi: true,
  volume: true,
  issue: true,
  pages: true,
  publisher: true,
  url: true,
  keywords: true,
  status: true,
  ocrStatus: true,
  researchTopic: true,
  researchObject: true,
  researchMethod: true,
  researchRegion: true,
  dataSources: true,
  coreVariables: true,
  researchHypotheses: true,
  mainArguments: true,
  secondaryArguments: true,
  mainFindings: true,
  academicContribution: true,
  researchGaps: true,
  futureDirections: true,
  theoreticalBases: true,
  innovations: true,
  limitations: true,
  quotableStatements: true,
  relevanceToUser: true,
  authors: { select: { author: { select: { name: true } } }, orderBy: { order: "asc" as const } },
} as const;

export type PaperInput = {
  title: string;
  authors?: string[] | string;
  abstract?: string | null;
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  publisher?: string | null;
  url?: string | null;
  keywords?: string | null;
  sourceType?: string | null;
  sourceUrl?: string | null;
  openAccessUrl?: string | null;
  externalDatabaseUrl?: string | null;
  databaseUrl?: string | null;
  language?: string | null;
  status?: string | null;
  isFavorite?: boolean;
  isCore?: boolean;
  folderId?: string | null;
  researchArea?: string | null;
  researchMethod?: string | null;
  researchRegion?: string | null;
  fileName?: string | null;
  storageKey?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  pdfText?: string | null;
};

export function splitAuthors(authors?: string[] | string | null) {
  if (!authors) return [];
  if (Array.isArray(authors)) return authors.map((item) => item.trim()).filter(Boolean);
  const separator = authors.includes(";") || authors.includes("\n") ? /[;\n]+/ : /\s+and\s+|,\s*/i;
  return authors
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseTags(raw?: string | string[] | null) {
  if (!raw) return [];
  const values = Array.isArray(raw) ? raw : raw.split(/[;,\n]+/);
  return values.map((item) => item.trim()).filter(Boolean);
}

export async function createPaper(input: PaperInput, tagNames: string[] = []) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  const paper = await prisma.paper.create({
    data: {
      userId,
      workspaceId,
      title: input.title.trim(),
      abstract: input.abstract || null,
      journal: input.journal || null,
      year: input.year || null,
      doi: input.doi || null,
      volume: input.volume || null,
      issue: input.issue || null,
      pages: input.pages || null,
      publisher: input.publisher || null,
      url: input.url || null,
      keywords: input.keywords || null,
      sourceType: input.sourceType || (input.storageKey ? "user_upload" : "manual_entry"),
      sourceUrl: input.sourceUrl || null,
      openAccessUrl: input.openAccessUrl || null,
      externalDatabaseUrl: input.externalDatabaseUrl || null,
      databaseUrl: input.databaseUrl || null,
      language: input.language || inferAcademicLanguage(input.title, input.abstract, input.pdfText),
      status: input.status || "to_read",
      readingStatus: input.status || "to_read",
      isFavorite: Boolean(input.isFavorite),
      isCore: Boolean(input.isCore),
      folderId: input.folderId || null,
      researchArea: input.researchArea || null,
      researchMethod: input.researchMethod || null,
      researchRegion: input.researchRegion || null,
      fileName: input.fileName || null,
      storageKey: input.storageKey || null,
      pdfPath: input.storageKey || null,
      mimeType: input.mimeType || null,
      fileSize: input.fileSize || null,
      pdfText: input.pdfText || null,
      extractedText: input.pdfText || null,
      textExtractedAt: input.pdfText ? new Date() : null,
    },
  });

  await syncPaperAuthors(paper.id, splitAuthors(input.authors));
  await syncPaperTags(paper.id, tagNames);
  return prisma.paper.findUniqueOrThrow({ where: { id: paper.id }, include: paperDetailInclude });
}

export async function syncPaperAuthors(paperId: string, authorNames: string[]) {
  await prisma.paperAuthor.deleteMany({ where: { paperId } });
  const names = Array.from(new Set(authorNames.map((name) => String(name || "").trim()).filter(Boolean)));
  for (const [order, name] of names.entries()) {
    const author = await prisma.author.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    await prisma.paperAuthor.create({
      data: { paperId, authorId: author.id, order },
    });
  }
}

export async function syncPaperTags(paperId: string, tagNames: string[]) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  await prisma.paperTag.deleteMany({ where: { paperId } });

  for (const name of tagNames) {
    const tag = await prisma.tag.upsert({
      where: { userId_name: { userId, name } },
      update: { workspaceId },
      create: { userId, workspaceId, name, color: "#2563eb" },
    });
    await prisma.paperTag.create({ data: { paperId, tagId: tag.id } });
  }
}

export function serializePaper(paper: {
  authors?: { author: { name: string } }[];
  tags?: { tag: { name: string; color: string } }[];
} & Record<string, unknown>) {
  return {
    ...paper,
    authorNames: paper.authors?.map((item) => item.author.name) ?? [],
    tagNames: paper.tags?.map((item) => item.tag.name) ?? [],
  };
}
