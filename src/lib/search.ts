import { prisma } from "@/lib/prisma";
import { buildReaderUrl } from "@/lib/safe-uri";
import { cleanExtractedText, safeCleanValue } from "@/lib/text-quality";

export type LibrarySearchOptions = {
  paperIds?: string[];
  limit?: number;
};

export type LibrarySearchSource = {
  id: string;
  kind: "page" | "excerpt" | "evidence" | "paper_field";
  sourceLabel: string;
  paperId: string;
  paperTitle: string;
  year?: number | null;
  pageNumber?: number | null;
  section?: string | null;
  originalText: string;
  context: string;
  explanation?: string | null;
  score: number;
  matchTerms: string[];
  isOriginal: boolean;
  readerUrl: string;
};

type SearchIntentField = {
  key: string;
  label: string;
  value: string;
};

const genericChinesePairs = new Set([
  "这个",
  "这些",
  "一组",
  "文献",
  "哪些",
  "什么",
  "怎么",
  "如何",
  "是否",
  "可以",
  "以及",
  "其中",
  "目前",
  "研究",
]);

const genericEnglishTokens = new Set([
  "and",
  "are",
  "for",
  "from",
  "have",
  "how",
  "into",
  "of",
  "papers",
  "research",
  "studies",
  "study",
  "that",
  "the",
  "these",
  "this",
  "what",
  "which",
  "why",
  "with",
]);

export function tokenizeLibraryQuery(text: string) {
  const normalized = normalizeSearchText(text);
  const tokens: string[] = [];
  const segments = normalized.match(/[\u3400-\u9fff]{2,}|[a-z0-9][a-z0-9_.+-]{1,}/gi) ?? [];

  for (const segment of segments) {
    if (/^[\u3400-\u9fff]+$/.test(segment)) {
      if (segment.length <= 8) tokens.push(segment);
      for (let index = 0; index < segment.length - 1 && tokens.length < 36; index += 1) {
        const pair = segment.slice(index, index + 2);
        if (!genericChinesePairs.has(pair)) tokens.push(pair);
      }
    } else if (segment.length >= 2 && !genericEnglishTokens.has(segment.toLowerCase())) {
      tokens.push(segment.toLowerCase());
    }
  }

  return Array.from(new Set(tokens)).slice(0, 36);
}

function normalizeSearchText(text?: string | null) {
  return cleanExtractedText(text || "")
    .toLocaleLowerCase()
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitleText(text?: string | null) {
  return normalizeSearchText(text).replace(/[^a-z0-9\u3400-\u9fff]+/gi, " ").replace(/\s+/g, " ").trim();
}

function scoreText(queryTokens: string[], text?: string | null) {
  const haystack = normalizeSearchText(text);
  if (!haystack) return { score: 0, matches: [] as string[] };
  const matches = queryTokens.filter((token) => haystack.includes(token));
  const score = matches.reduce((total, token) => total + Math.min(4, Math.max(1, token.length - 1)), 0);
  return { score, matches };
}

function snippet(text?: string | null, queryTokens: string[] = [], max = 320) {
  const compact = cleanExtractedText(text || "").replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const lower = compact.toLocaleLowerCase();
  const firstHit = queryTokens
    .map((token) => lower.indexOf(token))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, firstHit - 90);
  const prefix = start ? "…" : "";
  const suffix = start + max < compact.length ? "…" : "";
  return `${prefix}${compact.slice(start, start + max)}${suffix}`;
}

function resolveIntentFields(
  query: string,
  paper: {
    researchTopic: string | null;
    researchObject: string | null;
    researchRegion: string | null;
    dataSources: string | null;
    researchMethod: string | null;
    theoreticalBases: string | null;
    coreVariables: string | null;
    researchHypotheses: string | null;
    mainArguments: string | null;
    secondaryArguments: string | null;
    mainFindings: string | null;
    academicContribution: string | null;
    researchGaps: string | null;
    futureDirections: string | null;
    innovations: string | null;
    limitations: string | null;
  },
) {
  const fields: SearchIntentField[] = [];
  const add = (key: string, label: string, value?: string | null) => {
    const clean = safeCleanValue(value, "", 900);
    if (clean && !fields.some((item) => item.key === key)) fields.push({ key, label, value: clean });
  };
  const normalized = normalizeSearchText(query);

  if (/主题|方向|问题|对象|区域|topic|question|object|region/.test(normalized)) {
    add("researchTopic", "研究主题", paper.researchTopic);
    add("researchObject", "研究对象", paper.researchObject);
    add("researchRegion", "研究区域", paper.researchRegion);
  }
  if (/理论|机制|框架|theor|mechanism|framework/.test(normalized)) {
    add("theoreticalBases", "理论基础", paper.theoreticalBases);
    add("mainArguments", "机制与主要观点", paper.mainArguments);
    add("researchHypotheses", "研究假设", paper.researchHypotheses);
  }
  if (/方法|数据|样本|变量|识别|测量|method|data|sample|variable|identification/.test(normalized)) {
    add("researchMethod", "研究方法", paper.researchMethod);
    add("dataSources", "数据来源", paper.dataSources);
    add("coreVariables", "核心变量", paper.coreVariables);
  }
  if (/结论|发现|观点|共识|争议|结果|finding|result|conclusion|consensus|debate/.test(normalized)) {
    add("mainFindings", "主要结论", paper.mainFindings);
    add("mainArguments", "主要观点", paper.mainArguments);
    add("secondaryArguments", "次要观点", paper.secondaryArguments);
    add("limitations", "结论边界", paper.limitations);
  }
  if (/空白|不足|局限|未来|方向|缺口|gap|limitation|future|agenda/.test(normalized)) {
    add("researchGaps", "研究空白", paper.researchGaps);
    add("limitations", "局限性", paper.limitations);
    add("futureDirections", "未来方向", paper.futureDirections);
  }
  if (/创新|贡献|价值|novel|innovation|contribution/.test(normalized)) {
    add("innovations", "创新点", paper.innovations);
    add("academicContribution", "学术贡献", paper.academicContribution);
  }

  const questionLike = /[?？]|哪些|什么|如何|为何|为什么|共识|争议|空白|理论|方法|结论|观点|what|which|how|why|consensus|debate|gap/i.test(normalized);
  if (!fields.length && questionLike) {
    add("researchTopic", "研究主题", paper.researchTopic);
    add("mainFindings", "主要结论", paper.mainFindings);
  }
  return fields;
}

export async function searchLocalLibrary(userId: string, query: string, options: LibrarySearchOptions = {}) {
  const queryTokens = tokenizeLibraryQuery(query);
  const databaseTerms = Array.from(new Set(queryTokens.filter((token) => token.length >= 2 && token.length <= 12)))
    .sort((left, right) => right.length - left.length)
    .slice(0, 12);
  const scopeIds = Array.from(new Set((options.paperIds ?? []).filter(Boolean))).slice(0, 500);
  const hasScope = scopeIds.length > 0;
  const sourceLimit = Math.max(8, Math.min(80, options.limit ?? 32));
  if (!queryTokens.length) {
    return { query, strategy: "关键词、字段意图与原文页混合检索", papers: [], excerpts: [], notes: [], knowledgeNodes: [], claims: [], sources: [] };
  }

  const paperWhere = { userId, ...(hasScope ? { id: { in: scopeIds } } : {}) };
  const relatedPaperWhere = { userId, ...(hasScope ? { id: { in: scopeIds } } : {}) };
  const itemWhere = { userId, ...(hasScope ? { paperId: { in: scopeIds } } : {}) };

  const [papers, excerpts, notes, evidences, knowledgeNodes, claims] = await Promise.all([
    prisma.paper.findMany({
      where: paperWhere,
      select: {
        id: true,
        title: true,
        abstract: true,
        journal: true,
        year: true,
        keywords: true,
        isCore: true,
        researchTopic: true,
        researchObject: true,
        researchRegion: true,
        dataSources: true,
        researchMethod: true,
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
        authors: { include: { author: true }, orderBy: { order: "asc" } },
      },
      orderBy: [{ isCore: "desc" }, { updatedAt: "desc" }],
      take: 500,
    }),
    prisma.excerpt.findMany({
      where: {
        ...itemWhere,
        OR: databaseTerms.flatMap((term) => [
          { content: { contains: term } },
          { comment: { contains: term } },
          { note: { contains: term } },
          { tags: { contains: term } },
        ]),
      },
      include: { paper: { select: { id: true, title: true, year: true } } },
      take: 500,
    }),
    prisma.note.findMany({
      where: {
        ...itemWhere,
        OR: databaseTerms.flatMap((term) => [{ title: { contains: term } }, { content: { contains: term } }]),
      },
      include: { paper: { select: { id: true, title: true, year: true } } },
      take: 500,
    }),
    prisma.evidence.findMany({
      where: {
        ...itemWhere,
        OR: databaseTerms.flatMap((term) => [
          { originalText: { contains: term } },
          { explanationZh: { contains: term } },
          { relationToTopic: { contains: term } },
        ]),
      },
      include: { paper: { select: { id: true, title: true, year: true } }, claim: { select: { title: true, statement: true } } },
      take: 500,
    }),
    prisma.knowledgeNode.findMany({
      where: {
        userId,
        OR: databaseTerms.flatMap((term) => [
          { title: { contains: term } },
          { description: { contains: term } },
          { userNote: { contains: term } },
        ]),
      },
      take: 300,
    }),
    prisma.claim.findMany({
      where: {
        userId,
        OR: databaseTerms.flatMap((term) => [
          { title: { contains: term } },
          { statement: { contains: term } },
          { explanation: { contains: term } },
          { topic: { contains: term } },
        ]),
      },
      include: { evidenceLinks: { include: { paper: true } }, evidences: { include: { paper: true } } },
      take: 800,
    }),
  ]);

  const normalizedTitleQuery = normalizeTitleText(query);
  const titleFocusPaperIds = new Set(
    papers
      .filter((paper) => {
        const normalizedTitle = normalizeTitleText(paper.title);
        return (
          normalizedTitleQuery.length >= 12 &&
          normalizedTitle.length >= 12 &&
          (normalizedTitle.includes(normalizedTitleQuery) || normalizedTitleQuery.includes(normalizedTitle))
        );
      })
      .map((paper) => paper.id),
  );

  const rankedPapers = papers
    .map((paper) => {
      const authorText = paper.authors.map((item) => item.author.name).join(" ");
      const title = scoreText(queryTokens, paper.title);
      const authors = scoreText(queryTokens, authorText);
      const abstract = scoreText(queryTokens, paper.abstract);
      const keywords = scoreText(queryTokens, paper.keywords);
      const insights = scoreText(
        queryTokens,
        [paper.researchTopic, paper.theoreticalBases, paper.researchMethod, paper.mainFindings, paper.researchGaps].filter(Boolean).join(" "),
      );
      const score = title.score * 5 + authors.score * 3 + keywords.score * 3 + abstract.score * 2 + insights.score * 3;
      const matchTerms = Array.from(new Set([...title.matches, ...authors.matches, ...keywords.matches, ...abstract.matches, ...insights.matches]));
      return {
        id: paper.id,
        title: paper.title,
        year: paper.year,
        journal: paper.journal,
        score,
        matchTerms,
        reason: matchTerms.length ? `匹配：${matchTerms.slice(0, 5).join("、")}` : "研究字段与问题意图相关",
        context: snippet(paper.abstract || paper.mainFindings || paper.researchTopic, queryTokens),
      };
    })
    .filter((item) => item.score > 0 && (!titleFocusPaperIds.size || titleFocusPaperIds.has(item.id)))
    .sort((left, right) => right.score - left.score);

  const sources: LibrarySearchSource[] = [];

  for (const evidence of evidences) {
    const direct = scoreText(queryTokens, evidence.originalText);
    const explanation = scoreText(queryTokens, `${evidence.explanationZh || ""} ${evidence.claim.title} ${evidence.claim.statement}`);
    const score = direct.score * 7 + explanation.score * 4 + 16;
    if (direct.score || explanation.score) {
      sources.push({
        id: `evidence:${evidence.id}`,
        kind: "evidence",
        sourceLabel: "已整理证据",
        paperId: evidence.paperId,
        paperTitle: evidence.paper.title,
        year: evidence.paper.year,
        pageNumber: evidence.pageNumber,
        section: evidence.writingUse,
        originalText: safeCleanValue(evidence.originalText, "", 1200),
        context: snippet(evidence.originalText, queryTokens),
        explanation: evidence.explanationZh || evidence.claim.statement,
        score,
        matchTerms: Array.from(new Set([...direct.matches, ...explanation.matches])),
        isOriginal: true,
        readerUrl: buildReaderUrl(evidence.paperId, evidence.originalText),
      });
    }
  }

  for (const excerpt of excerpts) {
    const direct = scoreText(queryTokens, excerpt.content);
    const note = scoreText(queryTokens, `${excerpt.comment || ""} ${excerpt.note || ""} ${excerpt.tags || ""}`);
    if (direct.score || note.score) {
      sources.push({
        id: `excerpt:${excerpt.id}`,
        kind: "excerpt",
        sourceLabel: "已保存摘录",
        paperId: excerpt.paperId,
        paperTitle: excerpt.paper.title,
        year: excerpt.paper.year,
        pageNumber: excerpt.pageNumber,
        section: excerpt.sourceSection || excerpt.writingUse,
        originalText: safeCleanValue(excerpt.content, "", 1200),
        context: snippet(`${excerpt.contextBefore || ""} ${excerpt.content} ${excerpt.contextAfter || ""}`, queryTokens),
        explanation: excerpt.comment || excerpt.note,
        score: direct.score * 6 + note.score * 3 + 10,
        matchTerms: Array.from(new Set([...direct.matches, ...note.matches])),
        isOriginal: true,
        readerUrl: buildReaderUrl(excerpt.paperId, excerpt.content),
      });
    }
  }

  for (const paper of papers) {
    const paperMatch = rankedPapers.find((item) => item.id === paper.id)?.score ?? 0;
    for (const field of resolveIntentFields(query, paper)) {
      const direct = scoreText(queryTokens, field.value);
      sources.push({
        id: `paper_field:${paper.id}:${field.key}`,
        kind: "paper_field",
        sourceLabel: `精读字段：${field.label}`,
        paperId: paper.id,
        paperTitle: paper.title,
        year: paper.year,
        section: field.label,
        originalText: field.value,
        context: field.value,
        score: 8 + direct.score * 5 + Math.min(12, paperMatch / 3) + (paper.isCore ? 3 : 0),
        matchTerms: direct.matches,
        isOriginal: false,
        readerUrl: buildReaderUrl(paper.id, field.value),
      });
    }
  }

  if (sources.filter((source) => source.isOriginal).length < 8) {
    const pageTerms = databaseTerms.slice(0, 3);
    const pageTexts = await prisma.paperPageText.findMany({
      where: {
        paper: relatedPaperWhere,
        OR: pageTerms.map((term) => ({ content: { contains: term } })),
      },
      include: { paper: { select: { id: true, title: true, year: true } } },
      orderBy: [{ paperId: "asc" }, { pageNumber: "asc" }],
      take: 360,
    });

    for (const page of pageTexts) {
      const direct = scoreText(queryTokens, page.content);
      if (!direct.score) continue;
      sources.push({
        id: `page:${page.id}`,
        kind: "page",
        sourceLabel: "PDF 原文页",
        paperId: page.paperId,
        paperTitle: page.paper.title,
        year: page.paper.year,
        pageNumber: page.pageNumber,
        originalText: snippet(page.content, queryTokens, 520),
        context: snippet(page.content, queryTokens, 520),
        score: direct.score * 4 + 4,
        matchTerms: direct.matches,
        isOriginal: true,
        readerUrl: buildReaderUrl(page.paperId, snippet(page.content, queryTokens, 160)),
      });
    }
  }

  const likelyPhraseLookup =
    queryTokens.length >= 4 &&
    !/[?？]|哪些|什么|如何|为何|为什么|共识|争议|空白|理论|方法|结论|观点|what|which|how|why|consensus|debate|gap/i.test(query);
  const phraseFocusPaperIds = new Set(
    likelyPhraseLookup
      ? sources
          .filter((source) => new Set(source.matchTerms).size / queryTokens.length >= 0.65)
          .map((source) => source.paperId)
      : [],
  );
  const resultFocusPaperIds = titleFocusPaperIds.size ? titleFocusPaperIds : phraseFocusPaperIds;
  const rankedSources = dedupeSources(resultFocusPaperIds.size ? sources.filter((source) => resultFocusPaperIds.has(source.paperId)) : sources)
    .sort((left, right) => right.score - left.score)
    .slice(0, sourceLimit);
  const resultPapers = resultFocusPaperIds.size
    ? papers
        .filter((paper) => resultFocusPaperIds.has(paper.id))
        .map((paper) => {
          const paperSources = rankedSources.filter((source) => source.paperId === paper.id);
          return {
            id: paper.id,
            title: paper.title,
            year: paper.year,
            journal: paper.journal,
            score: Math.max(1, ...paperSources.map((source) => source.score)),
            matchTerms: Array.from(new Set(paperSources.flatMap((source) => source.matchTerms))),
            reason: titleFocusPaperIds.has(paper.id) ? "完整题名匹配" : "PDF 原文高度匹配",
            context: snippet(paper.abstract || paper.mainFindings || paper.researchTopic, queryTokens),
          };
        })
        .sort((left, right) => right.score - left.score)
    : rankedPapers;

  return {
    query,
    strategy: "题名与精读字段召回 + 原文页、摘录和证据加权排序",
    scopePaperCount: papers.length,
    matchTerms: queryTokens,
    papers: resultPapers.slice(0, 40),
    excerpts: excerpts
      .map((excerpt) => {
        const direct = scoreText(queryTokens, excerpt.content);
        const note = scoreText(queryTokens, `${excerpt.comment || ""} ${excerpt.note || ""}`);
        return {
          id: excerpt.id,
          paperId: excerpt.paperId,
          paperTitle: excerpt.paper.title,
          pageNumber: excerpt.pageNumber,
          score: direct.score * 4 + note.score * 2,
          reason: "摘录原文或备注匹配",
          context: snippet(excerpt.content, queryTokens),
          readerUrl: buildReaderUrl(excerpt.paperId, excerpt.content),
        };
      })
      .filter((item) => item.score > 0 && (!resultFocusPaperIds.size || resultFocusPaperIds.has(item.paperId)))
      .sort((left, right) => right.score - left.score)
      .slice(0, 40),
    notes: notes
      .map((note) => {
        const title = scoreText(queryTokens, note.title);
        const content = scoreText(queryTokens, note.content);
        return {
          id: note.id,
          paperId: note.paperId,
          paperTitle: note.paper.title,
          pageNumber: note.pageNumber,
          score: title.score * 3 + content.score * 2,
          reason: "笔记标题或内容匹配",
          context: snippet(note.content, queryTokens),
          readerUrl: buildReaderUrl(note.paperId, note.content),
        };
      })
      .filter((item) => item.score > 0 && (!resultFocusPaperIds.size || resultFocusPaperIds.has(item.paperId)))
      .sort((left, right) => right.score - left.score)
      .slice(0, 30),
    knowledgeNodes: knowledgeNodes
      .map((node) => {
        const title = scoreText(queryTokens, node.title);
        const detail = scoreText(queryTokens, `${node.description || ""} ${node.userNote || ""}`);
        return {
          id: node.id,
          title: node.title,
          type: node.type,
          status: node.status,
          score: title.score * 5 + detail.score * 2,
          reason: "知识网络节点的题名、说明或用户理解匹配",
          context: snippet(`${node.description || ""} ${node.userNote || ""}`, queryTokens),
        };
      })
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, 30),
    claims: claims
      .map((claim) => {
        const title = scoreText(queryTokens, claim.title);
        const statement = scoreText(queryTokens, claim.statement);
        const explanation = scoreText(queryTokens, claim.explanation);
        return {
          id: claim.id,
          title: claim.title || claim.statement,
          topic: claim.topic,
          score: title.score * 4 + statement.score * 4 + explanation.score * 2,
          reason: "观点或解释匹配",
          context: snippet(`${claim.statement} ${claim.explanation || ""}`, queryTokens),
        };
      })
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, 30),
    sources: rankedSources,
  };
}

function dedupeSources(sources: LibrarySearchSource[]) {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const normalized = normalizeSearchText(source.originalText).slice(0, 180);
    const key = `${source.paperId}|${source.pageNumber || 0}|${normalized}`;
    if (!normalized || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
