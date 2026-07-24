const PARAGRAPH_KINDS = new Set(["paragraph", "abstract"]);

const READER_TABLE_TERM_PATTERN =
  /(?:\b(?:Variables|Coefficient|Indentation processing|Delay a leg processing|Mean|Min|Max|GLS|OLS|DID|TFP|SAR|SEM|SDM|kernel density|control variables)\b|\bStd\.?(?=\s|$|[:=]))/i;

export function looksLikeReaderModelTableFragment(value, maxDistance = 260) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text || /[。！？!?；;]|\.(?:\s|$)/.test(text)) return false;
  const match = READER_TABLE_TERM_PATTERN.exec(text);
  if (!match?.[0] || typeof match.index !== "number") return false;
  return /\d/.test(text.slice(match.index, match.index + Math.max(40, maxDistance)));
}

export function looksLikeLeadingYearProseContinuation(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/^(?:19|20)\d{2}[.,;:]?\s+(.+)$/);
  if (!match?.[1]) return false;

  const rest = match[1];
  if (/^[A-Z][A-Za-z-]+,\s*[A-Z]\.|^[A-Z][A-Za-z-]+\s+[A-Z]\.(?:\s|,)/.test(rest)) return false;
  const words = rest.match(/[A-Za-z]{2,}/g) || [];
  const hasFiniteVerb =
    /\b(?:is|are|was|were|has|have|had|estimates?|shows?|finds?|indicates?|suggests?|reports?|projects?|expects?|may|might|can|could|will|would|affects?|increases?|decreases?|declines?|improves?|reduces?|causes?|leads?|remains?)\b/i.test(rest);
  return words.length >= 10 && hasFiniteVerb && /[.!?](?:\s|$)/.test(rest);
}

export function findReaderArticleBodyStart(value) {
  const text = String(value || "").replace(/\r/g, "\n");
  if (!text.trim()) return -1;
  const numbered = /(?:\d+(?:\.\d+){0,2}[.．、]?\s*(?:Introduction|Background)\b|[一二三四五六七八九十]+[、.．]\s*(?:引言|绪论|概述))/i.exec(text);
  if (numbered?.[0] && typeof numbered.index === "number") return numbered.index;
  const lineHeading = /(?:^|\n)\s*((?:Introduction|Background|引言|绪论|概述)\b)/im.exec(text);
  if (!lineHeading?.[1] || typeof lineHeading.index !== "number") return -1;
  return lineHeading.index + lineHeading[0].lastIndexOf(lineHeading[1]);
}

export function stripInlineReaderChromeText(value) {
  return String(value || "")
    .replace(
      /\s*(?:RESEARCH ON KEY AREAS OF REFORM|AGRICULTURAL ECONOMICS AND MANAGEMENT|THE WORLD BANK RESEARCH OBSERVER|CHINA ECONOMIC REVIEW)\s*\d{0,4}\s*$/i,
      "",
    )
    .trim();
}

export function stripReaderFootnoteTailText(value) {
  const output = [];
  let bodySignal = 0;
  let skippingFrontMatterTail = false;

  for (const rawLine of String(value || "").replace(/\r/g, "\n").split("\n")) {
    const line = rawLine.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!line) continue;

    const isTailMarker = /^(?:[*＊]\s*)?(?:注|基金项目|项目来源|作者简介|通讯作者|收稿日期)\s*[:：]/.test(line) || /^(?:[*＊]\s*)(?:本研究|基金|项目来源)/.test(line);
    if (isTailMarker) {
      if (bodySignal >= 220) break;
      skippingFrontMatterTail = true;
      continue;
    }

    if (skippingFrontMatterTail) {
      const resumesArticle = /^(?:[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+)*[、.．]?\s*)(?:引言|绪论|概述|理论|方法|数据|变量|模型|实证|结果|讨论|结论|建议)/.test(line);
      if (!resumesArticle) continue;
      skippingFrontMatterTail = false;
    }

    output.push(rawLine);
    bodySignal += (line.match(/[\p{L}\p{N}]/gu) || []).length;
  }

  return output.join("\n");
}

export function mergeReaderContinuationBlocks(blocks = []) {
  const output = [];
  for (const rawBlock of blocks) {
    const block = { ...rawBlock, text: stripInlineReaderChromeText(rawBlock?.text) };
    if (!block.text) continue;
    const previous = output.at(-1);
    if (previous && shouldMergeReaderContinuation(previous, block)) {
      const [continuationHead, continuationTail] = splitContinuationHead(block.text);
      output[output.length - 1] = {
        ...previous,
        text: joinReaderContinuation(previous.text, continuationHead),
      };
      if (continuationTail) output.push({ ...block, text: continuationTail });
      continue;
    }
    output.push(block);
  }
  return output;
}

export function mergeReaderCrossPageContinuations(blocks = []) {
  const output = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = { ...blocks[index] };
    const previous = output.at(-1);
    const next = blocks[index + 1] ? { ...blocks[index + 1] } : null;
    if (block.kind === "page" && previous && next && shouldMergeAcrossPage(previous, next)) {
      const [continuationHead, continuationTail] = splitCrossPageContinuationHead(next.text);
      output[output.length - 1] = {
        ...previous,
        text: joinReaderContinuation(previous.text, continuationHead),
        endPageNumber: next.endPageNumber || next.pageNumber || block.pageNumber,
      };
      if (continuationTail) output.push({ ...next, text: continuationTail });
      index += 1;
      continue;
    }
    output.push(block);
  }
  return output;
}

function splitCrossPageContinuationHead(value) {
  const text = stripInlineReaderChromeText(value);
  const boundary = text.search(/[。！？!?；;]/);
  if (boundary < 1 || boundary >= text.length - 4) return [text, ""];
  return [text.slice(0, boundary + 1).trim(), text.slice(boundary + 1).trim()];
}

function shouldMergeAcrossPage(left, right) {
  if (!PARAGRAPH_KINDS.has(left?.kind) || !PARAGRAPH_KINDS.has(right?.kind)) return false;
  const leftText = stripInlineReaderChromeText(left.text);
  const rightText = stripInlineReaderChromeText(right.text);
  if (!leftText || !rightText || leftText.length + rightText.length > 980) return false;
  if (/[。！？!?；;]\s*$/.test(leftText)) return false;
  if (looksLikeNewReaderSection(rightText) || looksLikeStrongParagraphStart(rightText)) return false;
  if (/^(?:表|图)\s*\d+|^(?:Table|Figure)\s+\d+/i.test(rightText)) return false;
  if (left.pageNumber && right.pageNumber && Number(right.pageNumber) - Number(left.pageNumber) !== 1) return false;
  if (isMostlyEnglish(leftText) && isMostlyEnglish(rightText)) return shouldMergeEnglishContinuation(leftText, rightText);
  if (!isMostlyChinese(leftText) || !isMostlyChinese(rightText)) return false;
  return /[\u4e00-\u9fff）》”’]$/.test(leftText) && /^[\u4e00-\u9fff（(“‘《]/.test(rightText);
}

function splitContinuationHead(value) {
  const text = stripInlineReaderChromeText(value);
  const boundary = text.search(/[。！？!?；;]/);
  if (boundary < 10 || boundary >= text.length - 12) return [text, ""];
  return [text.slice(0, boundary + 1).trim(), text.slice(boundary + 1).trim()];
}

function shouldMergeReaderContinuation(left, right) {
  if (!PARAGRAPH_KINDS.has(left?.kind) || !PARAGRAPH_KINDS.has(right?.kind)) return false;
  if (left.pageNumber && right.pageNumber && left.pageNumber !== right.pageNumber) return false;
  const leftText = stripInlineReaderChromeText(left.text);
  const rightText = stripInlineReaderChromeText(right.text);
  if (!leftText || !rightText || leftText.length + rightText.length > 760) return false;
  if (isMostlyEnglish(leftText) && isMostlyEnglish(rightText)) return shouldMergeEnglishContinuation(leftText, rightText);
  if (!isMostlyChinese(leftText) || !isMostlyChinese(rightText)) return false;
  if (/[。！？!?；;]\s*$/.test(leftText)) return false;
  if (looksLikeNewReaderSection(rightText) || looksLikeStrongParagraphStart(rightText)) return false;
  if (/^(?:表|图)\s*\d+|^(?:Table|Figure)\s+\d+/i.test(rightText)) return false;
  if (/^[，,、；;：:）)\]】》”’]|^《/.test(rightText)) return true;
  if (/[，,、：:]\s*$/.test(leftText)) return true;
  return leftText.length <= 240;
}

function joinReaderContinuation(left, right) {
  const separator = /[A-Za-z0-9.)\]]$/.test(left) && /^[A-Za-z0-9(]/.test(right) ? " " : "";
  return `${stripInlineReaderChromeText(left)}${separator}${stripInlineReaderChromeText(right)}`.replace(/\s+/g, " ").trim();
}

function shouldMergeEnglishContinuation(left, right) {
  if (/\b(?:U|S|U\.\s*S)\.$/.test(left) && /^[A-Z][A-Za-z-]+/.test(right)) return true;
  if (/\b(?:and|or|the|of|for|from|to|in|on|with|by|as|that|which|where|whose|while|although|because|including|reflecting|recognized)$/i.test(left)) return true;
  if (/^[a-z),;:]/.test(right)) return true;
  if (!/[.!?;:]\s*$/.test(left)) return true;
  return false;
}

function isMostlyChinese(value) {
  const compact = String(value || "").replace(/\s+/g, "");
  const chinese = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z]/g)?.length ?? 0;
  return chinese >= 4 && chinese >= letters * 0.75;
}

function isMostlyEnglish(value) {
  const compact = String(value || "").replace(/\s+/g, "");
  const letters = compact.match(/[A-Za-z]/g)?.length ?? 0;
  const chinese = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return letters >= 24 && letters >= chinese * 3;
}

function looksLikeNewReaderSection(value) {
  return /^(?:[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+)*[、.．]?\s*)(?:引言|绪论|概述|理论|方法|数据|变量|模型|实证|结果|讨论|结论|建议|参考文献)/.test(value);
}

function looksLikeStrongParagraphStart(value) {
  return /^(?:本文|本研究|首先|其次|再次|最后|一方面|另一方面|结果表明|研究发现|综上|总之|需要指出|值得注意|与此同时|此外|因此|然而|但是|基于此)/.test(value);
}
