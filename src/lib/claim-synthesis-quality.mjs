const placeholderPattern = /AI\s*摘要草稿|候选观点[:：]|结论状态[:：]\s*(?:尚未|暂无)|系统根据已解析字段|请回到原文核对|尚未在(?:摘要|结果|结论|正文).{0,30}(?:定位|稳定定位)/i;

const signalFamilies = [
  ["social_service", /农业社会化服务|社会化服务|生产托管|服务外包|农机服务|托管服务/i],
  ["productivity", /生产率|技术效率|生产效率|全要素生产率|高质量发展|productivity|efficien/i],
  ["income", /农民增收|农户收入|收入质量|收入增长|income/i],
  ["transaction_cost", /交易成本|搜寻成本|信息成本|外包成本|transaction cost/i],
  ["digital", /数字农业|数字乡村|数字技术|智慧农业|数智化|数字化转型|digital|smart agriculture/i],
  ["green_resilience", /绿色发展|绿色转型|农业韧性|生态韧性|气候变化|碳排放|green|climate|resilien/i],
  ["risk", /风险偏好|农业保险|共担风险|收入风险|不确定性|risk/i],
  ["adoption", /技术采纳|采用意愿|推广服务|农技推广|technology adoption|agricultural extension/i],
  ["service_model", /供给模式|服务模式|供需匹配|价值共创|标准化|定制化|协同化/i],
  ["governance", /制度约束|治理机制|政策支持|组织信任|契约治理|监管/i],
  ["smallholder", /小农户|规模经营主体|现代农业|家庭农场|合作社/i],
  ["spatial", /空间溢出|空间集聚|空间效应|辐射带动/i],
];

const weakContextFamilies = new Set(["productivity", "governance", "smallholder"]);

function clean(value, max = 1200) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function synthesisSignalFamilies(value) {
  const text = clean(value).toLowerCase();
  return signalFamilies.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function evidenceFitsSynthesisContext(evidenceText, contextTitle) {
  const evidence = clean(evidenceText);
  const context = clean(contextTitle, 300);
  if (evidence.length < 18 || placeholderPattern.test(evidence)) return false;

  const contextFamilies = synthesisSignalFamilies(context);
  const evidenceFamilies = synthesisSignalFamilies(evidence);
  const strongContextFamilies = contextFamilies.filter((family) => !weakContextFamilies.has(family));
  if (strongContextFamilies.length) return strongContextFamilies.some((family) => evidenceFamilies.includes(family));
  if (contextFamilies.length) return contextFamilies.some((family) => evidenceFamilies.includes(family));

  const tokens = contextTokens(context);
  return tokens.length ? tokens.some((token) => evidence.includes(token)) : true;
}

export function evaluateSynthesisEvidenceSupport({ judgement, contextTitle, evidence, references, minimumReferences = 3 }) {
  const sourceEvidence = Array.isArray(evidence) ? evidence : [];
  const sourceReferences = Array.isArray(references) ? references : [];
  const judgementFamilies = synthesisSignalFamilies(judgement);
  const contextFamilies = synthesisSignalFamilies(contextTitle);
  const focusFamilies = judgementFamilies.filter((family) => !contextFamilies.includes(family) || weakContextFamilies.has(family));
  const uniqueReferences = Array.from(new Set(sourceReferences.map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= sourceEvidence.length)));

  const assessments = uniqueReferences.map((reference) => {
    const item = sourceEvidence[reference - 1];
    const content = clean(item?.content ?? item?.originalText ?? item?.text);
    const contextMatch = evidenceFitsSynthesisContext(content, contextTitle);
    const evidenceFamilies = synthesisSignalFamilies(content);
    const focusMatch = !focusFamilies.length || focusFamilies.some((family) => evidenceFamilies.includes(family));
    const supported = contextMatch && focusMatch;
    return {
      reference,
      supported,
      contextMatch,
      focusMatch,
      reason: supported
        ? "研究对象与判断维度均匹配"
        : !contextMatch
          ? "原文与当前研究对象不一致"
          : `原文没有支撑判断中的“${focusFamilies.map(familyLabel).join("、") || "核心作用维度"}”`,
    };
  });
  const supportedReferences = assessments.filter((item) => item.supported).map((item) => item.reference);
  return {
    ok: supportedReferences.length >= minimumReferences,
    supportedReferences,
    rejectedReferences: assessments.filter((item) => !item.supported).map((item) => item.reference),
    assessments,
    reason:
      supportedReferences.length >= minimumReferences
        ? "逐条证据通过研究对象与判断维度校验。"
        : `AI 虽引用了 ${uniqueReferences.length} 条证据，但只有 ${supportedReferences.length} 条同时匹配研究对象与判断维度，少于要求的 ${minimumReferences} 条。`,
  };
}

function familyLabel(value) {
  const labels = {
    social_service: "农业社会化服务",
    productivity: "生产率或效率",
    income: "收入效应",
    transaction_cost: "交易成本",
    digital: "数字化",
    green_resilience: "绿色与韧性",
    risk: "风险",
    adoption: "技术采纳",
    service_model: "服务模式",
    governance: "制度治理",
    smallholder: "农户类型",
    spatial: "空间效应",
  };
  return labels[value] || value;
}

function contextTokens(value) {
  const text = clean(value, 300).replace(/文献共识|证据边界|相关研究|解释作用|方法证据|指标作用|理论|机制|方法|研究|影响|作用|发展/g, " ");
  const phrases = Array.from(text.matchAll(/[\u4e00-\u9fa5]{2,10}/g)).map((match) => match[0]);
  const english = Array.from(text.toLowerCase().matchAll(/[a-z][a-z-]{3,}/g)).map((match) => match[0]);
  return Array.from(new Set([...phrases, ...english])).filter((item) => item.length >= 2).slice(0, 8);
}
