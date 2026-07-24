import { safeCleanValue } from "@/lib/text-quality";
import { shouldAcceptOpenMetadataCandidate, verifyMetadataCandidates } from "@/lib/metadata-verification.mjs";

export type MetadataField = "title" | "authors" | "journal" | "year" | "doi" | "keywords" | "abstract" | "volume" | "issue" | "pages" | "openAccessUrl";

export type OpenMetadataSource = {
  label: string;
  source: string;
  confidence: number;
  reason: string;
  url?: string;
};

export type OpenMetadataCandidate = {
  provider: "Crossref" | "CNKI DOI" | "Semantic Scholar" | "Open Metadata";
  providers?: Array<"Crossref" | "CNKI DOI" | "Semantic Scholar">;
  title?: string;
  authors?: string;
  journal?: string;
  year?: number;
  doi?: string;
  keywords?: string;
  abstract?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  openAccessUrl?: string;
  url?: string;
  confidence: number;
  sources: Partial<Record<MetadataField, OpenMetadataSource>>;
  verification?: ReturnType<typeof verifyMetadataCandidates>;
};

type CrossrefWork = {
  DOI?: string;
  URL?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string; name?: string }>;
  "container-title"?: string[];
  subject?: string[];
  abstract?: string;
  volume?: string;
  issue?: string;
  page?: string;
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  "published-online"?: { "date-parts"?: number[][] };
  issued?: { "date-parts"?: number[][] };
};

export async function lookupOpenMetadata(input: { title?: string | null; doi?: string | null; authors?: string | null }) {
  const doi = normalizeDoi(input.doi);
  const title = safeCleanValue(input.title, "", 260);
  const doiCandidate = inferCnkiDoiMetadata(doi);
  if (!doi && title.length < 8) {
    return doiCandidate
      ? {
          ...doiCandidate,
          verification: verifyMetadataCandidates(input, [doiCandidate], doiCandidate),
        }
      : null;
  }

  let [crossrefResult, semanticResult] = await Promise.allSettled([
    lookupCrossrefCandidate({ doi, title, authors: input.authors }),
    lookupSemanticScholarCandidate({ doi, title }),
  ]);
  let candidates = [crossrefResult, semanticResult]
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter(Boolean) as OpenMetadataCandidate[];
  if (doi && title && !candidates.length) {
    [crossrefResult, semanticResult] = await Promise.allSettled([
      lookupCrossrefCandidate({ title, authors: input.authors }),
      lookupSemanticScholarCandidate({ title }),
    ]);
    candidates = [crossrefResult, semanticResult]
      .map((result) => (result.status === "fulfilled" ? result.value : null))
      .filter(Boolean) as OpenMetadataCandidate[];
  }
  const merged = candidates.reduce<OpenMetadataCandidate | null>((current, candidate) => (current ? mergeOpenMetadataCandidates(candidate, current) : candidate), doiCandidate);
  if (!merged) return null;
  const verificationCandidates = [...candidates, ...(doiCandidate ? [doiCandidate] : [])];
  return {
    ...merged,
    verification: verifyMetadataCandidates(input, verificationCandidates, merged),
  };
}

async function lookupCrossrefCandidate(input: { doi?: string; title: string; authors?: string | null }) {
  const work = input.doi ? await fetchCrossrefByDoi(input.doi) : await fetchCrossrefByTitle(input.title, input.authors);
  if (!work) return null;
  const candidate = mapCrossrefWork(work, input.title);
  if (!candidate.title && !candidate.doi) return null;
  if (!shouldAcceptOpenMetadataCandidate(input, candidate)) return null;
  return candidate;
}

function mapCrossrefWork(work: CrossrefWork, queryTitle?: string): OpenMetadataCandidate {
  const title = cleanCrossrefText(work.title?.[0]);
  const authors = (work.author ?? [])
    .map((author) => [author.given, author.family].filter(Boolean).join(" ").trim() || author.name || "")
    .filter(Boolean)
    .slice(0, 12)
    .join("; ");
  const journal = cleanCrossrefText(work["container-title"]?.[0]);
  const doi = normalizeDoi(work.DOI);
  const year = firstYear(work);
  const keywords = (work.subject ?? []).slice(0, 10).join("; ");
  const abstract = cleanCrossrefText(stripHtml(work.abstract));
  const volume = safeCleanValue(work.volume, "", 80);
  const issue = safeCleanValue(work.issue, "", 80);
  const pages = safeCleanValue(work.page, "", 120);
  const titleScore = queryTitle && title ? titleSimilarity(queryTitle, title) : doi ? 0.95 : 0.65;
  const confidence = Math.max(0.45, Math.min(0.98, doi ? Math.max(0.86, titleScore) : titleScore));
  const url = work.URL || (doi ? `https://doi.org/${doi}` : undefined);
  const sources: Partial<Record<MetadataField, OpenMetadataSource>> = {};

  addSource(sources, "title", title, confidence, "Crossref 开放元数据", "根据公开 DOI/题名索引返回的题名。", url);
  addSource(sources, "authors", authors, confidence - 0.04, "Crossref 开放元数据", "根据公开作者元数据补全。", url);
  addSource(sources, "journal", journal, confidence - 0.04, "Crossref 开放元数据", "根据公开期刊或会议来源补全。", url);
  addSource(sources, "year", year ? String(year) : "", confidence - 0.06, "Crossref 开放元数据", "根据公开出版日期补全。", url);
  addSource(sources, "doi", doi, confidence, "Crossref 开放元数据", "根据公开 DOI 记录补全。", url);
  addSource(sources, "keywords", keywords, Math.min(0.72, confidence - 0.12), "Crossref 开放元数据", "根据公开主题词补全，需人工确认是否适合作为论文关键词。", url);
  addSource(sources, "abstract", abstract, Math.min(0.7, confidence - 0.1), "Crossref 开放元数据", "根据公开摘要补全；若为空则说明 Crossref 未提供摘要。", url);
  addSource(sources, "volume", volume, confidence - 0.06, "Crossref 开放元数据", "根据公开期刊卷号补全。", url);
  addSource(sources, "issue", issue, confidence - 0.08, "Crossref 开放元数据", "根据公开期刊期号补全。", url);
  addSource(sources, "pages", pages, confidence - 0.08, "Crossref 开放元数据", "根据公开文章页码范围补全。", url);

  return {
    provider: "Crossref",
    providers: ["Crossref"],
    title,
    authors,
    journal,
    year,
    doi,
    keywords,
    abstract,
    volume,
    issue,
    pages,
    url,
    confidence,
    sources,
  };
}

function inferCnkiDoiMetadata(doi?: string | null): OpenMetadataCandidate | null {
  const normalizedDoi = normalizeDoi(doi);
  if (!normalizedDoi || !/\/j\.cnki\./i.test(normalizedDoi)) return null;

  const journalRule = cnkiJournalRules.find((rule) => rule.pattern.test(normalizedDoi));
  const year = inferYearFromDoi(normalizedDoi);
  if (!journalRule && !year) return null;

  const confidence = journalRule?.confidence ?? 0.66;
  const url = `https://doi.org/${normalizedDoi}`;
  const sources: Partial<Record<MetadataField, OpenMetadataSource>> = {};
  addSource(
    sources,
    "doi",
    normalizedDoi,
    0.78,
    "CNKI DOI 前缀",
    "根据 DOI 字符串保留原始 DOI；这不是全文下载，也不会绕过数据库权限。",
    url,
  );
  addSource(
    sources,
    "journal",
    journalRule?.journal ?? "",
    confidence,
    "CNKI DOI 前缀",
    journalRule?.reason ?? "根据中文 DOI 前缀推断期刊来源，仍需要人工确认。",
    url,
  );
  addSource(
    sources,
    "year",
    year ? String(year) : "",
    0.66,
    "CNKI DOI 日期段",
    "根据 DOI 中出现的年份或日期段推断；若与正式出版年不同，请以期刊页面或 PDF 首页为准。",
    url,
  );

  return {
    provider: "CNKI DOI",
    providers: ["CNKI DOI"],
    journal: journalRule?.journal,
    year,
    doi: normalizedDoi,
    url,
    confidence: Number(Math.max(confidence, year ? 0.66 : 0).toFixed(2)),
    sources,
  };
}

type SemanticScholarPaper = {
  title?: string;
  authors?: Array<{ name?: string }>;
  year?: number;
  venue?: string;
  journal?: { name?: string };
  publicationVenue?: { name?: string };
  externalIds?: { DOI?: string; CorpusId?: string; ArXiv?: string };
  abstract?: string;
  url?: string;
  openAccessPdf?: { url?: string; status?: string };
};

async function lookupSemanticScholarCandidate(input: { doi?: string; title?: string | null }) {
  const paper = input.doi ? await fetchSemanticScholarByDoi(input.doi) : await fetchSemanticScholarByTitle(input.title || "");
  if (!paper) return null;
  const candidate = mapSemanticScholarPaper(paper, input.title || input.doi || "");
  if (!shouldAcceptOpenMetadataCandidate(input, candidate)) return null;
  return candidate;
}

export function isOpenMetadataTitleCompatible(queryTitle?: string | null, candidateTitle?: string | null) {
  const query = safeCleanValue(queryTitle, "", 260);
  const candidate = safeCleanValue(candidateTitle, "", 260);
  if (!query || !candidate) return false;
  const queryCompact = compactComparableTitle(query);
  const candidateCompact = compactComparableTitle(candidate);
  if (queryCompact === candidateCompact) return true;
  const shorter = queryCompact.length <= candidateCompact.length ? queryCompact : candidateCompact;
  const longer = queryCompact.length > candidateCompact.length ? queryCompact : candidateCompact;
  if (shorter.length >= 18 && longer.includes(shorter) && shorter.length / longer.length >= 0.72) return true;
  return titleSimilarity(query, candidate) >= 0.62;
}

function mapSemanticScholarPaper(paper: SemanticScholarPaper, query?: string): OpenMetadataCandidate {
  const title = safeCleanValue(paper.title, "", 260);
  const authors = (paper.authors ?? [])
    .map((author) => safeCleanValue(author.name, "", 80))
    .filter(Boolean)
    .slice(0, 12)
    .join("; ");
  const journal = safeCleanValue(paper.journal?.name || paper.publicationVenue?.name || paper.venue, "", 160);
  const doi = normalizeDoi(paper.externalIds?.DOI);
  const abstract = safeCleanValue(paper.abstract, "", 1200);
  const openAccessUrl = safeCleanValue(paper.openAccessPdf?.url, "", 500);
  const url = safeCleanValue(paper.url || (doi ? `https://doi.org/${doi}` : ""), "", 500);
  const titleScore = query && title ? titleSimilarity(query, title) : doi ? 0.9 : 0.58;
  const confidence = Math.max(0.42, Math.min(0.94, doi ? Math.max(0.82, titleScore) : titleScore));
  const sources: Partial<Record<MetadataField, OpenMetadataSource>> = {};

  addSource(sources, "title", title, confidence, "Semantic Scholar 开放元数据", "根据 Semantic Scholar Graph API 返回的题名。", url);
  addSource(sources, "authors", authors, confidence - 0.05, "Semantic Scholar 开放元数据", "根据开放作者元数据补全。", url);
  addSource(sources, "journal", journal, confidence - 0.08, "Semantic Scholar 开放元数据", "根据开放期刊、会议或出版场所字段补全。", url);
  addSource(sources, "year", paper.year ? String(paper.year) : "", confidence - 0.08, "Semantic Scholar 开放元数据", "根据开放出版年份补全。", url);
  addSource(sources, "doi", doi, confidence, "Semantic Scholar 开放元数据", "根据开放 externalIds.DOI 补全。", url);
  addSource(sources, "abstract", abstract, Math.min(0.72, confidence - 0.08), "Semantic Scholar 开放元数据", "根据开放摘要字段补全；保存前仍需和 PDF 摘要核对。", url);
  addSource(
    sources,
    "openAccessUrl",
    openAccessUrl,
    0.76,
    "Semantic Scholar 开放访问链接",
    "仅保留开放访问 PDF 链接或公开来源链接；不会绕过付费墙或机构权限。",
    openAccessUrl,
  );

  return {
    provider: "Semantic Scholar",
    providers: ["Semantic Scholar"],
    title,
    authors,
    journal,
    year: paper.year,
    doi,
    abstract,
    openAccessUrl,
    url,
    confidence,
    sources,
  };
}

const cnkiJournalRules = [
  {
    pattern: /^10\.13246\/j\.cnki\.iae/i,
    journal: "农业经济问题",
    confidence: 0.8,
    reason: "根据 CNKI DOI 前缀 j.cnki.iae 推断为《农业经济问题》，保存前仍建议核对 PDF 首页或期刊页面。",
  },
  {
    pattern: /^10\.13246\/j\.cnki\.jae/i,
    journal: "农业技术经济",
    confidence: 0.78,
    reason: "根据 CNKI DOI 前缀 j.cnki.jae 推断为《农业技术经济》，保存前仍建议核对 PDF 首页或期刊页面。",
  },
  {
    pattern: /^10\.19581\/j\.cnki\.ciejournal/i,
    journal: "中国工业经济",
    confidence: 0.82,
    reason: "根据 CNKI DOI 前缀 ciejournal 推断为《中国工业经济》，保存前仍建议核对期刊页面。",
  },
];

function inferYearFromDoi(doi: string) {
  const matches = [...doi.matchAll(/(?:[._-])((?:19|20)\d{2})(?=[._-]|\d{2,4}\b|$)/g)]
    .map((match) => Number(match[1]))
    .filter((year) => Number.isFinite(year) && year >= 1900 && year <= new Date().getFullYear() + 1);
  return matches[0];
}

function mergeOpenMetadataCandidates(primary: OpenMetadataCandidate, fallback: OpenMetadataCandidate | null) {
  if (!fallback) return primary;
  const sources = { ...fallback.sources, ...primary.sources };
  const providers = Array.from(
    new Set([
      ...(primary.providers ?? providerList(primary.provider)),
      ...(fallback.providers ?? providerList(fallback.provider)),
    ]),
  );

  for (const field of ["journal", "year", "doi", "keywords", "abstract", "volume", "issue", "pages", "title", "authors", "openAccessUrl"] as MetadataField[]) {
    const primarySource = primary.sources[field];
    const fallbackSource = fallback.sources[field];
    if (!primarySource || (fallbackSource && fallbackSource.confidence > primarySource.confidence + 0.08)) {
      sources[field] = fallbackSource ?? primarySource;
    }
  }

  return {
    ...fallback,
    ...primary,
    provider: providers.length > 1 ? "Open Metadata" : primary.provider,
    providers,
    title: primary.title || fallback.title,
    authors: primary.authors || fallback.authors,
    journal: primary.journal || fallback.journal,
    year: primary.year || fallback.year,
    doi: primary.doi || fallback.doi,
    keywords: primary.keywords || fallback.keywords,
    abstract: primary.abstract || fallback.abstract,
    volume: primary.volume || fallback.volume,
    issue: primary.issue || fallback.issue,
    pages: primary.pages || fallback.pages,
    openAccessUrl: primary.openAccessUrl || fallback.openAccessUrl,
    url: primary.url || fallback.url,
    confidence: Number(Math.max(primary.confidence, fallback.confidence).toFixed(2)),
    sources,
  } satisfies OpenMetadataCandidate;
}

function providerList(provider: OpenMetadataCandidate["provider"]): Array<"Crossref" | "CNKI DOI" | "Semantic Scholar"> {
  if (provider === "Open Metadata") return [];
  return [provider];
}

async function fetchCrossrefByDoi(doi: string) {
  const response = await fetchWithTimeout(`https://api.crossref.org/works/${encodeURIComponent(doi)}${mailtoQuery()}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { message?: CrossrefWork };
  return data.message ?? null;
}

async function fetchCrossrefByTitle(title: string, authors?: string | null) {
  const query = [title, safeCleanValue(authors, "", 120)].filter(Boolean).join(" ");
  const params = new URLSearchParams({ rows: "3", "query.bibliographic": query });
  const mailto = process.env.CROSSREF_MAILTO || process.env.METADATA_CONTACT_EMAIL;
  if (mailto) params.set("mailto", mailto);
  const response = await fetchWithTimeout(`https://api.crossref.org/works?${params.toString()}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { message?: { items?: CrossrefWork[] } };
  const items = data.message?.items ?? [];
  return items
    .map((item) => ({ item, score: titleSimilarity(title, item.title?.[0] || "") }))
    .filter(({ score }) => score >= 0.38)
    .sort((a, b) => b.score - a.score)[0]?.item ?? null;
}

const semanticScholarFields = "title,authors,year,venue,journal,publicationVenue,externalIds,abstract,url,openAccessPdf";

async function fetchSemanticScholarByDoi(doi: string) {
  const response = await fetchWithTimeout(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=${encodeURIComponent(semanticScholarFields)}`);
  if (!response.ok) return null;
  return (await response.json()) as SemanticScholarPaper;
}

async function fetchSemanticScholarByTitle(title: string) {
  const query = safeCleanValue(title, "", 260);
  if (query.length < 8) return null;
  const params = new URLSearchParams({ query, fields: semanticScholarFields });
  const response = await fetchWithTimeout(`https://api.semanticscholar.org/graph/v1/paper/search/match?${params.toString()}`);
  if (!response.ok) return null;
  return (await response.json()) as SemanticScholarPaper;
}

async function fetchWithTimeout(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "LiteratureWorkbench/0.1 (mailto:local-user@example.com)",
        ...(process.env.SEMANTIC_SCHOLAR_API_KEY ? { "x-api-key": process.env.SEMANTIC_SCHOLAR_API_KEY } : {}),
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

function mailtoQuery() {
  const mailto = process.env.CROSSREF_MAILTO || process.env.METADATA_CONTACT_EMAIL;
  return mailto ? `?mailto=${encodeURIComponent(mailto)}` : "";
}

function addSource(
  sources: Partial<Record<MetadataField, OpenMetadataSource>>,
  field: MetadataField,
  value: string,
  confidence: number,
  source: string,
  reason: string,
  url?: string,
) {
  if (!value) return;
  sources[field] = { label: fieldLabel(field), source, confidence: Number(Math.max(0, Math.min(1, confidence)).toFixed(2)), reason, url };
}

function firstYear(work: CrossrefWork) {
  const parts = work.published?.["date-parts"] ?? work["published-print"]?.["date-parts"] ?? work["published-online"]?.["date-parts"] ?? work.issued?.["date-parts"];
  const year = parts?.[0]?.[0];
  return Number.isFinite(year) ? year : undefined;
}

function normalizeDoi(value?: string | null) {
  return safeCleanValue(value, "", 180)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]\s*/i, "")
    .replace(/[),.;，。]+$/, "")
    .trim();
}

function cleanCrossrefText(value?: string | null) {
  return safeCleanValue(stripHtml(value), "", 1200);
}

function stripHtml(value?: string | null) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleSimilarity(left?: string | null, right?: string | null) {
  const a = tokenizeTitle(left);
  const b = tokenizeTitle(right);
  if (!a.length || !b.length) return 0;
  const bSet = new Set(b);
  const overlap = a.filter((token) => bSet.has(token)).length;
  return overlap / Math.max(a.length, b.length);
}

function tokenizeTitle(value?: string | null) {
  return safeCleanValue(value, "", 260)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, " ")
    .split(/\s+/)
    .filter(
      (token) =>
        token.length >= 2 &&
        !/^(the|and|for|with|from|into|based|study|research|paper|of|in|on|to|or|its|using|case)$/.test(token),
    );
}

function compactComparableTitle(value?: string | null) {
  return safeCleanValue(value, "", 260)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function fieldLabel(field: MetadataField) {
  return (
    {
      title: "题名",
      authors: "作者",
      journal: "期刊",
      year: "年份",
      doi: "DOI",
      keywords: "关键词",
      abstract: "摘要",
      volume: "卷号",
      issue: "期号",
      pages: "页码",
      openAccessUrl: "开放全文链接",
    }[field] || field
  );
}
