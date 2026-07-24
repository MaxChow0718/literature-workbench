import { safeCleanValue } from "@/lib/text-quality";

export type CitationRelation = "reference" | "citation";

export type CitationDiscoveryCandidate = {
  externalPaperId: string;
  relation: CitationRelation;
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
  doi?: string;
  abstract?: string;
  url?: string;
  openAccessUrl?: string;
  citationCount: number;
  confidence: number;
  provider: "Semantic Scholar";
  reason: string;
};

export type CitationDiscoveryResult = {
  status: "ready" | "not_found" | "unavailable";
  provider: "Semantic Scholar";
  origin?: {
    externalPaperId: string;
    title: string;
    doi?: string;
    citationCount: number;
    referenceCount: number;
    matchedBy: "doi" | "title";
    confidence: number;
  };
  references: CitationDiscoveryCandidate[];
  citations: CitationDiscoveryCandidate[];
  notes?: string[];
  message: string;
  boundary: string;
};

type SemanticPaper = {
  paperId?: string;
  title?: string;
  authors?: Array<{ name?: string }>;
  year?: number;
  venue?: string;
  journal?: { name?: string };
  publicationVenue?: { name?: string };
  externalIds?: { DOI?: string; CorpusId?: string | number };
  abstract?: string;
  url?: string;
  openAccessPdf?: { url?: string; status?: string };
  citationCount?: number;
  referenceCount?: number;
};

type CitationResponse = {
  data?: Array<{ citingPaper?: SemanticPaper | null }> | null;
};

type ReferenceResponse = {
  data?: Array<{ citedPaper?: SemanticPaper | null }> | null;
  citingPaperInfo?: { openAccessPdf?: { disclaimer?: string } };
};

const paperFields = [
  "paperId",
  "title",
  "authors",
  "year",
  "venue",
  "journal",
  "publicationVenue",
  "externalIds",
  "abstract",
  "url",
  "openAccessPdf",
  "citationCount",
].join(",");

type CitationDiscoveryInput = {
  title?: string | null;
  doi?: string | null;
  limit?: number;
};

const citationDiscoveryCache = new Map<string, { expiresAt: number; result: CitationDiscoveryResult }>();

export async function discoverCitationNetwork(input: CitationDiscoveryInput): Promise<CitationDiscoveryResult> {
  const cacheKey = `${normalizeDoi(input.doi).toLowerCase()}|${normalizeTitle(input.title)}|${input.limit ?? 8}`;
  const cached = citationDiscoveryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  const result = await discoverCitationNetworkUncached(input);
  if (result.status !== "unavailable") {
    citationDiscoveryCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, result });
  }
  return result;
}

async function discoverCitationNetworkUncached(input: CitationDiscoveryInput): Promise<CitationDiscoveryResult> {
  const title = safeCleanValue(input.title, "", 320);
  const doi = normalizeDoi(input.doi);
  const limit = Math.max(3, Math.min(20, input.limit ?? 8));

  if (!doi && title.length < 8) {
    return emptyResult("not_found", "题名或 DOI 信息不足，暂时无法建立外部引文入口。");
  }

  try {
    const resolved = await resolveSemanticPaper({ doi, title });
    if (!resolved) {
      return emptyResult(
        "not_found",
        "Semantic Scholar 暂未找到稳定匹配。可先补 DOI 或完整题名，再重新发现引文。",
      );
    }

    const [referencesResponse, citationsResponse] = await Promise.all([
      semanticFetch(
        `/paper/${encodeURIComponent(resolved.paper.paperId || "")}/references?limit=${limit}&fields=${encodeURIComponent(paperFields)}`,
      ),
      semanticFetch(
        `/paper/${encodeURIComponent(resolved.paper.paperId || "")}/citations?limit=${limit}&fields=${encodeURIComponent(paperFields)}`,
      ),
    ]);

    if (!referencesResponse.ok && !citationsResponse.ok) {
      return emptyResult(
        "unavailable",
        providerFailureMessage(referencesResponse.status || citationsResponse.status),
      );
    }

    const referencePayload = referencesResponse.ok
      ? ((await referencesResponse.json()) as ReferenceResponse)
      : { data: [] };
    const citationPayload = citationsResponse.ok
      ? ((await citationsResponse.json()) as CitationResponse)
      : { data: [] };
    const references = rankCandidates(
      (referencePayload.data ?? []).map((item) => item.citedPaper),
      "reference",
      resolved.confidence,
      limit,
    );
    const citations = rankCandidates(
      (citationPayload.data ?? []).map((item) => item.citingPaper),
      "citation",
      resolved.confidence,
      limit,
    );
    const notes = [
      referencePayload.data === null
        ? "开放数据源未提供这篇文献的参考文献列表，可能受出版方数据许可限制；这不表示原文没有参考文献。"
        : "",
      !citationsResponse.ok ? "后续引用列表本次读取失败，可稍后重新尝试。" : "",
      !referencesResponse.ok ? "参考来源列表本次读取失败，可稍后重新尝试。" : "",
    ].filter(Boolean);

    return {
      status: "ready",
      provider: "Semantic Scholar",
      origin: {
        externalPaperId: resolved.paper.paperId || "",
        title: safeCleanValue(resolved.paper.title, title, 320),
        doi: normalizeDoi(resolved.paper.externalIds?.DOI) || doi || undefined,
        citationCount: Number(resolved.paper.citationCount || 0),
        referenceCount: Number(resolved.paper.referenceCount || 0),
        matchedBy: resolved.matchedBy,
        confidence: resolved.confidence,
      },
      references,
      citations,
      notes,
      message:
        references.length || citations.length
          ? `找到 ${references.length} 篇参考来源和 ${citations.length} 篇后续引用文献。`
          : "已匹配到文献，但开放引文数据中暂时没有可展示的前向或后向记录。",
      boundary:
        "这些是外部开放元数据候选，不等同于已核验全文。只有你确认导入后才进入本地文献库；系统不会绕过付费墙下载全文。",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    return emptyResult("unavailable", `外部引文服务暂时不可用：${message}`);
  }
}

async function resolveSemanticPaper(input: { doi?: string; title: string }) {
  if (input.doi) {
    const response = await semanticFetch(
      `/paper/DOI:${encodeURIComponent(input.doi)}?fields=${encodeURIComponent(`${paperFields},referenceCount`)}`,
    );
    if (response.ok) {
      const paper = (await response.json()) as SemanticPaper;
      if (paper.paperId && paper.title) return { paper, matchedBy: "doi" as const, confidence: 0.98 };
    }
    if (response.status === 429 || response.status >= 500) {
      throw new Error(providerFailureMessage(response.status));
    }
  }

  if (input.title.length < 8) return null;
  const params = new URLSearchParams({ query: input.title, fields: `${paperFields},referenceCount` });
  const response = await semanticFetch(`/paper/search/match?${params.toString()}`);
  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) throw new Error(providerFailureMessage(response.status));
    return null;
  }
  const paper = (await response.json()) as SemanticPaper;
  const similarity = titleSimilarity(input.title, paper.title);
  if (!paper.paperId || !paper.title || similarity < 0.5) return null;
  return {
    paper,
    matchedBy: "title" as const,
    confidence: Number(Math.max(0.62, Math.min(0.9, similarity)).toFixed(2)),
  };
}

function rankCandidates(
  papers: Array<SemanticPaper | null | undefined>,
  relation: CitationRelation,
  confidence: number,
  limit: number,
) {
  const seen = new Set<string>();
  return papers
    .map((paper) => mapCandidate(paper, relation, confidence))
    .filter((candidate): candidate is CitationDiscoveryCandidate => {
      if (!candidate) return false;
      const key = candidate.doi ? `doi:${candidate.doi.toLowerCase()}` : `title:${normalizeTitle(candidate.title)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => {
      if (relation === "citation") {
        const yearDifference = Number(right.year || 0) - Number(left.year || 0);
        if (yearDifference) return yearDifference;
      }
      return right.citationCount - left.citationCount;
    })
    .slice(0, limit);
}

function mapCandidate(
  paper: SemanticPaper | null | undefined,
  relation: CitationRelation,
  confidence: number,
): CitationDiscoveryCandidate | null {
  const externalPaperId = safeCleanValue(paper?.paperId, "", 100);
  const title = safeCleanValue(paper?.title, "", 400);
  if (!externalPaperId || title.length < 5) return null;
  const openAccessUrl = safeCleanValue(paper?.openAccessPdf?.url, "", 600);
  return {
    externalPaperId,
    relation,
    title,
    authors: (paper?.authors ?? [])
      .map((author) => safeCleanValue(author.name, "", 160))
      .filter(Boolean)
      .slice(0, 12),
    year: Number.isFinite(paper?.year) ? paper?.year : undefined,
    venue: safeCleanValue(
      paper?.journal?.name || paper?.publicationVenue?.name || paper?.venue,
      "",
      240,
    ) || undefined,
    doi: normalizeDoi(paper?.externalIds?.DOI) || undefined,
    abstract: safeCleanValue(paper?.abstract, "", 3000) || undefined,
    url: safeCleanValue(paper?.url, "", 600) || undefined,
    openAccessUrl: openAccessUrl || undefined,
    citationCount: Number(paper?.citationCount || 0),
    confidence: Number(Math.max(0.55, Math.min(0.98, confidence)).toFixed(2)),
    provider: "Semantic Scholar",
    reason:
      relation === "reference"
        ? "本文将它列为参考来源，适合追溯理论、方法或事实依据。"
        : "这篇研究引用了当前文献，适合跟踪后续检验、扩展和争议。",
  };
}

async function semanticFetch(path: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    return await fetch(`https://api.semanticscholar.org/graph/v1${path}`, {
      signal: controller.signal,
      headers: {
        "user-agent": "LiteratureWorkbench/0.1",
        ...(process.env.SEMANTIC_SCHOLAR_API_KEY
          ? { "x-api-key": process.env.SEMANTIC_SCHOLAR_API_KEY }
          : {}),
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timeout);
  }
}

function emptyResult(
  status: CitationDiscoveryResult["status"],
  message: string,
): CitationDiscoveryResult {
  return {
    status,
    provider: "Semantic Scholar",
    references: [],
    citations: [],
    message,
    boundary:
      "外部引文只用于发现候选文献。系统不会自动认定候选观点，也不会绕过付费墙下载全文。",
  };
}

function providerFailureMessage(status: number) {
  if (status === 429) return "Semantic Scholar 请求过于频繁，请稍后重试；配置 API Key 后可提高稳定性。";
  if (status === 404) return "开放引文服务没有找到这篇文献的引文记录。";
  return `Semantic Scholar 返回 ${status || "异常"}，请稍后重试。`;
}

export function normalizeDoi(value?: string | null) {
  return safeCleanValue(value, "", 220)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]?\s*/i, "")
    .replace(/[),.;，。]+$/, "")
    .trim();
}

export function normalizeTitle(value?: string | null) {
  return safeCleanValue(value, "", 500)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "")
    .trim();
}

function titleSimilarity(left?: string | null, right?: string | null) {
  const leftTokens = tokenizeTitle(left);
  const rightTokens = tokenizeTitle(right);
  if (!leftTokens.length || !rightTokens.length) return 0;
  const rightSet = new Set(rightTokens);
  const overlap = leftTokens.filter((token) => rightSet.has(token)).length;
  return overlap / Math.max(leftTokens.length, rightTokens.length);
}

function tokenizeTitle(value?: string | null) {
  const clean = safeCleanValue(value, "", 500).toLowerCase();
  const words = clean
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !/^(the|and|for|with|from|into|based|study|research|paper)$/.test(token));
  const chinese = Array.from(clean.matchAll(/[\u4e00-\u9fff]{2,}/g)).flatMap((match) => {
    const text = match[0];
    return Array.from({ length: Math.max(0, text.length - 1) }, (_, index) => text.slice(index, index + 2));
  });
  return [...words, ...chinese];
}
