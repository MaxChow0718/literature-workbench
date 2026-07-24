const POLICY_RECOMMENDATION = /建议|应当|应进一步|需要|需进一步|可通过|有必要|加强|完善|健全|优化|加大|推进|推动|政策措施|政策建议|对策|相关部门|政府应|\b(?:policy|policies) should\b|\b(?:should|could|need to|recommend(?:s|ed)?)\b/i;
const RESEARCH_GAP = /研究不足|研究局限|研究空白|尚未研究|尚未关注|尚不清楚|鲜有研究|研究鲜有|较少研究|研究较少|缺乏研究|研究缺乏|缺少研究|研究缺少|未来研究|有待进一步研究|仍需进一步研究|little is known|remain(?:s)? unclear|future research|further research|research gap|limitation|no stud(?:y|ies)|few stud(?:y|ies)|lack of research/i;

export function isGenericEvidenceClaimTitle(value) {
  const text = String(value || "").replace(/\s+/g, "").trim();
  return (
    !text ||
    /(?:的)?(?:候选判断|候选观点|待确认判断|待确认观点)$/.test(text) ||
    /^(?:该主题|待命名主题|相关主题)(?:的)?(?:研究发现|作用|影响|机制)$/.test(text)
  );
}

export function classifyEvidenceWritingUse(value, originalText = "") {
  const label = String(value || "").replace(/\s+/g, "").trim();
  const evidence = String(originalText || "").replace(/\s+/g, " ").trim();

  // 先识别明确的研究不足；普通政策或实践建议则属于结果讨论。
  if (RESEARCH_GAP.test(evidence)) return "研究不足";
  if (POLICY_RECOMMENDATION.test(evidence)) return "结果讨论";
  if (/不足|局限|未来|空白/.test(label)) return "研究不足";
  if (/引言/.test(label)) return "引言";
  if (/理论|机制/.test(label) || /机制|作用路径|影响路径|传导|理论|mechanism/i.test(evidence)) return "理论机制";
  if (/方法|数据/.test(label) || /方法|模型|数据|样本|回归|DID|PSM|panel|regression/i.test(evidence)) return "方法说明";
  if (/结果|讨论|结论/.test(label) || /结论|发现|结果|表明|显示|指出|finding|result|show|indicate/i.test(evidence)) return "结果讨论";
  return "文献综述";
}
