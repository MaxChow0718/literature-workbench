import { cleanExtractedText, isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";
import { assessKnowledgeNodeQuality, suggestedKnowledgeNodeTitle, suggestedKnowledgeNodeType } from "@/lib/knowledge-node-quality.mjs";

export type KnowledgeCandidate = {
  title: string;
  type: string;
  reason: string;
  confidence: number;
};

const domainPatterns: Array<{ pattern: RegExp; title: string; type: string; reason: string; confidence: number }> = [
  { pattern: /农业技术推广体系|农技推广体系|agricultural technology extension system/i, title: "农业技术推广体系", type: "topic", reason: "来自文献主题中的农业技术推广体系线索。", confidence: 0.86 },
  { pattern: /农业技术推广|agricultural extension/i, title: "农业技术推广", type: "concept", reason: "文献反复出现农业技术推广相关概念。", confidence: 0.78 },
  { pattern: /公共农业推广|public agricultural extension/i, title: "公共农业推广服务", type: "concept", reason: "文献涉及公共农业推广服务供给。", confidence: 0.8 },
  { pattern: /包容性公共农业推广|inclusive public agricultural extension/i, title: "包容性公共农业推广服务", type: "concept", reason: "文献涉及包容性公共农业推广服务。", confidence: 0.84 },
  { pattern: /农业社会化服务|农业生产社会化服务|农业生产托管/i, title: "农业社会化服务", type: "topic", reason: "文献涉及小农户衔接现代农业的服务体系。", confidence: 0.86 },
  { pattern: /数字乡村/i, title: "数字乡村", type: "topic", reason: "文献围绕数字乡村发展展开。", confidence: 0.84 },
  { pattern: /农民数字素养|digital literacy/i, title: "农民数字素养", type: "variable", reason: "文献出现可作为核心变量的农民数字素养。", confidence: 0.84 },
  { pattern: /农民增收|农民收入|farmer income|farmers'? income/i, title: "农民增收", type: "topic", reason: "文献围绕农民收入增长问题展开。", confidence: 0.82 },
  { pattern: /要素配置|生产要素配置|要素错配|生产要素错配/i, title: "生产要素配置", type: "concept", reason: "文献讨论农民增收中的生产要素配置或错配问题。", confidence: 0.82 },
  { pattern: /土地要素|劳动力要素|资本要素|要素流动/i, title: "城乡要素流动", type: "concept", reason: "文献涉及城乡要素流动、要素报酬或资源重新配置。", confidence: 0.78 },
  { pattern: /乡村振兴/i, title: "乡村振兴", type: "topic", reason: "文献与乡村振兴战略相关。", confidence: 0.78 },
  { pattern: /农业现代化/i, title: "农业现代化", type: "topic", reason: "文献涉及农业现代化过程。", confidence: 0.78 },
  { pattern: /智慧农业|智能农业|AI赋能智慧农业|AI 赋能智慧农业/i, title: "智慧农业", type: "topic", reason: "文献围绕智慧农业或智能农业发展展开。", confidence: 0.84 },
  { pattern: /农业高质量发展|高质量发展/i, title: "农业高质量发展", type: "topic", reason: "文献讨论农业高质量发展的条件、路径或约束。", confidence: 0.78 },
  { pattern: /高素质农民|新农人/i, title: "高素质农民培育", type: "topic", reason: "文献讨论高素质农民或新农人培育。", confidence: 0.78 },
  { pattern: /新质生产力/i, title: "新质生产力", type: "concept", reason: "文献涉及新质生产力概念。", confidence: 0.74 },
  { pattern: /高铁开通|high-speed rail/i, title: "高铁开通", type: "topic", reason: "文献以高铁开通作为研究情境或政策冲击。", confidence: 0.78 },
  { pattern: /高铁开通.*农民收入|农民收入.*高铁开通|高铁.*农民增收/i, title: "高铁开通与农民收入", type: "finding", reason: "文献将高铁开通与农民收入变化关联起来。", confidence: 0.82 },
  { pattern: /风险偏好|共担风险|risk preference|risk sharing/i, title: "农民风险偏好", type: "variable", reason: "文献涉及农民风险偏好或风险共担。", confidence: 0.8 },
  { pattern: /风险共担|共担风险/i, title: "风险共担机制", type: "concept", reason: "文献涉及农户风险共担或风险分担机制。", confidence: 0.78 },
  { pattern: /数字经济|digital economy/i, title: "数字经济", type: "topic", reason: "文献涉及数字经济对经济社会过程的影响。", confidence: 0.82 },
  { pattern: /知识溢出|knowledge spillover/i, title: "知识溢出", type: "concept", reason: "文献涉及知识溢出机制。", confidence: 0.84 },
  { pattern: /知识传播|knowledge diffusion/i, title: "知识传播机制", type: "concept", reason: "文献涉及知识传播或扩散机制。", confidence: 0.78 },
  { pattern: /rural innovation|农村创新|乡村创新/i, title: "农村创新", type: "topic", reason: "文献涉及农村创新或乡村创新。", confidence: 0.78 },
  { pattern: /人工智能|artificial intelligence/i, title: "人工智能", type: "topic", reason: "文献涉及人工智能对生产关系或劳动关系的影响。", confidence: 0.78 },
  { pattern: /AI技术|人工智能技术|智能装备|物联网|大数据/i, title: "数字技术赋能农业", type: "concept", reason: "文献涉及 AI、物联网、大数据或智能装备对农业发展的赋能。", confidence: 0.8 },
  { pattern: /劳动关系|labor relations?/i, title: "劳动关系转型", type: "topic", reason: "文献讨论劳动关系变化。", confidence: 0.78 },
  { pattern: /交易成本|transaction cost/i, title: "交易成本理论", type: "theory", reason: "文献涉及交易成本理论或交易成本解释。", confidence: 0.84 },
  { pattern: /空间溢出|spatial spillover/i, title: "空间溢出理论", type: "theory", reason: "文献涉及空间溢出机制。", confidence: 0.82 },
  { pattern: /资源基础|resource[-\s]?based/i, title: "资源基础理论", type: "theory", reason: "文献涉及资源基础理论。", confidence: 0.78 },
  { pattern: /创新扩散|innovation diffusion/i, title: "创新扩散理论", type: "theory", reason: "文献涉及创新扩散理论。", confidence: 0.78 },
  { pattern: /固定效应|fixed effects?/i, title: "固定效应模型", type: "method", reason: "文献使用或讨论固定效应模型。", confidence: 0.76 },
  { pattern: /双重差分|\bDID\b|difference[-\s]?in[-\s]?differences/i, title: "双重差分 DID", type: "method", reason: "文献使用或讨论双重差分方法。", confidence: 0.78 },
  { pattern: /面板数据|panel data/i, title: "面板数据分析", type: "method", reason: "文献使用面板数据。", confidence: 0.74 },
  { pattern: /问卷|调查数据|survey|questionnaire/i, title: "问卷/调查研究", type: "method", reason: "文献使用问卷、抽样调查或调查数据。", confidence: 0.74 },
  { pattern: /机制分析|理论机制|作用机制|机理研究/i, title: "机制分析", type: "method", reason: "文献围绕作用机制或理论机理展开分析。", confidence: 0.72 },
  { pattern: /路径研究|实现路径|优化路径|对策建议|策应/i, title: "路径与对策分析", type: "method", reason: "文献提出路径、对策或政策建议。", confidence: 0.72 },
  { pattern: /结构方程|SEM|structural equation/i, title: "结构方程模型", type: "method", reason: "文献使用结构方程模型。", confidence: 0.76 },
  { pattern: /\bDEA\b|数据包络|data envelopment/i, title: "DEA 效率分析", type: "method", reason: "文献使用 DEA 效率分析。", confidence: 0.76 },
];

const badTitlePatterns = [
  /大学|学院|研究所|研究中心|实验室|课题组|作者简介|通讯作者|基金项目/,
  /学报|电子政务|经济纵横|管理世界|中国农村经济|Study\s*&\s*Exploration|Journal\s+homepage|ScienceDirect/i,
  /第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.?\s*\d+|No\.?\s*\d+|ISSN|CN\s*\d+/i,
  /摘要|关键词|中图分类号|文献标识码|文章编号|参考文献|References|Abstract|Keywords/i,
  /指标分组|指标体系|根据变量线索生成|根据标题\/摘要生成|未识别|待识别|文本质量不足/,
  /要致富|先修路|近年来|党的.*报告|当前|随着|本文|文章以|研究发现|结果表明/,
  /Fafchamps|变量[,，]而是|missing data points|included in this/i,
  /https?\s*[:/]|htt\s*p\s*s?\s*\/+|www\.|\/\/|\.(?:com|net|org|cn)\b/i,
  /survey\s+of\s+[^。；;]{18,}/i,
  /\b(?:journal|homepage|download|online|available|copyright|accepted|received|revised)\b/i,
  /\b(?:university|college|school|institute|academy|cooperative)\s+(?:of|in|at|for)\b/i,
  /^(指标|变量|方法|理论|研究主题|路径分析|理论分析|Study\s*&\s*Exploration)$/i,
];

const canonicalTitleRules: Array<{ pattern: RegExp; title: string; type?: string }> = [
  { pattern: /AI赋能智慧农业.*高质量发展|AI赋能智慧农业高质量发展研究/i, title: "智慧农业", type: "topic" },
  { pattern: /农业技术推广体系.*(困境|策应|改革|回复|Reply|Get-rid)/i, title: "农业技术推广体系", type: "topic" },
  { pattern: /农民的风险和共担风险偏好研究|共担风险偏好研究/i, title: "农民风险偏好", type: "variable" },
  { pattern: /农民增收入|农民增收问题/i, title: "农民增收", type: "topic" },
  { pattern: /数据来源[:：]?.*国家统计局|国家统计局官网数据/i, title: "国家统计局数据", type: "data" },
  { pattern: /sample survey of agricultural extension system/i, title: "农业技术推广抽样调查", type: "data" },
];

export function collectKnowledgeNodeCandidates(input: { text?: string | null; title?: string | null; keywords?: string | null }) {
  const source = [input.title, input.keywords, input.text].filter(Boolean).join("\n");
  const text = cleanExtractedText(source);
  const candidates = new Map<string, KnowledgeCandidate>();

  for (const item of domainPatterns) {
    if (!item.pattern.test(text)) continue;
    addCandidate(candidates, {
      title: item.title,
      type: item.type,
      reason: item.reason,
      confidence: item.confidence,
    });
  }

  const titleTopic = candidates.size === 0 ? inferTopicFromTitle(input.title) : null;
  if (titleTopic) addCandidate(candidates, titleTopic);

  return [...candidates.values()]
    .filter((candidate) => isUsefulKnowledgeNodeTitle(candidate.title, candidate.type))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 10);
}

export function inferTopicFromTitle(title?: string | null): KnowledgeCandidate | null {
  const cleaned = normalizeKnowledgeTitle(title);
  if (!cleaned || !isUsefulKnowledgeNodeTitle(cleaned, "topic")) return null;
  if (cleaned.length > 34 && !/[：:——-]/.test(cleaned)) return null;

  const concise = cleaned
    .replace(/[：:].*$/, "")
    .replace(/[——-](基于|来自|兼论|以|来自).*$/, "")
    .replace(/_.*$/, "")
    .trim();

  if (!isUsefulKnowledgeNodeTitle(concise, "topic")) return null;
  return {
    title: concise,
    type: "topic",
    reason: "根据文献标题提炼出的研究主题候选。",
    confidence: 0.62,
  };
}

export function normalizeKnowledgeTitle(value?: string | null) {
  const cleaned = safeCleanValue(value, "", 80)
    .replace(/\s+/g, " ")
    .replace(/^[\d\s.,;:：()[\]【】]+/, "")
    .replace(/[\s.,;:：]+$/, "")
    .trim();
  return cleaned || "";
}

export function isUsefulKnowledgeNodeTitle(value?: string | null, type = "") {
  const title = normalizeKnowledgeTitle(value);
  if (!title || isLikelyMojibake(title)) return false;
  if (title.length < 2 || title.length > 60) return false;
  if (badTitlePatterns.some((pattern) => pattern.test(title))) return false;
  if (/(?:[A-Za-z]\s+){5,}[A-Za-z]/.test(title)) return false;

  const compact = title.replace(/\s/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const chineseChars = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const englishWordCount = title.match(/[A-Za-z]{2,}/g)?.length ?? 0;
  if (digits / Math.max(compact.length, 1) > 0.24) return false;
  if (letters < 2) return false;
  if (englishWordCount >= 5 && chineseChars < 2 && !looksLikeAcceptedEnglishKnowledgeTerm(title)) return false;
  if (type === "data" && englishWordCount >= 4 && chineseChars < 2 && !looksLikeAcceptedDataNode(title)) return false;

  if (type === "variable" && /^(指标|变量|核心变量)$/.test(title)) return false;
  if (type === "topic" && /^(研究|论文|文章|综述|分析)$/.test(title)) return false;
  if (type === "finding" && title.length > 34) return false;

  const semanticQuality = assessKnowledgeNodeQuality({ title, type });
  if (!semanticQuality.displayable || !semanticQuality.typeMatched || !semanticQuality.titleNormalized) return false;

  return true;
}

function looksLikeAcceptedEnglishKnowledgeTerm(title: string) {
  return /high-speed rail|digital economy|knowledge spillover|knowledge diffusion|risk preference|transaction cost|fixed effects?|panel data|difference[-\s]?in[-\s]?differences|structural equation|data envelopment|artificial intelligence|climate change|green total factor productivity|agricultural extension/i.test(title);
}

function looksLikeAcceptedDataNode(title: string) {
  return /\b(?:survey data|questionnaire|panel data|statistical yearbook|field survey|CFPS|CHFS|CHARLS|CGSS|CLDS)\b/i.test(title);
}

export function canonicalizeKnowledgeCandidate(candidate: KnowledgeCandidate): KnowledgeCandidate | null {
  const title = normalizeKnowledgeTitle(candidate.title);
  if (!title || isLikelyMojibake(title)) return null;
  if (candidate.type === "data" && /^问卷(?:[\/、])?调查数据$/.test(title)) {
    return { ...candidate, title: "问卷调查数据", type: "data" };
  }
  const rule = canonicalTitleRules.find((item) => item.pattern.test(title));
  if (rule) return { ...candidate, title: rule.title, type: rule.type || candidate.type };
  return { ...candidate, title: suggestedKnowledgeNodeTitle(title), type: suggestedKnowledgeNodeType(title, candidate.type) };
}

function addCandidate(map: Map<string, KnowledgeCandidate>, candidate: KnowledgeCandidate) {
  const canonical = canonicalizeKnowledgeCandidate(candidate);
  if (!canonical || !isUsefulKnowledgeNodeTitle(canonical.title, canonical.type)) return;
  const key = `${canonical.type}:${canonical.title}`;
  const existing = map.get(key);
  if (!existing || existing.confidence < candidate.confidence) {
    map.set(key, canonical);
  }
}
