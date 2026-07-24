function normalizePage(page, index) {
  if (typeof page === "string") return { pageNumber: index + 1, content: page };
  return {
    pageNumber: Number(page?.pageNumber) || index + 1,
    content: String(page?.content ?? ""),
  };
}

export function trimPrimaryArticleBackMatter(raw, options = {}) {
  const value = String(raw ?? "").replace(/\r/g, "\n");
  if (!value.trim()) return { content: "", reachedBackMatter: false };
  const minCutIndex = Number(options.minCutIndex ?? 220);
  const patterns = [
    /(?:^|\n)\s*(?:参考文献|References|Bibliography)\s*[:：]?\s*(?=\n|\[?\d|[A-Z][A-Za-z-]+,|$)/gi,
    /(?:^|\n)\s*责任编辑\s*[:：]/g,
    /(?:^|\n)\s*(?:作者单位|作者简介)\s*[:：]/g,
  ];
  const indexes = patterns
    .flatMap((pattern) => [...value.matchAll(pattern)].map((match) => match.index ?? -1))
    .filter((index) => index >= minCutIndex)
    .sort((left, right) => left - right);
  if (!indexes.length) return { content: value.trim(), reachedBackMatter: false };
  return { content: value.slice(0, indexes[0]).trim(), reachedBackMatter: true };
}

export function primaryArticlePageTexts(pages, title = "") {
  const normalizedPages = (Array.isArray(pages) ? pages : [])
    .map(normalizePage)
    .filter((page) => page.content.trim())
    .sort((left, right) => left.pageNumber - right.pageNumber);
  const output = [];
  let started = false;

  for (const page of normalizedPages) {
    if (started && looksLikeSecondaryArticleStart(page.content, title)) break;
    const trimmed = trimPrimaryArticleBackMatter(page.content, {
      minCutIndex: page.pageNumber <= 1 ? 420 : 0,
    });
    if (trimmed.content) {
      output.push({ pageNumber: page.pageNumber, content: trimmed.content });
      started = true;
    }
    if (trimmed.reachedBackMatter) break;
  }

  return output;
}

function looksLikeSecondaryArticleStart(raw, currentTitle) {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 2400);
  if (!text) return false;
  const title = String(currentTitle ?? "").replace(/\s+/g, " ").trim();
  if (title.length >= 8 && text.includes(title)) return false;

  const articleFrontMatter = /(?:内容提要|摘要|Abstract).{0,900}(?:关键词|关键字|Key\s*words?|Keywords?)/i.test(text);
  const newArticleIdentity = /(?:DOI\s*[:：]|中图分类号|文献标识码|作者单位|基金项目)/i.test(text);
  const issueAbstractPage = /^Vol\.\s*\d+\s*,\s*Serial No\./i.test(text) && /(?:Abstract|Keywords?|Farmers['’])/i.test(text);
  return issueAbstractPage || (articleFrontMatter && newArticleIdentity);
}
