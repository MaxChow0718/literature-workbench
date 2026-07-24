/**
 * @typedef {{ paperId?: string, paperTitle?: string, text?: string }} LocalCitationDocument
 */

export function citationSearchStem(title) {
  const tokens = citationTitleTokens(title);
  const leading = tokens.find((token) => token.length >= 6);
  return (leading || [...tokens].sort((left, right) => right.length - left.length)[0] || "").slice(0, 18);
}

/**
 * @param {{ title?: string, documents?: LocalCitationDocument[] }} [input]
 */
export function extractLocalCitationMetadata({ title, documents = [] } = {}) {
  const titlePattern = buildCitationTitlePattern(title);
  if (!titlePattern) return null;
  const mentions = [];

  for (const document of Array.isArray(documents) ? documents : []) {
    const text = String(document?.text || "").normalize("NFKC");
    if (!text) continue;
    const match = titlePattern.exec(text);
    if (!match) continue;
    const authors = extractCitationAuthors(text.slice(Math.max(0, match.index - 180), match.index));
    const tail = text
      .slice(match.index + match[0].length, match.index + match[0].length + 260)
      .replace(/^[\s.．。:：;；]*(?:\[\s*J\s*\]|［\s*J\s*］)?[\s.．。:：;；]*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    const parsed = parseCitationTail(tail);
    if (!parsed) continue;
    mentions.push({
      ...parsed,
      authors,
      paperId: document?.paperId || "",
      paperTitle: document?.paperTitle || "",
      snippet: `${match[0]} ${tail}`.replace(/\s+/g, " ").slice(0, 340),
    });
  }

  if (!mentions.length) return null;
  const groups = new Map();
  for (const mention of mentions) {
    const key = [normalize(mention.journal), mention.year || "", mention.issue || "", normalize(mention.pages)].join("|");
    const current = groups.get(key) || { ...mention, sources: [], sourcePaperIds: new Set() };
    if (!current.sourcePaperIds.has(mention.paperId || mention.paperTitle)) {
      current.sourcePaperIds.add(mention.paperId || mention.paperTitle);
      current.sources.push(mention);
    }
    groups.set(key, current);
  }

  const best = [...groups.values()].sort((left, right) => right.sources.length - left.sources.length || metadataCompleteness(right) - metadataCompleteness(left))[0];
  const independentSources = best.sources.length;
  const confidence = independentSources >= 3 ? 0.95 : independentSources === 2 ? 0.9 : 0.78;
  const authors = best.sources
    .map((source) => source.authors)
    .filter(Boolean)
    .sort((left, right) => authorCompleteness(right) - authorCompleteness(left))[0];
  return {
    authors,
    journal: best.journal,
    year: best.year,
    issue: best.issue,
    pages: best.pages,
    confidence,
    independentSources,
    sources: best.sources.slice(0, 5).map((source) => ({
      paperId: source.paperId,
      paperTitle: source.paperTitle,
      snippet: source.snippet,
    })),
  };
}

function extractCitationAuthors(prefix) {
  const chinese = String(prefix || "")
    .normalize("NFKC")
    .match(/([\p{Script=Han}]{2,8}(?:\s*[,，、]\s*[\p{Script=Han}]{2,8}){0,12}(?:\s*等)?)\s*[.．]\s*$/u)?.[1];
  if (!chinese) return undefined;
  return chinese
    .replace(/\s*[,，、]\s*/g, "; ")
    .replace(/\s+/g, " ")
    .trim();
}

function authorCompleteness(value) {
  return String(value || "").split(/\s*[;；]\s*/).filter(Boolean).length * 20 + String(value || "").length;
}

function parseCitationTail(tail) {
  const match = tail.match(/^([^,，。;；\n]{2,60})\s*[,，]\s*((?:19|20)\d{2})(?:\s*[（(]\s*(\d{1,3})\s*[）)])?(?:\s*[:：]\s*([A-Za-z]?\d{1,5}\s*[-–—~～]\s*[A-Za-z]?\d{1,5}))?/i);
  if (!match) return null;
  const journal = cleanJournal(match[1]);
  const year = Number(match[2]);
  if (!isCredibleJournal(journal) || !Number.isInteger(year)) return null;
  return {
    journal,
    year,
    issue: match[3] || undefined,
    pages: match[4]?.replace(/\s+/g, "") || undefined,
  };
}

function buildCitationTitlePattern(title) {
  const tokens = citationTitleTokens(title).slice(0, 5);
  if (!tokens.length) return null;
  return new RegExp(tokens.map(escapeRegExp).join("[\\s\\p{P}\\p{S}]{0,24}"), "iu");
}

function citationTitleTokens(title) {
  return String(title || "")
    .normalize("NFKC")
    .replace(/\.pdf$/i, "")
    .split(/[\s\p{P}\p{S}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
    .slice(0, 8);
}

function cleanJournal(value) {
  return String(value || "")
    .replace(/^[\s.．。:：;；]+|[\s.．。:：;；]+$/g, "")
    .replace(/^载于\s*/i, "")
    .trim()
    .slice(0, 80);
}

function isCredibleJournal(value) {
  const text = String(value || "").trim();
  if (text.length < 2 || text.length > 60) return false;
  if (/作者|基金|项目|大学|学院|研究所|出版社|DOI|http|参考文献|References?/i.test(text)) return false;
  if (/[。；;：:]/.test(text)) return false;
  const signal = /学报|经济|管理|研究|观察|论坛|探索|改革|科学|评论|资源|环境|农业|农村|Journal|Review|Economics|Policy|Development|Management|Research|Science/i;
  return signal.test(text);
}

function metadataCompleteness(item) {
  return Number(Boolean(item.journal)) + Number(Boolean(item.year)) + Number(Boolean(item.issue)) + Number(Boolean(item.pages));
}

function normalize(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
