const LIST_FIELDS = new Set(["dataSources", "researchMethods", "theoreticalBases", "coreVariables"]);

const GENERIC_VALUE_PATTERNS = {
  researchMethods: /^(面板数据(分析)?|回归分析|实证分析|定量分析|定性分析|案例分析|问卷调查|文献研究|panel data( analysis)?|regression analysis|empirical analysis)$/i,
  dataSources: /^(面板数据|统计数据|调查数据|问卷数据|问卷[\/、]?调查数据|公开数据|panel data|survey data)$/i,
  theoreticalBases: /^(理论分析|分析框架|机制分析|theoretical analysis|analytical framework)$/i,
  coreVariables: /^(核心变量|解释变量|被解释变量|控制变量|variables?)$/i,
};

export function isKeyInfoSuggestionImprovement(field, officialValue, suggestionValue, options = {}) {
  const official = clean(officialValue);
  const suggestion = clean(suggestionValue);
  if (!suggestion) return false;
  if (!official) return true;

  const normalizedOfficial = normalize(official);
  const normalizedSuggestion = normalize(suggestion);
  if (!normalizedSuggestion || normalizedOfficial === normalizedSuggestion) return false;

  const evidenceConfidence = numberOrZero(options.evidenceConfidence);
  if (isSupportedMethodCorrection(official, suggestion, evidenceConfidence)) return true;

  // A shorter phrase already contained in the official field is a downgrade, not a new judgment.
  if (normalizedOfficial.includes(normalizedSuggestion) && normalizedSuggestion.length < normalizedOfficial.length) return false;

  const genericPattern = GENERIC_VALUE_PATTERNS[field];
  if (genericPattern?.test(suggestion) && official.length > suggestion.length + 8) return false;

  if (LIST_FIELDS.has(field)) {
    const officialParts = partCount(official);
    const suggestionParts = partCount(suggestion);
    if (officialParts >= 2 && suggestionParts < officialParts && suggestion.length < official.length * 0.72) return false;
  }

  if (field === "quotableStatements" && official.length >= suggestion.length) return false;
  return true;
}

function isSupportedMethodCorrection(official, suggestion, evidenceConfidence) {
  if (evidenceConfidence < 0.58) return false;
  const officialIsGenericPanel = /面板数据|panel data/i.test(official);
  const suggestionHasPrimaryDesign = /风险游戏|问卷|调查|实地|田野|实验|field survey|risk game|experiment/i.test(suggestion);
  return officialIsGenericPanel && suggestionHasPrimaryDesign;
}

function partCount(value) {
  return value
    .split(/[；;、\n]|(?<=模型)[，,]|(?<=方法)[，,]/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2).length;
}

function normalize(value) {
  return clean(value)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function numberOrZero(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
