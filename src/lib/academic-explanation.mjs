function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
}

function characterBigrams(value) {
  const text = normalize(value);
  const result = new Set();
  for (let index = 0; index < text.length - 1; index += 1) result.add(text.slice(index, index + 2));
  return result;
}

export function academicExplanationSimilarity(left, right) {
  const a = characterBigrams(left);
  const b = characterBigrams(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const item of a) if (b.has(item)) overlap += 1;
  return overlap / Math.max(1, Math.min(a.size, b.size));
}

export function academicExplanationQualityIssue(sourceText, result = {}) {
  const source = String(sourceText ?? "").trim();
  const translation = String(result.translation ?? result.translatedText ?? "").trim();
  const conciseMeaning = String(result.conciseMeaning ?? "").trim();
  const academicMeaning = String(result.academicMeaning ?? "").trim();
  const mechanism = String(result.mechanism ?? "").trim();
  const boundary = String(result.boundary ?? "").trim();
  const combined = [conciseMeaning, academicMeaning, mechanism, boundary].filter(Boolean).join(" ");
  if (!source) return "没有可解释的原文";
  if (!conciseMeaning || !academicMeaning) return "AI 没有同时返回简洁判断和学术含义";
  if (!/[\u3400-\u9fff]/.test(combined)) return "AI 没有返回中文学术解释";
  if (normalize(combined) === normalize(source) || academicExplanationSimilarity(source, combined) >= 0.9) {
    return "AI 只是重复原文，没有形成学术解释";
  }
  if (translation && normalize(translation) === normalize(source) && /[\u3400-\u9fff]/.test(source) && academicExplanationSimilarity(source, combined) >= 0.75) {
    return "中文原文被当成中文翻译，且解释增量不足";
  }
  if (/AI\s*(?:摘要|建议|草稿)|自动摘要|mock/i.test(combined)) return "解释结果包含系统草稿标记";
  return "";
}

export function buildAcademicExplanationFallback(sourceText, reason = "真实 AI 没有返回可靠解释") {
  const source = String(sourceText ?? "").replace(/\s+/g, " ").trim();
  return {
    translation: "",
    conciseMeaning: "本次没有形成可安全采用的中文解释。",
    academicMeaning: "系统已保留原文，但不会用复述原句冒充学术分析。",
    mechanism: "待真实 AI 结合上下文识别。",
    writingUse: "先保存原文证据",
    boundary: reason,
    sourceText: source,
  };
}
