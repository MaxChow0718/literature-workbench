import { assessTextQuality, cleanExtractedText, extractMetadataFromText, isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";
import { collectKnowledgeNodeCandidates } from "@/lib/knowledge-extraction";
import { abstractResearchTopicFromTitle, normalizeResearchObjectCandidate } from "@/lib/academic-topic.mjs";

export type PaperInsightInput = {
  title?: string | null;
  abstract?: string | null;
  keywords?: string | null;
  text?: string | null;
};

export type PaperInsights = {
  researchTopic: string;
  researchObject: string;
  researchRegion: string;
  dataSources: string;
  researchMethods: string;
  theoreticalBases: string;
  coreVariables: string;
  researchHypotheses: string;
  mainArguments: string;
  secondaryArguments: string;
  mainFindings: string;
  academicContribution: string;
  researchGaps: string;
  futureDirections: string;
  innovations: string;
  limitations: string;
  quotableStatements: string;
  relevanceToUser: string;
  qualityLabel: string;
  conclusionSource: string;
  reviewReminder: string;
};

export const PENDING_REVIEW = "待人工确认";
export const UNRELIABLE_FINDING = "未可靠识别：未在摘要、结果或结论段落中找到明确发现。";

const METHOD_RULES: Array<[RegExp, string]> = [
  [/green total factor productivity|GTFP|绿色全要素生产率|SBM|Malmquist/i, "绿色全要素生产率测度"],
  [/conceptual framework|welfare economics context|public goods character|extension modalities|framework outlining/i, "概念框架分析"],
  [/political economy implications|policy environment|administrative and design deficiencies|accountability|incentive structures?/i, "制度与政策分析"],
  [/reviews? the empirical literature|evaluative work|empirical literature on/i, "文献综述"],
  [/risk game|field experiment|field survey|风险游戏|共担游戏|共担风险|实地调查|田野调查/i, "风险游戏实验/实地调查"],
  [/questionnaire|sample survey|\bsurvey\b|问卷|调查问卷|调查数据/i, "问卷/调查研究"],
  [/difference[-\s]?in[-\s]?differences|\bDID\b|双重差分/i, "双重差分 DID"],
  [/fixed effects?|固定效应/i, "固定效应模型"],
  [/panel data|面板数据/i, "面板数据分析"],
  [/spatial durbin|spatial econom|空间计量|空间杜宾/i, "空间计量模型"],
  [/structural equation|\bSEM\b|结构方程/i, "结构方程模型"],
  [/\bDEA\b|data envelopment|数据包络/i, "DEA 效率分析"],
  [/propensity score|PSM|倾向得分/i, "倾向得分匹配 PSM"],
  [/instrumental variable|\bIV\b|工具变量/i, "工具变量法"],
  [/regression discontinuity|\bRDD\b|断点回归/i, "断点回归 RDD"],
  [/case study|案例研究/i, "案例研究"],
  [/interview|访谈/i, "访谈研究"],
  [/questionnaire|survey|问卷|调查数据/i, "问卷/调查研究"],
  [/systematic review|meta[-\s]?analysis|系统综述|元分析/i, "系统综述/元分析"],
  [/理论机制|机理研究|机制研究|作用机制/i, "机制分析"],
  [/路径研究|实现路径|优化路径|提升路径/i, "路径分析"],
  [/政策建议|策应|对策|困境|问题研究/i, "规范分析/政策分析"],
  [/高质量发展研究|赋能.*发展|驱动.*发展/i, "理论分析"],
];

const THEORY_RULES: Array<[RegExp, string]> = [
  [/climate change|extreme weather|temperature|precipitation|气候变化|极端天气/i, "气候变化影响机制"],
  [/green total factor productivity|GTFP|绿色全要素生产率|绿色发展/i, "农业绿色发展理论"],
  [/public goods?|market imperfections?|excludability|rivalry/i, "公共品理论"],
  [/demand for information|information disequilibria|information[-\s]?intensive|information inputs?/i, "信息经济学"],
  [/incentive structures?|accountability|political economy|administrative and design deficiencies/i, "制度激励理论"],
  [/transaction cost|交易成本/i, "交易成本理论"],
  [/spatial spillover|空间溢出/i, "空间溢出理论"],
  [/knowledge spillover|知识溢出/i, "知识溢出理论"],
  [/resource[-\s]?based|资源基础/i, "资源基础理论"],
  [/innovation diffusion|创新扩散/i, "创新扩散理论"],
  [/agglomeration|产业集聚/i, "产业集聚理论"],
  [/human capital|人力资本/i, "人力资本理论"],
  [/social capital|社会资本/i, "社会资本理论"],
  [/risk preference|风险偏好/i, "风险偏好理论"],
];

const OBJECT_RULES: Array<[RegExp, string]> = [
  [/farmers?|农民|农户/i, "农民/农户"],
  [/rural households?|农村家庭/i, "农村家庭"],
  [/villages?|乡村|村庄/i, "乡村/村庄"],
  [/firms?|enterprises?|企业/i, "企业"],
  [/students?|高校|大学生/i, "高校学生"],
  [/local governments?|地方政府/i, "地方政府"],
];

const REGION_RULES: Array<[RegExp, string]> = [
  [/China|Chinese|中国/i, "中国"],
  [/rural China|中国农村|农村地区/i, "中国农村地区"],
  [/western China|西部地区|西部/i, "中国西部地区"],
  [/county|counties|县域|县级/i, "县域"],
  [/province|provincial|省级|省份/i, "省级地区"],
];

const DATA_RULES: Array<[RegExp, string]> = [
  [/temperature|precipitation|extreme weather|meteorological|climate data|气温|降水|极端天气|气象数据/i, "气候与气象数据"],
  [/empirical literature|extension modalities|case studies?|evaluative work|policy environment/i, "既有实证文献与政策案例材料"],
  [/CFPS|中国家庭追踪调查/i, "中国家庭追踪调查 CFPS"],
  [/CHARLS|中国健康与养老追踪调查/i, "中国健康与养老追踪调查 CHARLS"],
  [/CHFS|中国家庭金融调查/i, "中国家庭金融调查 CHFS"],
  [/CGSS|中国综合社会调查/i, "中国综合社会调查 CGSS"],
  [/风险游戏|共担风险|实地调查|田野调查|field survey|field experiment|risk game/i, "风险游戏实验与实地调查数据"],
  [/panel data|面板数据/i, "面板数据"],
  [/survey data|questionnaire|问卷|调查数据/i, "问卷/调查数据"],
  [/statistical yearbook|统计年鉴/i, "统计年鉴"],
  [/county-level|县域数据|县级数据/i, "县域数据"],
];

const FINDING_MARKERS =
  /研究发现|结果表明|结果显示|实证结果|回归结果|本文发现|本文表明|结论表明|进一步发现|结果说明|结果证明|研究表明|研究显示|揭示|验证了|证实|显著|促进|抑制|提高|降低|增加|减少|正向|负向|制约|阻碍|限制|改善|优化|存在.{0,18}问题|finds?|found|results?\s+(show|suggest|indicate)|we\s+find|evidence\s+(shows|suggests|indicates)|shows?\s+that|suggests?\s+that|indicates?\s+that|demonstrates?|reveals?|concludes?|highlights?|significant|positive|negative|increase|decrease|promotes?|reduces?|improves?|efficiency\s+gains?|can play an important role|effectiveness is limited|inadequately funded|limited by many administrative and design deficiencies|remain publicly funded/i;

const STRONG_FINDING_MARKERS =
  /研究发现|结果表明|结果显示|实证结果|回归结果|本文发现|本文表明|结论表明|进一步发现|结果说明|结果证明|研究表明|研究显示|揭示|验证了|证实|finds?|found|results?\s+(show|suggest|indicate)|we\s+find|evidence\s+(shows|suggests|indicates)|shows?\s+that|suggests?\s+that|indicates?\s+that|demonstrates?|reveals?|concludes?|highlights?/i;

const IMPLICATION_MARKERS = /因此|由此|综上|可见|应当|需要|建议|政策启示|启示|therefore|thus|consequently|should|suggests? that/i;

const BAD_LINE_PATTERNS = [
  /^DOI\s*[:：]?|^ＤＯＩ\s*[:：]?/i,
  /^10\.\d{4,9}\//i,
  /^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i,
  /摘\s*要|关键词|Abstract\s*[:：]|Keywords\s*[:：]/i,
  /电子政务|经济纵横|管理世界|学报|研究与探索|Study\s*&\s*Exploration|E-GOVERNMENT|Journal homepage|ScienceDirect|Global Food Security/i,
  /第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.?\s*\d+|No\.?\s*\d+|ISSN|CN\s*\d+/i,
  /作者简介|基金项目|通讯作者|中图分类号|文献标识码|文章编号/i,
  /References|参考文献|参考资料/i,
];

const BAD_SENTENCE_PATTERNS = [
  /^[（(]?[一二三四五六七八九十]+[）)、.．]\s*/,
  /^[（(]?\d{4}[）)]?[,，、;；)]/,
  /^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i,
  /^Literature gaps\b|Thus far,\s+the research findings have concentrated/i,
  /^[),，。；;、]\s*/,
  /^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/,
  /感谢[^。！？]{0,160}(问卷|访谈|数据|收集|帮助|贡献)/,
  /\[\s*\d+\s*\]/,
  /[［\[]\s*[JDM]\s*(\/\s*OL)?\s*[\]］]/i,
  /[［\[]\s*[ＪＤＭ]\s*(\/\s*ＯＬ)?\s*[\]］]/i,
  /DOI|ＤＯＩ/i,
  /基金|课题|项目|作者简介|通讯作者/,
  /\[\s*[\p{N}]+\s*\]/u,
  /get-rid-of|reply of/i,
  /^党的.*报告指出/,
  /^[“”"']?要致富[，,]?先修路/,
  /^近年来[，,].*(中国政府|我国|随着|基础设施)/,
  /^近年来[，,]/,
  /^随着/,
  /^在.*背景下/,
  /^本文以.*为例/,
  /^摘\s*要\s*[:：]/,
  /^Abstract\s*[:：]/i,
];

const HEADING_PATTERNS: Record<string, RegExp> = {
  abstract: /^(abstract|摘要)$/i,
  introduction: /^((\d+|[一二三四五六七八九十]+)[.、\s]*)?(introduction|引\s*言|绪\s*论)$/i,
  method: /^((\d+|[一二三四五六七八九十]+)[.、\s]*)?(methods?|methodology|data and methods?|model|模型设定|研究设计|研究方法|变量与数据|数据来源)$/i,
  result: /^((\d+|[一二三四五六七八九十]+)[.、\s]*)?(results?|findings?|empirical results?|结果|研究结果|实证结果|实证分析|结果分析)$/i,
  discussion: /^((\d+|[一二三四五六七八九十]+)[.、\s]*)?(discussion|讨论)$/i,
  conclusion: /^((\d+|[一二三四五六七八九十]+)[.、\s]*)?(conclusions?|discussion and conclusion|结\s*论|研究结\s*论|结\s*论与建议|结\s*论与启示|讨论与结\s*论|结语|结束语)$/i,
};

export function derivePaperInsights(input: PaperInsightInput): PaperInsights {
  const metadata = input.abstract ? null : extractMetadataFromText(input.text);
  const title = safeCleanValue(input.title || metadata?.title, "", 220);
  const abstract = prepareAnalysisText(input.abstract || metadata?.abstract || "");
  const keywords = input.keywords || metadata?.keywords;
  const text = prepareAnalysisText([abstract, input.text].filter(Boolean).join("\n"));
  const detectionText = [title, keywords, abstract, text].filter(Boolean).join("\n");
  const quality = assessTextQuality(text || abstract || title);
  const usable = quality.usable || abstract.length >= 120;
  const candidates = collectKnowledgeNodeCandidates({ title, keywords, text });
  const sections = extractAcademicSections(text);
  const methods = unique([...detectByRules(detectionText, METHOD_RULES), ...detectByRules(sections.method, METHOD_RULES)]);
  const theories = unique([
    ...detectByRules(detectionText, THEORY_RULES),
    ...candidates.filter((item) => item.type === "theory").map((item) => item.title),
  ]);
  const variables = unique(candidates.filter((item) => item.type === "variable").map((item) => item.title));
  const topics = unique(candidates.filter((item) => item.type === "topic").map((item) => item.title));
  const conclusion = usable ? extractMainFinding({ title, sections, abstract, text }) : null;
  const quotable = usable ? extractQuotableSentence({ title, sections, abstract, text }) : "";
  const hypotheses = usable ? extractHypotheses(text, title) : "";
  const mainArgument = usable ? extractMainArgument(text, conclusion?.sentence, title) : "";
  const secondaryArgument = usable ? extractSecondaryArguments(text, title) : "";
  const innovation = extractInnovation(text, title);
  const limitation = extractLimitation(text, title);
  const gap = extractResearchGap(text, title);
  const future = extractFutureDirection(text, title);
  const innovationJudgment = buildMentorInsightJudgment("innovations", innovation);
  const limitationJudgment = buildMentorInsightJudgment("limitations", limitation);
  const gapJudgment = buildMentorInsightJudgment("researchGaps", gap) || buildGapFromLimitation(limitation);
  const futureJudgment = buildMentorInsightJudgment("futureDirections", future);

  return {
    researchTopic: firstNonEmpty([conciseTitleTopic(title), domainTopicFromText(detectionText), topics[0], PENDING_REVIEW]),
    researchObject: firstNonEmpty([detectByRules(detectionText, OBJECT_RULES)[0], PENDING_REVIEW]),
    researchRegion: firstNonEmpty([detectByRules(detectionText, REGION_RULES)[0], PENDING_REVIEW]),
    dataSources: firstNonEmpty([detectByRules(detectionText, DATA_RULES)[0], extractDataSourcePhrase(text), PENDING_REVIEW]),
    researchMethods: methods.length ? methods.join("；") : PENDING_REVIEW,
    theoreticalBases: theories.length ? theories.join("；") : PENDING_REVIEW,
    coreVariables: variables.length ? variables.join("；") : PENDING_REVIEW,
    researchHypotheses: hypotheses || "待人工确认：未在假设、理论机制或研究设计部分稳定识别研究假设。",
    mainArguments: mainArgument || "待人工确认：请结合摘要、引言和结论确认作者的核心主张。",
    secondaryArguments: secondaryArgument || "待人工确认：请结合理论机制、方法和讨论部分确认次要观点。",
    mainFindings: conclusion?.sentence || UNRELIABLE_FINDING,
    academicContribution: innovationJudgment || "待人工确认：请结合引言、贡献段和结论判断学术贡献。",
    researchGaps: gapJudgment || "待人工确认：请结合文献综述、局限性和未来研究部分判断研究空白。",
    futureDirections: futureJudgment || "待人工确认：未在讨论、局限性或结论中稳定识别未来研究方向。",
    innovations: innovationJudgment || "待人工确认：请结合引言、贡献段和结论判断创新点。",
    limitations: limitationJudgment || "待人工确认：未在讨论或结论中稳定识别局限性。",
    quotableStatements: quotable || "待人工确认：暂未识别到适合直接摘录的稳定原文句。",
    relevanceToUser: buildRelevance(topics, theories, methods),
    qualityLabel: usable ? `可读（评分 ${quality.score.toFixed(2)}）` : quality.reason,
    conclusionSource: conclusion?.source || "未定位",
    reviewReminder: usable
      ? "矩阵为结构化阅读素材，结论字段优先来自摘要、结果或结论段，仍需人工核对原文。"
      : "文本质量不足，系统不会把乱码、页眉、DOI 或参考文献误写成结论。",
  };
}

function cleanChineseReliabilityOverride(text: string, field: string, title?: string | null) {
  const paperTitle = safeCleanValue(title, "", 160);
  if (field === "coreVariables" && /不以变量模型为中心|可不纳入正式矩阵/.test(text)) {
    return !/(影响|效应|因素|效率|生产率|全要素|回归|面板|DID|impact|effect|productivity|efficiency|factor)/i.test(`${paperTitle} ${text}`);
  }
  if (field === "coreVariables") {
    return (
      text.length >= 4 &&
      text.length <= 360 &&
      /(被解释变量|解释变量|核心解释变量|机制变量|调节变量|控制变量|变量|指标|GTFP|TFP|生产率|效率|收入|气候变化|极端天气)/i.test(text) &&
      !/(感谢|致谢|基金|资助|作者贡献|参考文献|通讯作者)/.test(text)
    );
  }
  if (field === "researchObject") {
    const object = normalizeResearchObjectCandidate(text);
    return Boolean(object) && /(中国|省级|区域|城市群|农业|农户|农民|企业|县域|乡村|样本|面板|地区|产业|生产率|全要素|家庭|合作社|政府)/.test(object);
  }
  if (field === "researchRegion") {
    return text.length <= 80 && /(中国|省|市|县|区域|地区|东部|中部|西部|东北|京津冀|长三角|珠三角|黄河|长江|China|Chinese|province|region)/i.test(text);
  }
  if (field === "theoreticalBases") {
    return text.length <= 220 && /(理论|机制|框架|模型|范式|DICE|一般均衡|交易成本|空间溢出|资源基础|社会资本|人力资本|创新扩散|产业集聚)/i.test(text);
  }
  if (field === "academicContribution" || field === "innovations") {
    return (
      text.length >= 12 &&
      text.length <= 520 &&
      /(贡献|创新|拓展|补充|弥补|丰富|首次|引入|构建|识别|验证|揭示|改进|提供.*证据|相较已有研究|区别于已有研究|同时考察)/.test(text) &&
      !/(感谢|致谢|基金|资助|作者贡献|参考文献|通讯作者|问卷设计|数据收集)/.test(text)
    );
  }
  if (field === "limitations") {
    return (
      text.length >= 12 &&
      text.length <= 520 &&
      /(局限|不足|限制|缺乏|未能|没有|样本|数据|测度|外推|内生性|识别|稳健性|机制|异质性|未来.*需要|仍需)/.test(text) &&
      !/(感谢|致谢|基金|资助|作者贡献|参考文献|通讯作者)/.test(text)
    );
  }
  if (field === "researchGaps") {
    return text.length >= 12 && text.length <= 520 && /(空白|不足|缺乏|忽视|较少|尚未|有待|现有研究|未来研究|进一步)/.test(text);
  }
  if (field === "futureDirections") {
    return text.length >= 12 && text.length <= 520 && /(未来|后续|进一步|可.*研究|需要.*检验|值得|可以从|有待|拓展)/.test(text);
  }
  return false;
}

export function isReliableInsight(value?: string | number | null, field = "general", title?: string | null) {
  const text = safeCleanValue(value, "", 320);
  if (!text || isLikelyMojibake(text)) return false;
  if (/^(待人工确认|未可靠识别|未识别|unknown|n\.d\.)/i.test(text)) return false;
  if (field === "doi") return /^10\.\d{4,9}\//i.test(text);
  if (field === "journal") return text.length >= 2 && text.length <= 160 && !tooNumeric(text) && !/基金|项目|资助|课题|编号|作者简介|通讯作者/.test(text);
  if (BAD_LINE_PATTERNS.some((pattern) => pattern.test(text))) return false;
  if (BAD_SENTENCE_PATTERNS.some((pattern) => pattern.test(text))) return false;
  if (tooNumeric(text)) return false;
  if (field === "coreVariables" && /不以变量模型为中心|可不纳入正式矩阵/.test(text)) {
    return cleanChineseReliabilityOverride(text, field, title);
  }
  if (cleanChineseReliabilityOverride(text, field, title)) return true;
  if (field === "researchTopic") {
    return (
      text.length >= 2 &&
      text.length <= 80 &&
      !looksLikeBackgroundSentence(text) &&
      !looksLikeInstitutionOrFunding(text) &&
      !/[\p{N}]/u.test(text) &&
      !/^(指标|变量|方法|理论|摘要|关键词|数据来源|未命名文献)$/i.test(text) &&
      !/get-rid-of|reply of|Study\s*&\s*Exploration|Ｓｔｕｄｙ|Sample Literature Workbench Paper/i.test(text)
    );
  }
  if (field === "researchObject") {
    return text.length >= 2 && text.length <= 18 && !looksLikeInstitutionOrFunding(text) && isControlledObjectLabel(text);
  }
  if (field === "researchRegion") {
    return (
      text.length >= 2 &&
      text.length <= 18 &&
      !looksLikeInstitutionOrFunding(text) &&
      !/\d{4,}/.test(text) &&
      !/装备|产业|政策|理论|市场|技术|机制|金融|平台|服务|数据|模型|现代|中国式/.test(text) &&
      /(中国|农村|乡村|地区|省|市|县|县域|东部|中部|西部|东北|China|Chinese|rural|urban|county|province|region)/i.test(text)
    );
  }
  if (field === "dataSources") {
    return text.length >= 4 && text.length <= 140 && !looksLikeInstitutionOrFunding(text) && !/^(数据来源|数据来源及其处理|调查研|样本|数据)$/i.test(text);
  }
  if (field === "coreVariables") {
    return text.length >= 2 && text.length <= 80 && !looksLikeInstitutionOrFunding(text) && !/^(指标|变量|核心变量|指标体系)/.test(text);
  }
  if (field === "theoreticalBases") {
    return /理论|机制|transaction cost|spillover|resource|diffusion|agglomeration|human capital|social capital/i.test(text);
  }
  if (field === "researchMethods") {
    return /模型|分析|回归|数据|机制|机理|路径|政策|规范|综述|DID|PSM|DEA|SEM|IV|RDD|fixed effects?|panel|survey|interview|case study|regression/i.test(text);
  }
  if (field === "innovations") {
    return text.length <= 220 && !looksLikeAcknowledgementOrCitation(text) && hasExplicitInnovationInsight(text);
  }
  if (field === "limitations") {
    return text.length <= 260 && !looksLikeAcknowledgementOrCitation(text) && hasExplicitLimitationInsight(text);
  }
  if (field === "mainFindings") {
    if (text.length < 18) return false;
    if (looksLikeBackgroundSentence(text)) return false;
    if (looksLikeAimOrMethodSentence(text)) return false;
    if (looksLikeSameTitle(text, title)) return false;
    if (/^DOI|^10\.|期刊|第\d+期|总第\d+期/i.test(text)) return false;
    return hasFindingSignal(text);
  }
  if (field === "quotableStatements") {
    return text.length >= 18 && text.length <= 260 && hasFindingSignal(text);
  }
  if (field === "researchHypotheses") {
    return text.length >= 8 && text.length <= 420 && /(假设|假说|预期|认为|hypothes|H\d|expect|predict)/i.test(text);
  }
  if (field === "mainArguments" || field === "secondaryArguments") {
    return text.length >= 12 && text.length <= 700 && !looksLikeBackgroundSentence(text) && !looksLikeAimOrMethodSentence(text);
  }
  if (field === "academicContribution") {
    return text.length >= 12 && text.length <= 700 && hasExplicitInnovationInsight(text);
  }
  if (field === "researchGaps") {
    return text.length >= 12 && text.length <= 700 && /(空白|不足|较少|缺乏|尚未|局限|gap|underexplored|little is known|limitation)/i.test(text);
  }
  if (field === "futureDirections") {
    return text.length >= 8 && text.length <= 700 && /(未来|进一步|后续|展望|future|further|next step)/i.test(text);
  }
  return true;
}

export function prepareAnalysisText(raw?: string | null) {
  const cleaned = cleanExtractedText(raw)
    .replace(/\u3000/g, " ")
    .replace(/([A-Za-z])- ?\n ?([A-Za-z])/g, "$1$2");
  const lines = cleaned.split("\n");
  const output: string[] = [];

  for (const line of lines) {
    const normalized = line
      .replace(/\s+/g, " ")
      .replace(/^摘\s*要\s*[:：]\s*/i, "")
      .replace(/^Abstract\s*[:：]\s*/i, "")
      .trim();
    if (!normalized) continue;
    if (isBadAnalysisLine(normalized)) continue;
    output.push(normalized);
  }

  const referencesAt = output.findIndex((line) => /^(references|参考文献)$/i.test(line));
  return (referencesAt >= 0 ? output.slice(0, referencesAt) : output).join("\n").trim();
}

function extractAcademicSections(text: string) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const headingIndexes = lines
    .map((line, index) => {
      const kind = headingKind(line);
      return kind ? { kind, index } : null;
    })
    .filter(Boolean) as Array<{ kind: string; index: number }>;

  const sections: Record<string, string> = {
    abstract: "",
    introduction: "",
    method: "",
    result: "",
    discussion: "",
    conclusion: "",
  };

  for (let i = 0; i < headingIndexes.length; i += 1) {
    const current = headingIndexes[i];
    const next = headingIndexes[i + 1]?.index ?? lines.length;
    sections[current.kind] = lines.slice(current.index + 1, next).join("\n").trim();
  }

  if (!sections.abstract) sections.abstract = extractInlineSection(text, /(abstract|摘要)\s*[:：]?\s*/i, /(keywords?|关键词|引言|introduction)\s*[:：]?/i);
  if (!sections.conclusion) {
    sections.conclusion = extractInlineSection(
      text,
      /(conclusions?|结论与建议|结论与启示|研究结论|结论|结语|(?:[一二三四五六七八九十]+[、.．]\s*)?结束语)\s*[:：]?\s*/i,
      /(references|参考文献|appendix|附录)\s*[:：]?/i,
    );
  }
  return sections;
}

function extractMainFinding(input: { title: string; sections: Record<string, string>; abstract: string; text: string }) {
  const pools = [
    { source: "结论段", text: input.sections.conclusion },
    { source: "结果段", text: input.sections.result },
    { source: "摘要", text: input.abstract || input.sections.abstract },
    { source: "全文候选", text: input.text.slice(0, 12000) },
  ];
  const scored: Array<{ sentence: string; source: string; score: number }> = [];

  for (const pool of pools) {
    for (const sentence of splitAcademicSentences(pool.text)) {
      if (!isCandidateSentence(sentence, input.title)) continue;
      if (looksLikeAimOrMethodSentence(sentence)) continue;
      const hasStrongMarker = STRONG_FINDING_MARKERS.test(sentence);
      const hasMarker = hasFindingSignal(sentence);
      const hasImplication = IMPLICATION_MARKERS.test(sentence);
      if (!hasStrongMarker && !hasMarker && !hasImplication) continue;
      if (!hasStrongMarker && pool.source === "全文候选") continue;
      if (!hasStrongMarker && pool.source !== "结论段" && pool.source !== "结果段" && !hasMarker) continue;
      const markerScore = hasStrongMarker ? 4 : hasMarker ? 2 : 1;
      const sourceScore = pool.source === "结论段" ? 4 : pool.source === "结果段" ? 3 : pool.source === "摘要" ? 2 : 0;
      const lengthScore = sentence.length >= 35 && sentence.length <= 180 ? 1 : 0;
      scored.push({ sentence, source: pool.source, score: markerScore + sourceScore + lengthScore });
    }
  }

  const best = scored.sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 3) return null;
  return { sentence: trimSentence(best.sentence, 240), source: best.source };
}

function extractQuotableSentence(input: { title: string; sections: Record<string, string>; abstract: string; text: string }) {
  const source = [input.sections.conclusion, input.sections.result, input.abstract, input.sections.abstract, input.text.slice(0, 8000)].join("\n");
  return splitAcademicSentences(source).find((sentence) => isCandidateSentence(sentence, input.title) && hasFindingSignal(sentence)) || "";
}

function splitAcademicSentences(text?: string | null) {
  if (!text) return [];
  return text
    .replace(/\r/g, "\n")
    .replace(/\u3000/g, " ")
    .replace(/([A-Za-z])- ?\n ?([A-Za-z])/g, "$1$2")
    .replace(/(摘要|Abstract)\s*[:：]\s*/gi, "\n$1：")
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])(?=[A-Z])/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n")
    .split(/\n+/)
    .flatMap((sentence) => splitLongAcademicSentence(sentence))
    .map((sentence) =>
      sentence
        .replace(/\s+/g, " ")
        .replace(/^(摘要|Abstract)\s*[:：]\s*/i, "")
        .trim(),
    )
    .filter((sentence) => sentence.length >= 18 && sentence.length <= 360);
}

function splitLongAcademicSentence(sentence: string): string[] {
  const cleaned = sentence.replace(/\s+/g, " ").trim();
  const markerPrepared = cleaned.replace(/([^\n。！？；;])(?=(研究发现|结果表明|结果显示|研究表明|结论表明|认为|提出)[\u4e00-\u9fff])/g, "$1\n");
  if (markerPrepared !== cleaned) {
    const pieces = markerPrepared
      .split(/\n+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (pieces.length > 1) return pieces.flatMap((part) => (part.length > 360 ? splitLongAcademicSentence(part) : [part]));
  }
  if (cleaned.length <= 360) return [cleaned];
  const parts = cleaned
    .replace(/([，,；;])(?=\S)/g, "$1\n")
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if ((current + part).length > 260 && current.length >= 18) {
      chunks.push(current.trim());
      current = part;
    } else {
      current = `${current}${current ? " " : ""}${part}`;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length ? chunks : [cleaned.slice(0, 360)];
}

function isCandidateSentence(sentence: string, title?: string | null) {
  const cleaned = safeCleanValue(sentence, "", 360);
  if (!cleaned || isLikelyMojibake(cleaned)) return false;
  if (BAD_LINE_PATTERNS.some((pattern) => pattern.test(cleaned))) return false;
  if (BAD_SENTENCE_PATTERNS.some((pattern) => pattern.test(cleaned))) return false;
  if (looksLikeBackgroundSentence(cleaned)) return false;
  if (/^(摘要|关键词|引言|参考文献|Abstract|Keywords|References|Introduction)\b/i.test(cleaned)) return false;
  if (/^\d+\s*\([^)]{2,40}\)\s+/.test(cleaned)) return false;
  if (/^[a-z][a-z\s,;-]{12,}/.test(cleaned) && !STRONG_FINDING_MARKERS.test(cleaned)) return false;
  if (looksLikeChinese(title) && looksMostlyEnglish(cleaned)) return false;
  if (tooNumeric(cleaned)) return false;
  if (looksLikeSameTitle(cleaned, title)) return false;
  return true;
}

function detectByRules(text: string, rules: Array<[RegExp, string]>) {
  return unique(rules.filter(([pattern]) => pattern.test(text)).map(([, label]) => label));
}

function extractDataSourcePhrase(text: string) {
  const riskGame = text.match(/(?:风险游戏|共担风险|实地调查|田野调查|field survey|field experiment|risk game)[^。.;\n]{0,80}/i)?.[0];
  if (riskGame && isReliableInsight(riskGame, "dataSources")) return trimSentence(riskGame, 180);
  const match = text.match(/(?:数据来源|数据来自|样本来自|sample|dataset|survey|database)[^。.;\n]{0,100}/i)?.[0];
  return match && isReliableInsight(match, "dataSources") ? trimSentence(match, 180) : "";
}

function extractInnovation(text: string, title?: string | null) {
  const sentence = splitAcademicSentences(text).find(
    (item) => hasExplicitInnovationInsight(item) && !looksLikeDataCollectionOrAuthorCredit(item) && isCandidateSentence(item, title),
  );
  return sentence ? trimSentence(sentence, 220) : "";
}

function extractLimitation(text: string, title?: string | null) {
  const sentence = splitAcademicSentences(text).find(
    (item) => hasExplicitLimitationInsight(item) && !looksLikeAimOrMethodSentence(item) && isCandidateSentence(item, title),
  );
  return sentence ? trimSentence(sentence, 220) : "";
}

function extractHypotheses(text: string, title?: string | null) {
  const items = splitAcademicSentences(text)
    .filter((item) => /(研究假设|研究假说|理论假设|理论假说|假(?:设|说)\d*|H\d+[a-z]?|hypothes|we expect|we predict|本文认为|预期)/i.test(item) && isCandidateSentence(item, title))
    .map((item) => trimSentence(item, 180));
  return unique(items).slice(0, 3).join("；");
}

function extractMainArgument(text: string, finding?: string | null, title?: string | null) {
  const candidate =
    splitAcademicSentences(text).find(
      (item) => /(本文认为|本文提出|本文主张|核心观点|主要观点|argue|propose|contend|suggests? that)/i.test(item) && isCandidateSentence(item, title),
    ) || "";
  return trimSentence(candidate || finding || "", 260);
}

function extractSecondaryArguments(text: string, title?: string | null) {
  const items = splitAcademicSentences(text)
    .filter((item) => /(进一步|同时|此外|另一方面|机制|路径|渠道|异质性|robustness|heterogeneity|mechanism|channel)/i.test(item) && isCandidateSentence(item, title))
    .map((item) => trimSentence(item, 180));
  return unique(items).slice(0, 3).join("；");
}

function extractResearchGap(text: string, title?: string | null) {
  const sentence = splitAcademicSentences(text).find(
    (item) =>
      /(研究空白|尚未|较少关注|缺乏|不足以解释|有待|仍需|not yet|little is known|gap|underexplored|future research)/i.test(item) &&
      isCandidateSentence(item, title),
  );
  return sentence ? trimSentence(sentence, 240) : "";
}

function extractFutureDirection(text: string, title?: string | null) {
  const sentence = splitAcademicSentences(text).find(
    (item) => /(未来研究|进一步研究|后续研究|研究展望|future research|future studies|should further|more research)/i.test(item) && isCandidateSentence(item, title),
  );
  return sentence ? trimSentence(sentence, 240) : "";
}

function buildMentorInsightJudgment(field: "innovations" | "limitations" | "researchGaps" | "futureDirections", sentence?: string | null) {
  const source = safeCleanValue(sentence, "", 300);
  const core = extractInsightCore(sentence);
  if (!core) return "";
  if (field === "innovations") {
    if (!hasExplicitInnovationInsight(source)) return "";
    return `可记录的创新点是：${core}`;
  }
  if (field === "limitations") {
    if (!hasExplicitLimitationInsight(source)) return "";
    return `需要复核的局限性是：${core}`;
  }
  if (field === "researchGaps") {
    if (!/(空白|不足|缺乏|忽视|较少|尚未|有待|现有研究|未能|not yet|little is known|gap|underexplored|lack)/i.test(source)) return "";
    return `可记录的研究空白是：${core}`;
  }
  if (!/(未来|后续|进一步|展望|建议|需要|可从|应当|future|further|recommend|next|should)/i.test(source)) return "";
  return `后续可发展方向是：${core}`;
}

function buildGapFromLimitation(limitation?: string | null) {
  const core = extractInsightCore(limitation);
  if (!core || !hasExplicitLimitationInsight(core)) return "";
  return `可由局限性延伸出的研究空白是：${core}`;
}

function extractInsightCore(sentence?: string | null) {
  const text = safeCleanValue(sentence, "", 260);
  if (!text || looksLikeAcknowledgementOrCitation(text) || looksLikeDataCollectionOrAuthorCredit(text)) return "";
  const cleaned = text
    .replace(/^(本文|本研究|文章|该文|作者)?的?(边际贡献|学术贡献|主要贡献|创新点|创新性|创新之处|研究贡献).{0,18}(体现在|在于|如下|包括|有|是)[:：,，]?\s*/i, "")
    .replace(/^(当然[,，]?)?(本文|本研究|文章|该文)?(的)?(分析|研究)?还?(存在|具有|面临)?(一定)?(局限性|不足|限制)[:：,，]?\s*/i, "")
    .replace(/^(未来|后续|进一步)(研究|工作|方向)?(可以|应当|需要|有待|建议)?[:：,，]?\s*/i, "")
    .replace(/^(现有研究|已有文献|目前研究).{0,18}(不足|缺乏|较少|尚未|有待|空白)[:：,，]?\s*/i, "")
    .trim();
  if (!cleaned || looksLikeBackgroundSentence(cleaned) || looksLikeAimOrMethodSentence(cleaned)) return "";
  return trimSentence(cleaned, 180);
}

function buildRelevance(topics: string[], theories: string[], methods: string[]) {
  const parts = [
    topics.length ? `主题相关：${topics.slice(0, 2).join("、")}` : "",
    theories.length ? `理论线索：${theories.slice(0, 2).join("、")}` : "",
    methods.length ? `方法线索：${methods.slice(0, 2).join("、")}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join("；") : "待人工确认：请结合你的研究问题判断相关性。";
}

function domainTopicFromText(text: string) {
  if (/气候变化|极端天气|农业绿色全要素生产率|绿色全要素生产率|GTFP|green total factor productivity|climate change/i.test(text)) {
    return "气候变化与农业绿色全要素生产率";
  }
  if (/数字农业|数字乡村|智慧农业|人工智能|AI技术|digital agriculture|smart agriculture/i.test(text)) return "数字农业与智慧农业";
  if (/农业社会化服务|农业生产托管|社会化服务/.test(text)) return "农业社会化服务";
  if (/农民增收|农民收入|低收入农户|收入效应/.test(text)) return "农民增收";
  return "";
}

function conciseTitleTopic(title?: string | null) {
  const topic = abstractResearchTopicFromTitle(safeCleanValue(title, "", 180));
  return isReliableInsight(topic, "researchTopic") && topic.length <= 90 ? topic : "";
}

function headingKind(line: string) {
  const normalized = line.replace(/\s+/g, " ").replace(/^[（(]?\d+[）)]?\s*/, "").trim();
  if (normalized.length > 90) return "";
  for (const [kind, pattern] of Object.entries(HEADING_PATTERNS)) {
    if (pattern.test(normalized)) return kind;
  }
  return "";
}

function extractInlineSection(text: string, startPattern: RegExp, endPattern: RegExp) {
  const start = text.search(startPattern);
  if (start < 0) return "";
  const afterStart = text.slice(start).replace(startPattern, "");
  const end = afterStart.search(endPattern);
  const block = end >= 0 ? afterStart.slice(0, end) : afterStart.slice(0, 1600);
  return block.trim();
}

function isBadAnalysisLine(line: string) {
  if (line.length <= 1) return true;
  if (BAD_LINE_PATTERNS.some((pattern) => pattern.test(line)) && line.length < 180) return true;
  if (/^\d+(\s+\d+){4,}$/.test(line)) return true;
  if (tooNumeric(line) && !hasFindingSignal(line)) return true;
  if (/^(表|图)\s*\d+/i.test(line) && line.length < 50) return true;
  return false;
}

function hasFindingSignal(text: string) {
  if (STRONG_FINDING_MARKERS.test(text)) return true;
  if (looksLikeAimOrMethodSentence(text)) return false;
  return FINDING_MARKERS.test(text);
}

function tooNumeric(text: string) {
  const compact = text.replace(/\s/g, "");
  const digits = compact.match(/\p{N}/gu)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return compact.length > 24 && digits / Math.max(compact.length, 1) > 0.38 && letters < digits;
}

function looksLikeSameTitle(value?: string | null, title?: string | null) {
  const text = normalizeForCompare(value);
  const target = normalizeForCompare(title);
  return Boolean(text && target && target.length >= 10 && (text === target || text.includes(target) || target.includes(text)));
}

function looksLikeChinese(value?: string | null) {
  return /[\u4e00-\u9fff]/.test(String(value || ""));
}

function looksMostlyEnglish(value?: string | null) {
  const text = String(value || "");
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  return letters >= 24 && chinese < 4;
}

function looksLikeInstitutionOrFunding(text: string) {
  return /大学|学院|研究中心|研究所|实验室|基金|项目|资助|课题|作者简介|通讯作者|电子政务|E-GOVERNMENT|致谢|感谢|鸣谢|Acknowledg/i.test(text);
}

function looksLikeAcknowledgementOrCitation(text: string) {
  const value = safeCleanValue(text, "", 360);
  if (/^(致谢|感谢|鸣谢|Acknowledg(e)?ments?\b)/i.test(value)) return true;
  if (/感谢[^。！？]{0,160}(问卷|访谈|数据|收集|帮助|贡献)/.test(value)) return true;
  if (/^[（(]?\d{4}[）)]?[,，、;；)]/.test(value)) return true;
  if (/^[),，。；;、]\s*/.test(value)) return true;
  if (/^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，、;；)]/.test(value)) return true;
  const citationCount = (value.match(/[（(][^()（）]{0,70}\d{4}[^()（）]{0,30}[）)]/g) || []).length;
  return citationCount >= 2 && value.length < 260;
}

function hasExplicitInnovationInsight(text: string) {
  if (looksLikeAcknowledgementOrCitation(text)) return false;
  if (looksLikeDataCollectionOrAuthorCredit(text)) return false;
  return /(本文(的)?(创新|贡献)|本研究(的)?(创新|贡献)|边际贡献|主要贡献|创新点|首次(提出|构建|识别|检验|使用|引入)?|弥补.{0,24}(空白|不足)|拓展.{0,24}(理论|文献|研究|框架|方法)|新视角|新框架|新方法|novelty|contribution of this paper|we contribute|this paper contributes?)/i.test(text);
}

function hasExplicitLimitationInsight(text: string) {
  if (looksLikeAcknowledgementOrCitation(text)) return false;
  if (looksLikeAimOrMethodSentence(text)) return false;
  return /(本文.{0,20}(不足|局限|限制|未能|未纳入)|本研究.{0,20}(不足|局限|限制|未能|未纳入)|研究不足|样本不足|数据不足|方法不足|局限性|局限|研究限制|有待进一步|未来研究|后续研究|进一步研究|limitation|future research|further research)/i.test(text);
}

function looksLikeDataCollectionOrAuthorCredit(text: string) {
  return /感谢|致谢|鸣谢|问卷设计|数据收集|补充调查|调查实施|作者贡献|CCAP|气候变化调查|协助|帮助|Acknowledg/i.test(text);
}

function looksLikeBackgroundSentence(text: string) {
  return (
    /^[“”"']?要致富[，,]?先修路/.test(text) ||
    /^近年来[，,]/.test(text) ||
    /^随着/.test(text) ||
    /^党的.*报告指出/.test(text) ||
    /作为.*(关键|重要).*(挑战|议题)|关乎.*稳定|现代化进程/.test(text) ||
    /既是.*也是|必然要求/.test(text) ||
    (text.length > 42 && /[，,。；;]/.test(text) && /(背景|现状|近年来|当前|我国|中国政府|基础设施|快速发展)/.test(text))
  );
}

function looksLikeAimOrMethodSentence(text: string) {
  return (
    /^(本文|本研究|文章|该文|this paper|this study|the study)\s*(旨在|聚焦|探讨|分析|采用|构建|梳理|定义|以|uses?|aims?|examines?|analyzes?)/i.test(text) ||
    /^(Part|Section)\s+\d+\s+(describes|presents|introduces|reports|is\b)/i.test(text) ||
    /(采用|运用|基于|构建|选取|利用|通过).{0,35}(模型|方法|数据|案例|样本|问卷|访谈|文献研究|案例分析)/.test(text) ||
    /^为.{0,40}提供.{0,12}(思考|启示|参考|借鉴)/.test(text) ||
    /^为了|^为此|^以期/.test(text)
  );
}

function isControlledObjectLabel(text: string) {
  return /^(农民\/农户|农民|农户|小农户|农村家庭|乡村\/村庄|乡村|村庄|企业|高校学生|地方政府|合作社|农业经营主体|farmers?|rural households?|villages?|firms?|enterprises?|students?|local governments?)$/i.test(text);
}

function normalizeForCompare(value?: string | null) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function trimSentence(sentence: string, max: number) {
  const cleaned = sentence
    .replace(/\s+/g, " ")
    .replace(/^[。；;,.，、\s]+/, "")
    .replace(/[；;,.，、\s]+$/, "")
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}...` : cleaned;
}

function firstNonEmpty(values: string[]) {
  return values.find((value) => value && value.trim()) || PENDING_REVIEW;
}

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}
