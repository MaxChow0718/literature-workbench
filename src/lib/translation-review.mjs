const fallbackPattern = /真实 AI 未返回|不是正式翻译|mock|翻译失败|translation failed/i;
const corruptPattern = /[�锟]|(?:\?\s*){4,}|(?:\(cid:\d+\)){2,}/i;
const terminalTruncationPattern = /(?:\.{3,}|…|[,;:：；，]|\b(?:et al|the U)\.)\s*$/i;

export function normalizeTranslationText(value) {
  return String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

export function translationSourceKey(value) {
  return normalizeTranslationText(value)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s*([,.;:!?])\s*/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

export function assessTranslationPair(input) {
  const source = normalizeTranslationText(input?.sourceText);
  const translated = normalizeTranslationText(input?.translatedText);
  const sourceLang = String(input?.sourceLang || "en").toLowerCase();
  const targetLang = String(input?.targetLang || "zh").toLowerCase();
  const reasons = [];

  if (source.length < 12) reasons.push("原句过短，无法判断语境");
  if (translated.length < 12) reasons.push("译文过短或为空");
  if (fallbackPattern.test(translated)) reasons.push("译文是失败占位内容");
  if (corruptPattern.test(`${source} ${translated}`)) reasons.push("内容含乱码或异常占位符");
  if (translationSourceKey(source) === translationSourceKey(translated)) reasons.push("译文与原文相同");
  if (terminalTruncationPattern.test(source) || terminalTruncationPattern.test(translated)) reasons.push("原文或译文在半句处截断");

  const sourceLatin = source.match(/[A-Za-z]/g)?.length ?? 0;
  const sourceChinese = source.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const targetLatin = translated.match(/[A-Za-z]/g)?.length ?? 0;
  const targetChinese = translated.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  if (sourceLang.startsWith("en") && (sourceLatin < 10 || sourceLatin <= sourceChinese * 2)) reasons.push("原文不像英文正文");
  if (targetLang.startsWith("zh") && (targetChinese < 8 || targetChinese <= targetLatin * 0.2)) reasons.push("译文不像完整中文解释");
  if (sourceLang.startsWith("zh") && sourceChinese < 8) reasons.push("原文不像完整中文文本");
  if (targetLang.startsWith("en") && targetLatin < 10) reasons.push("译文不像完整英文文本");

  return {
    ok: reasons.length === 0,
    reasons: [...new Set(reasons)],
    source,
    translated,
  };
}

export function chooseBestTranslation(records) {
  return [...records].sort((left, right) => translationRank(right) - translationRank(left))[0] ?? null;
}

function translationRank(record) {
  const assessment = assessTranslationPair(record);
  const translated = normalizeTranslationText(record?.translatedText);
  const chinese = translated.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const updatedAt = Date.parse(record?.updatedAt || record?.createdAt || 0) || 0;
  return (assessment.ok ? 1_000_000 : 0) + (record?.humanReviewed ? 100_000 : 0) + Math.min(chinese, 5_000) * 10 + Math.floor(updatedAt / 1_000_000_000);
}
