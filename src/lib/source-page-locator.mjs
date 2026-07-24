const MIN_SOURCE_LENGTH = 24;
const MIN_UNIQUE_PREFIX_LENGTH = 40;

export function locateSourcePage(sourceText, pageTexts = []) {
  const source = normalizeForMatch(sourceText);
  if (source.length < MIN_SOURCE_LENGTH) return { ok: false, reason: "tooShort" };

  const pages = pageTexts
    .map((page) => ({
      pageNumber: positiveInteger(page?.pageNumber),
      content: normalizeForMatch(page?.content),
    }))
    .filter((page) => page.pageNumber && page.content);

  if (!pages.length) return { ok: false, reason: "noPages" };

  const exactMatches = pages.filter((page) => page.content.includes(source));
  if (exactMatches.length === 1) {
    return { ok: true, pageNumber: exactMatches[0].pageNumber, confidence: 1, method: "full_exact" };
  }
  if (exactMatches.length > 1) return { ok: false, reason: "ambiguous" };

  if (source.length >= 80) {
    const headLength = Math.min(72, Math.max(MIN_UNIQUE_PREFIX_LENGTH, Math.floor(source.length * 0.45)));
    const tailLength = Math.min(60, Math.max(32, Math.floor(source.length * 0.35)));
    const head = source.slice(0, headLength);
    const tail = source.slice(-tailLength);
    const pairedMatches = pages.filter((page) => page.content.includes(head) && page.content.includes(tail));

    if (pairedMatches.length === 1) {
      return { ok: true, pageNumber: pairedMatches[0].pageNumber, confidence: 0.97, method: "head_tail_exact" };
    }
    if (pairedMatches.length > 1) return { ok: false, reason: "ambiguous" };

    const uniqueHeadMatches = pages.filter((page) => page.content.includes(head));
    if (head.length >= MIN_UNIQUE_PREFIX_LENGTH && uniqueHeadMatches.length === 1) {
      return {
        ok: true,
        pageNumber: uniqueHeadMatches[0].pageNumber,
        confidence: 0.9,
        method: "unique_long_prefix",
      };
    }
    if (uniqueHeadMatches.length > 1) return { ok: false, reason: "ambiguous" };
  }

  return { ok: false, reason: "noMatch" };
}

export function normalizeForMatch(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/-\s+/g, "")
    .replace(/[\s\u00a0]+/g, "")
    .replace(/[，。；：！？、,.!?;:'"“”‘’（）()\[\]{}<>《》—–_]/g, "");
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}
