import { assessTextQuality, cleanExtractedText, isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";
import { collectKnowledgeNodeCandidates, inferTopicFromTitle } from "@/lib/knowledge-extraction";
import { derivePaperInsights, isReliableInsight, UNRELIABLE_FINDING } from "@/lib/paper-insights";
import { getAiProviderStatus, runAiJson } from "@/lib/ai-provider";
import { abstractResearchTopicFromTitle, normalizeResearchObjectCandidate } from "@/lib/academic-topic.mjs";
import { academicExplanationQualityIssue, buildAcademicExplanationFallback } from "@/lib/academic-explanation.mjs";

export type GlossaryItem = {
  sourceTerm: string;
  targetTerm: string;
};

export type KeyInfo = {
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
  reviewReminder: string;
  sourceEvidence?: Partial<Record<Exclude<keyof KeyInfo, "reviewReminder" | "sourceEvidence">, string>>;
};

type TextInput = {
  text: string;
  sourceLang?: string;
  targetLang?: string;
  glossary?: GlossaryItem[];
};

type ReaderAssistInput = {
  blocks: Array<{ id: string; text: string }>;
  glossary?: GlossaryItem[];
};

type ReaderAssistResult = {
  provider: string;
  attemptedProvider?: string;
  fallback: boolean;
  fallbackReason?: string;
  items: Array<{ id: string; translatedText: string }>;
  reviewReminder?: string;
};

type SummaryInput = string | { text: string; title?: string; keywords?: string };

type RewriteInput = {
  text: string;
  mode?: string;
  language?: string;
  sourceCitation?: string;
};

type KnowledgeNodeSuggestion = {
  title: string;
  nodeType: string;
  reason: string;
  confidence: number;
};

function normalizeEvidenceWritingUse(value?: string | null) {
  const text = safeCleanValue(value, "", 40);
  const allowed = ["引言", "文献综述", "理论机制", "方法说明", "结果讨论", "研究不足"];
  return allowed.find((item) => text.includes(item)) || "文献综述";
}

const pending = "待识别（需要更清晰的文本、摘要或人工补录）";

const methodRules = [
  [/risk game|field experiment|field survey|风险游戏|共担游戏|共担风险|实地调查|田野调查/i, "风险游戏实验/实地调查"],
  [/questionnaire|sample survey|\bsurvey\b|问卷|调查问卷|调查数据/i, "问卷/调查研究"],
  [/difference[-\s]?in[-\s]?differences|\bDID\b|双重差分/i, "双重差分 DID"],
  [/fixed effects?|固定效应/i, "固定效应模型"],
  [/panel data|面板数据/i, "面板数据分析"],
  [/spatial durbin|spatial econom|空间计量|空间杜宾/i, "空间计量模型"],
  [/structural equation|SEM|结构方程/i, "结构方程模型"],
  [/\bDEA\b|data envelopment|数据包络/i, "DEA 效率分析"],
  [/case study|案例研究/i, "案例研究"],
  [/interview|访谈/i, "访谈研究"],
  [/systematic review|系统综述|meta[-\s]?analysis|元分析/i, "系统综述/元分析"],
] as const;

const theoryRules = [
  [/transaction cost|交易成本/i, "交易成本理论"],
  [/spatial spillover|knowledge spillover|知识溢出|spillover/i, "空间溢出/知识溢出理论"],
  [/resource[-\s]?based|资源基础/i, "资源基础理论"],
  [/innovation diffusion|创新扩散/i, "创新扩散理论"],
  [/agglomeration|产业集聚/i, "产业集聚理论"],
  [/digital economy|数字经济/i, "数字经济"],
  [/knowledge diffusion|知识传播/i, "知识传播机制"],
] as const;

function compact(text?: string | null, max = 420) {
  return cleanExtractedText(text).replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeTranslateInput(input: string | TextInput, sourceLang?: string, targetLang?: string, glossary?: GlossaryItem[]) {
  if (typeof input === "string") {
    return { text: input, sourceLang: sourceLang || "en", targetLang: targetLang || "zh", glossary: glossary || [] };
  }
  return {
    text: input.text,
    sourceLang: input.sourceLang || "en",
    targetLang: input.targetLang || "zh",
    glossary: input.glossary || [],
  };
}

function normalizeRewriteInput(input: string | RewriteInput, mode?: string, language?: string) {
  if (typeof input === "string") {
    return { text: input, mode: mode || "保持原意", language: language || "zh" };
  }
  return {
    text: input.text,
    mode: input.mode || "保持原意",
    language: input.language || "zh",
    sourceCitation: input.sourceCitation,
  };
}

function inferList(text: string, rules: readonly (readonly [RegExp, string])[]) {
  const found = rules.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
  return Array.from(new Set(found));
}

function firstUsefulLine(text: string) {
  return cleanExtractedText(text)
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length >= 10 && line.length <= 180 && !/^(abstract|摘要|keywords?|关键词|references|参考文献|introduction|引言)$/i.test(line));
}

function sentenceCandidates(text: string) {
  return cleanExtractedText(text)
    .replace(/([。！？；;])(?=\S)/g, "$1\n")
    .replace(/([.!?])(?=[A-Z])/g, "$1\n")
    .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n")
    .split(/\n+/)
    .flatMap((line) => splitLongCandidateSentence(line))
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .replace(/^(摘要|Abstract)\s*[:：]\s*/i, "")
        .trim(),
    )
    .filter((line) => line.length >= 30 && line.length <= 260 && !isLikelyMojibake(line))
    .slice(0, 5);
}

function splitLongCandidateSentence(sentence: string) {
  const cleaned = sentence.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 260) return [cleaned];
  const parts = cleaned
    .replace(/([，,；;])(?=\S)/g, "$1\n")
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if ((current + part).length > 220 && current.length >= 30) {
      chunks.push(current);
      current = part;
    } else {
      current = `${current}${current ? " " : ""}${part}`;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function joinOrPending(items: string[], fallback = pending) {
  return items.length ? items.join("；") : fallback;
}

function keyInfoCandidates(text: string, title?: string) {
  return collectKnowledgeNodeCandidates({ text, title });
}

function lowQualityKeyInfo(reason: string): KeyInfo {
  const message = `文本质量不足：${reason}`;
  return {
    researchTopic: pending,
    researchObject: pending,
    researchRegion: pending,
    dataSources: pending,
    researchMethods: pending,
    theoreticalBases: pending,
    coreVariables: pending,
    researchHypotheses: pending,
    mainArguments: pending,
    secondaryArguments: pending,
    mainFindings: pending,
    academicContribution: pending,
    researchGaps: pending,
    futureDirections: pending,
    innovations: pending,
    limitations: pending,
    quotableStatements: "暂不生成可引用语句，避免把乱码或不完整文本误认为原文。",
    relevanceToUser: message,
    reviewReminder: "当前结果不会作为确定结论写入知识网络。请补录摘要、上传可复制文本 PDF，或后续接入 OCR 后重新提取。",
  };
}

function providerName(provider: string, model?: string) {
  return model ? `${provider}:${model}` : provider;
}

function keyInfoFallback(input: { text: string; researchTopic?: string; title?: string; keywords?: string }): KeyInfo {
  const insights = derivePaperInsights({
    title: input.title || input.researchTopic,
    keywords: input.keywords,
    text: input.text,
  });

  return {
    researchTopic: insights.researchTopic,
    researchObject: insights.researchObject,
    researchRegion: insights.researchRegion,
    dataSources: insights.dataSources,
    researchMethods: insights.researchMethods,
    theoreticalBases: insights.theoreticalBases,
    coreVariables: insights.coreVariables,
    researchHypotheses: insights.researchHypotheses,
    mainArguments: insights.mainArguments,
    secondaryArguments: insights.secondaryArguments,
    mainFindings: insights.mainFindings,
    academicContribution: insights.academicContribution,
    researchGaps: insights.researchGaps,
    futureDirections: insights.futureDirections,
    innovations: insights.innovations,
    limitations: insights.limitations,
    quotableStatements: insights.quotableStatements,
    relevanceToUser: insights.relevanceToUser,
    reviewReminder: insights.reviewReminder,
  };
}

function mergeKeyInfo(aiData: Partial<KeyInfo>, fallback: KeyInfo, title?: string | null): KeyInfo {
  type TextField = Exclude<keyof KeyInfo, "sourceEvidence">;
  const sourceEvidence = aiData.sourceEvidence && typeof aiData.sourceEvidence === "object"
    ? Object.fromEntries(
        Object.entries(aiData.sourceEvidence)
          .map(([field, value]) => [field, safeCleanValue(value, "", 520)])
          .filter(([, value]) => Boolean(value)),
      )
    : undefined;
  const interpretiveFields = new Set<TextField>([
    "researchHypotheses",
    "mainArguments",
    "secondaryArguments",
    "mainFindings",
    "academicContribution",
    "researchGaps",
    "futureDirections",
    "innovations",
    "limitations",
    "relevanceToUser",
  ]);
  const pick = (key: TextField, max = 900) => {
    let value = safeCleanValue(aiData[key], "", max);
    if (!value) return fallback[key];
    if (key === "researchTopic") value = abstractResearchTopicFromTitle(value);
    if (key === "researchObject") value = normalizeResearchObjectCandidate(value);
    if (!value) return fallback[key];
    if (key === "reviewReminder") return value;
    if (key === "relevanceToUser") return value.length >= 8 && !isLikelyMojibake(value) ? value : fallback[key];
    const evidence = safeCleanValue(sourceEvidence?.[key as keyof typeof sourceEvidence], "", 520);
    if (interpretiveFields.has(key) && evidence && isReviewableAiJudgment(value, evidence)) return value;
    return isReliableInsight(value, key, title) ? value : fallback[key];
  };

  return {
    researchTopic: pick("researchTopic", 240),
    researchObject: pick("researchObject", 240),
    researchRegion: pick("researchRegion", 180),
    dataSources: pick("dataSources", 360),
    researchMethods: pick("researchMethods", 360),
    theoreticalBases: pick("theoreticalBases", 360),
    coreVariables: pick("coreVariables", 360),
    researchHypotheses: pick("researchHypotheses", 700),
    mainArguments: pick("mainArguments", 900),
    secondaryArguments: pick("secondaryArguments", 900),
    mainFindings: pick("mainFindings", 900),
    academicContribution: pick("academicContribution", 700),
    researchGaps: pick("researchGaps", 700),
    futureDirections: pick("futureDirections", 700),
    innovations: pick("innovations", 700),
    limitations: pick("limitations", 700),
    quotableStatements: pick("quotableStatements", 900),
    relevanceToUser: pick("relevanceToUser", 600),
    reviewReminder: pick("reviewReminder", 500),
    sourceEvidence,
  };
}

function isReviewableAiJudgment(value: string, evidence: string) {
  if (!value || !evidence || isLikelyMojibake(value)) return false;
  const chineseCount = (value.match(/[\u4e00-\u9fff]/g) || []).length;
  if (chineseCount < 4) return false;
  const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
  const left = normalize(value);
  const right = normalize(evidence);
  if (!left || !right) return false;
  if (left.length >= 24 && (right.includes(left) || left.includes(right))) return false;
  return value.length >= 8;
}

const evidenceRewriteFields = [
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
] as const;

function keyInfoFieldsNeedingEvidenceRewrite(data: Partial<KeyInfo>) {
  const evidence = data.sourceEvidence || {};
  // Interpretive cards use a dedicated evidence-to-judgment pass. The first pass is
  // optimized for locating exact source sentences and often returns an English
  // excerpt or a near-copy even when the evidence itself is good.
  return evidenceRewriteFields.filter((field) => Boolean(safeCleanValue(evidence[field], "", 520)));
}

function keyInfoEvidenceRepairPrompt(
  input: { title?: string; researchTopic?: string },
  data: Partial<KeyInfo>,
  fields: readonly (typeof evidenceRewriteFields)[number][],
) {
  const sourceEvidence = Object.fromEntries(fields.map((field) => [field, data.sourceEvidence?.[field] || ""]));
  const currentAnswers = Object.fromEntries(fields.map((field) => [field, data[field] || ""]));
  return [
    "你是中文学术导师。首轮精读有些字段仍是英文摘录或空白，请只依据给定的逐字原文证据，改写为中文学术判断。输出 JSON，不要输出 Markdown。",
    `只输出这些键：${fields.join(", ")}。`,
    "每个值 1-2 句、20-150 个汉字。解释证据说明了什么，不要复制整句英文，不要添加证据中没有的地区、样本、数字、因果关系或理论。",
    "mainFindings 写作者实际发现；mainArguments 写作者要读者接受的中心主张；secondaryArguments 写机制或补充发现。三者不得写成同一句话。",
    "academicContribution/innovations 只有证据明确显示首次、拓展、补充、新框架或适用价值时才写，并用“本文……”明确说明相对既有研究新增了什么；limitations 必须是作者对本研究边界的自我限定；researchGaps 与 futureDirections 必须保持推断语气。",
    "证据不足以支持对应字段时返回空字符串，不要硬凑。",
    input.title ? `论文题名：${input.title}` : "",
    input.researchTopic ? `用户研究主题：${input.researchTopic}` : "",
    `首轮答案：${JSON.stringify(currentAnswers)}`,
    `逐字原文证据：${JSON.stringify(sourceEvidence)}`,
  ].filter(Boolean).join("\n\n");
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function keyInfoPrompt(input: { text: string; researchTopic?: string; title?: string; keywords?: string }) {
  return [
    "请从下面的论文文本中提取结构化文献信息，输出 JSON。",
    "字段必须包括：researchTopic, researchObject, researchRegion, dataSources, researchMethods, theoreticalBases, coreVariables, researchHypotheses, mainArguments, secondaryArguments, mainFindings, academicContribution, researchGaps, futureDirections, innovations, limitations, quotableStatements, relevanceToUser, reviewReminder。",
    "字段含义：researchHypotheses=研究假设或理论预期；mainArguments=作者核心主张；secondaryArguments=次要观点或机制分论点；academicContribution=学术贡献；researchGaps=由本文指出或可谨慎推断的研究空白；futureDirections=后续可发展方向。",
    "要求：用中文；每个字段写成你精读后的学术判断，不要直接复制原文长句、参考文献片段、致谢、作者简介或页眉页脚。",
    "判断规则：先在摘要、引言、理论/方法、结果、讨论和结论中寻找证据，再概括为一句可理解的学术判断；不要把截图式原文、页码、参考文献、作者贡献、基金项目或背景空话当成答案。",
    "创新点、局限性、研究空白和未来方向必须有明确文本依据。若只看到致谢、参考文献、普通背景句或不完整片段，请写“待人工确认：未找到稳定依据，建议核对……”。",
    "如果某字段对这篇文章不适用，例如纯理论/政策评论没有核心变量，或综述文章没有 H1/H2 假设，请写“待人工确认：该项可能不适用，原因是……”。",
    "原文只用于支撑判断，不要把原文证据句贴进字段答案；如果证据不足，字段写“待人工确认：建议复核……”，不要硬凑结论。",
    "不要编造未出现的作者、DOI、页码、期刊和结论；没有原文支持时写“待人工确认”，可给出“建议复核位置”，但不要把建议写成确定结论。",
    input.title ? `题名：${input.title}` : "",
    input.keywords ? `关键词：${input.keywords}` : "",
    input.researchTopic ? `用户研究主题：${input.researchTopic}` : "",
    "论文文本：",
    cleanExtractedText(input.text),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function keyInfoPromptV2(input: { text: string; researchTopic?: string; title?: string; keywords?: string }) {
  return [
    "你是一名严格的中文学术导师，正在精读一篇论文。请输出结构化 JSON，不要输出 Markdown。",
    "字段必须完整包含：researchTopic, researchObject, researchRegion, dataSources, researchMethods, theoreticalBases, coreVariables, researchHypotheses, mainArguments, secondaryArguments, mainFindings, academicContribution, researchGaps, futureDirections, innovations, limitations, quotableStatements, relevanceToUser, reviewReminder, sourceEvidence。",
    "sourceEvidence 必须是一个对象，键名与上述学术字段一致；每个值只能逐字复制论文文本中一段 20-260 字的原文证据。找不到证据时填空字符串，绝不能把你的中文概括、待核对提示或推断写入 sourceEvidence。",
    "任何非空学术判断都必须有对应 sourceEvidence。题名只能支持研究主题，不能单独支持地区、样本、方法、理论、结论、创新、局限或研究空白。",
    "总原则：每个字段写成“你读完论文后的学术判断”，不是原文摘抄。答案必须用中文；英文术语可以保留，但要附中文解释。",
    "researchTopic 必须是简洁的学术主题名词短语，去掉题名中的“研究、分析、某某视角、逻辑基础、现实困境、纾解路径”等体例修饰，不能原样复制整篇题名。",
    "researchObject 必须回答研究面向的实体、群体、区域样本或现象，只能写紧凑名词短语；不能把“本文旨在分析/识别/提出……”这类研究目的句写成研究对象。无法确定时写待人工确认。",
    "严禁把以下内容当成答案：参考文献、致谢、作者贡献、基金项目、作者简介、页眉页脚、目录、图表噪声、OCR 乱码、单纯的机构名、单纯的期刊名、整段原文。",
    "每个字段尽量 1-2 句，不超过 120 字。要概括“这篇文章到底在研究什么、用什么理论/方法、得到什么判断、对后续研究有什么启发”。",
    "researchHypotheses 如果论文没有明确 H1/H2，可以写“未提出显式假设；文章隐含预期是……”。不要编造编号假设。",
    "coreVariables 只在实证论文、模型论文或指标体系论文中填写。若题名、摘要或方法中出现“影响、效应、因素、生产率、效率、回归、面板、DID、impact、effect、productivity”等信号，必须提炼被解释变量、核心解释变量、中介/调节变量或关键控制变量，不能写“不适用”。",
    "只有纯理论、综述、政策评论或没有变量/指标设计的文章，coreVariables 才写“该文不以变量模型为中心，核心变量项可不纳入正式矩阵”，并说明原因。",
    "innovations 必须回答“相对已有研究新增了什么”，不能写致谢、贡献名单、普通背景句。如果找不到稳定依据，写“待人工确认：未看到足够明确的创新表述”。",
    "limitations 必须回答“研究设计、数据、方法、外推或解释上有什么限制”。不能把参考文献句、背景句或作者贡献句当局限。",
    "researchGaps 和 futureDirections 要给出可发展方向，但必须标明是从论文内容推断；不能写成已经被论文证明的结论。",
    "quotableStatements 必须逐字保留一条值得回原文核对的候选原句；该字段的 sourceEvidence 应与其相同。不要伪造页码、作者、DOI。",
    "reviewReminder 要用一句话说明：哪些字段证据较稳，哪些字段仍需回到原文核对。",
    input.title ? `题名：${input.title}` : "",
    input.keywords ? `关键词：${input.keywords}` : "",
    input.researchTopic ? `用户研究主题：${input.researchTopic}` : "",
    "论文文本如下：",
    cleanExtractedText(input.text).slice(0, 30000),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function getAiServiceStatus() {
  return getAiProviderStatus();
}

export const aiService = {
  async translateText(input: string | TextInput, sourceLang?: string, targetLang?: string, glossary?: GlossaryItem[]) {
    const normalized = normalizeTranslateInput(input, sourceLang, targetLang, glossary);
    const glossaryApplied = normalized.glossary
      .filter((term) => normalized.text.toLowerCase().includes(term.sourceTerm.toLowerCase()))
      .map((term) => `${term.sourceTerm} -> ${term.targetTerm}`);
    let fallbackReason = normalized.text.trim() ? "" : "没有可翻译文本。";
    let attemptedProvider = "";

    if (normalized.text.trim()) {
      const real = await runAiJson<{ translatedText?: string; glossaryApplied?: string[]; reviewReminder?: string }>({
        task: "translate_text",
        prompt: [
          "请翻译用户给出的文本，输出 JSON：translatedText, glossaryApplied, reviewReminder。",
          `源语言：${normalized.sourceLang}`,
          `目标语言：${normalized.targetLang}`,
          normalized.glossary.length ? `术语表：${JSON.stringify(normalized.glossary)}` : "术语表：无",
          "要求：忠实原文；保留学术术语；不要补充原文没有的信息。",
          "待翻译文本：",
          normalized.text,
        ].join("\n\n"),
        maxTokens: 1800,
      });
      attemptedProvider = providerName(real.provider, real.model);
      if (real.ok && real.data.translatedText) {
        return {
          type: "translation",
          provider: attemptedProvider,
          fallback: false,
          sourceLang: normalized.sourceLang,
          targetLang: normalized.targetLang,
          sourceText: normalized.text,
          translatedText: real.data.translatedText,
          glossaryApplied,
          reviewReminder: real.data.reviewReminder || "翻译是 AI 辅助结果，必须保留原文来源并由用户复核。",
        };
      }
      fallbackReason = real.ok ? "真实 AI 返回为空，系统没有拿到可用译文。" : real.error;
    }

    let translated = compact(normalized.text, 1200);
    for (const term of normalized.glossary) {
      translated = translated.replace(new RegExp(term.sourceTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), term.targetTerm);
    }

    return {
      type: "translation",
      provider: "mock",
      attemptedProvider,
      fallback: true,
      fallbackReason,
      sourceLang: normalized.sourceLang,
      targetLang: normalized.targetLang,
      sourceText: normalized.text,
      translatedText: `【真实 AI 未返回，以下不是正式翻译】${translated || "没有可翻译文本。"}`,
      glossaryApplied,
      reviewReminder: fallbackReason
        ? `真实 AI 没有返回可用译文：${fallbackReason}。当前只保留原文和术语替换结果，请到设置页检查 API Key、Base URL、模型名称和网络。`
        : "翻译是辅助结果，必须保留原文来源并由用户复核。",
    };
  },

  async explainAcademicText(input: { text: string; context?: string; language?: string }) {
    const sourceText = compact(input.text, 1800);
    const sourceIsChinese = /[\u3400-\u9fff]/.test(sourceText) && (sourceText.match(/[\u3400-\u9fff]/g)?.length ?? 0) >= (sourceText.match(/[A-Za-z]/g)?.length ?? 0) / 2;
    if (!sourceText) {
      const fallback = buildAcademicExplanationFallback("", "没有可解释的原文");
      return {
        type: "academic_explanation",
        provider: "mock",
        fallback: true,
        fallbackReason: "没有可解释的原文",
        ...fallback,
        reviewReminder: "先从 PDF 或可读文本中选择一个完整句子。",
      };
    }

    const real = await runAiJson<{
      translation?: string;
      conciseMeaning?: string;
      academicMeaning?: string;
      mechanism?: string;
      writingUse?: string;
      boundary?: string;
      reviewReminder?: string;
    }>({
      task: "explain_academic_text",
      system: [
        "你是一名严谨的中文学术导师。你的任务是解释论文原句，而不是复述、翻译同一种语言或替用户制造结论。",
        "只输出合法 JSON，不得加入原文没有的作者、数据、因果关系、页码或引用。",
      ].join("\n"),
      prompt: [
        "请把原句整理为结构化中文助读，输出 JSON：translation, conciseMeaning, academicMeaning, mechanism, writingUse, boundary, reviewReminder。",
        sourceIsChinese
          ? "原文是中文：translation 必须返回空字符串；conciseMeaning 和 academicMeaning 必须真正解释其含义，不能复制原句。"
          : "原文主要是英文：translation 给出忠实中文翻译；其余字段在译文基础上做学术解释。",
        "conciseMeaning：一句话回答作者在说什么，20-60字。",
        "academicMeaning：说明该句在研究问题、理论或经验判断中的含义，40-120字。",
        "mechanism：只写原句直接支持的机制；若原句不能识别机制，明确写“原句未提供机制证据”。",
        "writingUse：只能从引言、文献综述、理论机制、方法说明、结果讨论、研究不足、暂不建议写入中选择一个。",
        "boundary：明确这句话不能单独证明什么，以及是否需要核对上下文、页码或样本边界。",
        input.context ? `论文语境：${compact(input.context, 800)}` : "论文语境：未提供，只解释当前原句。",
        "原句：",
        sourceText,
      ].join("\n\n"),
      maxTokens: 1800,
      temperature: 0.15,
    });

    if (real.ok) {
      const issue = academicExplanationQualityIssue(sourceText, real.data);
      if (!issue) {
        return {
          type: "academic_explanation",
          provider: providerName(real.provider, real.model),
          fallback: false,
          sourceText,
          translation: sourceIsChinese ? "" : compact(real.data.translation, 1600),
          conciseMeaning: compact(real.data.conciseMeaning, 320),
          academicMeaning: compact(real.data.academicMeaning, 700),
          mechanism: compact(real.data.mechanism, 520),
          writingUse: compact(real.data.writingUse, 80) || "文献综述",
          boundary: compact(real.data.boundary, 520),
          reviewReminder: compact(real.data.reviewReminder, 420) || "这是 AI 助读判断，正式写作前仍需回到原文核对语境和页码。",
        };
      }
      const fallback = buildAcademicExplanationFallback(sourceText, issue);
      return {
        type: "academic_explanation",
        provider: providerName(real.provider, real.model),
        fallback: true,
        fallbackReason: issue,
        ...fallback,
        reviewReminder: `AI 返回结果未通过解释质量门：${issue}。系统没有展示原句复述。`,
      };
    }

    const fallback = buildAcademicExplanationFallback(sourceText, real.error);
    return {
      type: "academic_explanation",
      provider: "mock",
      attemptedProvider: providerName(real.provider, real.model),
      fallback: true,
      fallbackReason: real.error,
      ...fallback,
      reviewReminder: `真实 AI 没有返回可靠解释：${real.error}。原文仍可保存为证据，但不要把本次结果写入论文。`,
    };
  },

  async explainReadingBlocks(input: ReaderAssistInput): Promise<ReaderAssistResult> {
    const blocks = input.blocks.slice(0, 4).map((item) => ({ id: item.id, text: compact(item.text, 1600) })).filter((item) => item.id && item.text);
    if (!blocks.length) {
      return { provider: "mock", fallback: true, fallbackReason: "没有可生成中文助读的英文段落。", items: [] as Array<{ id: string; translatedText: string }> };
    }
    const real = await runAiJson<{ items?: Array<{ id?: string; translatedText?: string }>; reviewReminder?: string }>({
      task: "explain_reading_blocks",
      prompt: [
        "请为中国研究生逐段生成忠实、清楚的中文助读，输出 JSON：items, reviewReminder。",
        "items 中每项必须包含原 id 和 translatedText，并严格保持输入顺序。",
        "translatedText 应完整翻译该段，不要只列关键词，不要添加原文没有的结论、数据、因果关系或引用。保留作者年份、统计量和专业术语。",
        "每项只能翻译该项自己的 text；不得借用相邻项补全本项，也不得把下一项的内容提前写入上一项。遇到原文字层残缺时忠实保留残缺含义，不自行猜补。",
        input.glossary?.length ? `术语表：${JSON.stringify(input.glossary)}` : "术语表：无",
        `英文段落：${JSON.stringify(blocks)}`,
      ].join("\n\n"),
      maxTokens: 2600,
    });
    const allowed = new Set(blocks.map((item) => item.id));
    const rawItems = real.ok ? real.data.items || [] : [];
    const items = rawItems
      .map((item: { id?: string; translatedText?: string }) => ({ id: safeCleanValue(item.id, "", 100), translatedText: safeCleanValue(item.translatedText, "", 2200) }))
      .filter((item) => allowed.has(item.id) && /[\u4e00-\u9fff]/.test(item.translatedText));
    if (real.ok && items.length) {
      return {
        provider: providerName(real.provider, real.model),
        fallback: false,
        items,
        reviewReminder: real.ok ? real.data.reviewReminder || "中文助读用于理解，摘录和引用仍以原文及页码为准。" : "中文助读用于理解，摘录和引用仍以原文及页码为准。",
      };
    }
    return {
      provider: "mock",
      attemptedProvider: providerName(real.provider, real.model),
      fallback: true,
      fallbackReason: real.ok ? "真实 AI 没有返回可对应到原段落的中文内容。" : real.error,
      items: [] as Array<{ id: string; translatedText: string }>,
      reviewReminder: "中文助读未生成，页面将继续显示原文和本地阅读提示。",
    };
  },

  async summarizePaper(input: SummaryInput) {
    const normalized = typeof input === "string" ? { text: input } : input;
    const quality = assessTextQuality(normalized.text);
    if (!quality.usable) {
      return {
        type: "summary",
        provider: "mock",
        summary: `无法可靠总结：${quality.reason}`,
        reviewReminder: "系统已避免把乱码文本总结成结论。建议补录摘要或后续使用 OCR。",
      };
    }

    const real = await runAiJson<{ summary?: string; reviewReminder?: string }>({
      task: "summarize_paper",
      prompt: [
        "请把论文整理成可复核的速读摘要，输出 JSON：summary, reviewReminder。",
        "summary 请包含：研究主题、研究对象、数据/方法、理论线索、主要结论、局限或复核点。",
        "要求：不要写成论文正文；不要编造没有证据的结论；不确定处标注待人工确认。",
        normalized.title ? `题名：${normalized.title}` : "",
        normalized.keywords ? `关键词：${normalized.keywords}` : "",
        "论文文本：",
        normalized.text,
      ]
        .filter(Boolean)
        .join("\n\n"),
      maxTokens: 1800,
    });
    if (real.ok && real.data.summary) {
      return {
        type: "summary",
        provider: providerName(real.provider, real.model),
        summary: real.data.summary,
        reviewReminder: real.data.reviewReminder || "这是 AI 速读摘要，不是最终学术判断；结论必须回到原文复核。",
      };
    }

    const insights = derivePaperInsights({
      title: normalized.title,
      keywords: normalized.keywords,
      text: normalized.text,
    });
    const topic = isReliableInsight(insights.researchTopic, "researchTopic", normalized.title) ? insights.researchTopic : normalized.title || "待复核主题";
    const method = isReliableInsight(insights.researchMethods, "researchMethods", normalized.title) ? insights.researchMethods : "未稳定识别";
    const theory = isReliableInsight(insights.theoreticalBases, "theoreticalBases", normalized.title) ? insights.theoreticalBases : "未稳定识别";
    const finding = insights.mainFindings !== UNRELIABLE_FINDING && isReliableInsight(insights.mainFindings, "mainFindings", normalized.title) ? insights.mainFindings : "";
    const abstractFallback = sentenceCandidates(normalized.text).slice(0, 2).join(" ");
    return {
      type: "summary",
      provider: "mock",
      summary: [
        `研究主题：${topic}`,
        `方法线索：${method}`,
        `理论线索：${theory}`,
        finding ? `可复核结论：${finding}` : `结论状态：尚未在摘要、结果或结论段落中稳定定位；先作为待复核文献处理。`,
        !finding && abstractFallback ? `可读线索：${abstractFallback}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
      reviewReminder: real.ok
        ? "这是上传后的结构化速读，不是最终学术判断；结论必须回到原文复核。"
        : `真实 AI 调用失败：${real.error}；已使用本地规则回退。`,
    };
  },

  async extractKeyInfo(text: string): Promise<KeyInfo> {
    return this.extractKeyInfoFromPaper({ text });
  },

  async extractKeyInfoFromPaper(input: { text: string; researchTopic?: string; title?: string; keywords?: string }): Promise<KeyInfo> {
    const quality = assessTextQuality(input.text);
    if (!quality.usable) return lowQualityKeyInfo(quality.reason);

    const fallback = keyInfoFallback(input);
    const real = await runAiJson<Partial<KeyInfo>>({
      task: "extract_key_info_from_paper",
      prompt: keyInfoPromptV2(input),
      maxTokens: 4200,
      timeoutMs: 55_000,
    });
    if (real.ok) {
      let aiData = real.data;
      const repairFields = keyInfoFieldsNeedingEvidenceRewrite(aiData);
      if (repairFields.length) {
        const repair = await runAiJson<Partial<KeyInfo>>({
          task: "repair_key_info_evidence_judgments",
          prompt: keyInfoEvidenceRepairPrompt(input, aiData, repairFields),
          maxTokens: 2600,
          timeoutMs: 45_000,
        });
        if (repair.ok) {
          const repairedEntries = repairFields
            .map((field) => {
              const value = safeCleanValue(repair.data[field], "", 700);
              const evidence = safeCleanValue(aiData.sourceEvidence?.[field], "", 520);
              return [field, value, evidence] as const;
            })
            .filter(([, value, evidence]) => isReviewableAiJudgment(value, evidence))
            .map(([field, value]) => [field, value] as const);
          aiData = {
            ...aiData,
            ...Object.fromEntries(repairedEntries),
            sourceEvidence: aiData.sourceEvidence,
          };
        }
      }
      return mergeKeyInfo(
        {
          ...aiData,
          reviewReminder:
            aiData.reviewReminder ||
            `由 ${providerName(real.provider, real.model)} 生成。所有字段仍需人工复核，不能自动替代学术判断。`,
        },
        fallback,
        input.title || input.researchTopic,
      );
    }

    return fallback;
  },

  async synthesizeKeyInfoJudgmentsFromEvidence(input: {
    title?: string;
    items: Array<{ field: string; evidence: string }>;
  }) {
    const allowedFields = new Set([
      "researchHypotheses",
      "mainArguments",
      "secondaryArguments",
      "mainFindings",
      "academicContribution",
      "researchGaps",
      "futureDirections",
      "innovations",
      "limitations",
    ]);
    const items = input.items
      .map((item) => ({
        field: safeCleanValue(item.field, "", 80),
        evidence: safeCleanValue(item.evidence, "", 620),
      }))
      .filter((item) => allowedFields.has(item.field) && item.evidence.length >= 18)
      .slice(0, 9);
    if (!items.length) {
      return { provider: "mock", fallback: true, fallbackReason: "没有可用于学术判断补救的原文证据。", judgments: {} as Record<string, string> };
    }

    const real = await runAiJson<{ judgments?: Record<string, string> }>({
      task: "synthesize_key_info_judgments_from_evidence",
      system: "你是一名严格的中文学术导师。你只能解释给定证据，不能补写证据中没有的事实。只输出合法 JSON。",
      prompt: [
        "请把每条逐字原文证据改写成对应字段的中文学术判断，输出 JSON：{\"judgments\": {\"字段名\": \"判断\"}}。",
        "每个判断 20-130 个汉字，必须与原文证据分开表达，不得照抄英文或把题名拼进答案；证据不足时返回空字符串。",
        "mainFindings 只写作者实际得到的结果；mainArguments 写作者希望读者接受的中心主张；secondaryArguments 写机制或补充发现，三者不能互相复制。",
        "academicContribution/innovations 必须说明本文相对已有研究新增了什么；researchGaps 必须写尚未解决的问题；futureDirections 必须写后续研究动作；limitations 只写证据明确承认的本研究边界。",
        "禁止引入原文未出现的地区、样本、方法、理论、数字、因果关系和引用。不要生成‘围绕题名，仍需进一步检验’之类通用模板。",
        input.title ? `论文题名：${input.title}` : "",
        `字段与逐字证据：${JSON.stringify(items)}`,
      ].filter(Boolean).join("\n\n"),
      maxTokens: 2200,
      timeoutMs: 45_000,
      temperature: 0.1,
    });
    if (!real.ok) {
      return {
        provider: providerName(real.provider, real.model),
        fallback: true,
        fallbackReason: real.error,
        judgments: {} as Record<string, string>,
      };
    }

    const evidenceByField = new Map(items.map((item) => [item.field, item.evidence]));
    const judgments = Object.fromEntries(
      Object.entries(real.data.judgments || {})
        .map(([field, value]) => [field, safeCleanValue(value, "", 700)] as const)
        .filter(([field, value]) => allowedFields.has(field) && isReviewableAiJudgment(value, evidenceByField.get(field) || "")),
    );
    return {
      provider: providerName(real.provider, real.model),
      fallback: false,
      judgments,
    };
  },

  async _extractKeyInfoFromPaperLegacy(input: { text: string; researchTopic?: string; title?: string; keywords?: string }): Promise<KeyInfo> {
    const quality = assessTextQuality(input.text);
    if (!quality.usable) return lowQualityKeyInfo(quality.reason);

    const text = cleanExtractedText(input.text);
    const candidates = collectKnowledgeNodeCandidates({ text, title: input.title || input.researchTopic, keywords: input.keywords });
    const titleTopic = inferTopicFromTitle(input.title || input.researchTopic);
    const titleLine = safeCleanValue(titleTopic?.title || candidates.find((item) => item.type === "topic")?.title || firstUsefulLine(text), "未识别", 180);
    const methods = inferList(text, methodRules);
    const theories = inferList(text, theoryRules);
    const variableCandidates = candidates.filter((item) => item.type === "variable").map((item) => item.title);
    const sentences = sentenceCandidates(text);
    const topic = input.researchTopic || titleLine;
    const dataSource = text.match(/(?:data|dataset|sample|survey|database|panel|样本|数据来源|调查|问卷|数据库)[^。\n]{0,90}/i)?.[0] || pending;

    return {
      researchTopic: topic === "未识别" ? pending : topic,
      researchObject: text.match(/(?:firms?|households?|students?|farmers?|城市|企业|农户|高校|区域|省份)[^。\n]{0,70}/i)?.[0] || pending,
      researchRegion: text.match(/(?:China|Chinese|中国|省|市|县|region|urban|rural)[^。\n]{0,70}/i)?.[0] || pending,
      dataSources: safeCleanValue(dataSource, pending, 220),
      researchMethods: joinOrPending(methods),
      theoreticalBases: joinOrPending(theories),
      coreVariables: joinOrPending(variableCandidates),
      researchHypotheses: sentences.find((sentence) => /假设|假说|预期|hypothes|H\d/i.test(sentence)) || "待人工确认：未稳定识别研究假设。",
      mainArguments: sentences.find((sentence) => /认为|提出|主张|argue|propose|suggest/i.test(sentence)) || pending,
      secondaryArguments: sentences.find((sentence) => /进一步|同时|此外|机制|路径|渠道|heterogeneity|mechanism|channel/i.test(sentence)) || pending,
      mainFindings: sentences[0] || pending,
      academicContribution: sentences.find((sentence) => /contribution|novel|innovation|创新|贡献/i.test(sentence)) || "待人工确认：请结合引言和贡献段确认学术贡献。",
      researchGaps: sentences.find((sentence) => /gap|不足|局限|较少|缺乏|尚未|future research/i.test(sentence)) || "待人工确认：请结合文献综述和局限性判断研究空白。",
      futureDirections: sentences.find((sentence) => /future research|未来研究|进一步研究|后续研究/i.test(sentence)) || "待人工确认：请结合讨论和结论确认未来方向。",
      innovations: sentences.find((sentence) => /contribution|novel|innovation|创新|贡献/i.test(sentence)) || "需要人工判断：请结合引言和结论确认创新点。",
      limitations: sentences.find((sentence) => /limitation|future research|不足|局限|未来/i.test(sentence)) || "需要人工判断：请结合讨论部分确认局限性。",
      quotableStatements: sentences[0] || "暂未识别到稳定的可引用语句。",
      relevanceToUser: input.researchTopic ? `可从主题、方法和理论三个维度判断其与“${input.researchTopic}”的关系。` : "请先设置你的研究主题，系统可进一步判断相关性。",
      reviewReminder: "这些是 AI 建议字段，确认前请核对标题、摘要、方法和结论原文。",
    };
  },

  async rewriteAcademicText(input: string | RewriteInput, mode?: string, language?: string) {
    const normalized = normalizeRewriteInput(input, mode, language);
    const source = compact(normalized.text, 900);
    if (source) {
      const real = await runAiJson<{ rewrittenText?: string; reason?: string; reviewReminder?: string }>({
        task: "rewrite_academic_text",
        prompt: [
          "请对用户文本进行学术改写，输出 JSON：rewrittenText, reason, reviewReminder。",
          `改写模式：${normalized.mode}`,
          `语言：${normalized.language}`,
          normalized.sourceCitation ? `来源引用：${normalized.sourceCitation}` : "",
          "要求：保持原意；不新增引用；不把 AI 改写标记为原文；如证据不足请提醒人工复核。",
          "原文：",
          normalized.text,
        ]
          .filter(Boolean)
          .join("\n\n"),
        maxTokens: 1600,
      });
      if (real.ok && real.data.rewrittenText) {
        return {
          type: "rewrite",
          provider: providerName(real.provider, real.model),
          mode: normalized.mode,
          language: normalized.language,
          sourceText: normalized.text,
          rewrittenText: real.data.rewrittenText,
          reason: real.data.reason || `根据“${normalized.mode}”模式整理表达；未新增引用、未改变原文出处。`,
          sourceCitation: normalized.sourceCitation,
          isAiGenerated: true,
          reviewStatus: "needs_review",
          reviewReminder: real.data.reviewReminder || "改写内容必须由用户审核，不能标记为原文，也不能替代学术判断。",
        };
      }
    }

    const rewritten = source ? `【AI 改写草稿】${source}` : "【AI 改写草稿】没有可改写文本。";

    return {
      type: "rewrite",
      provider: "mock",
      mode: normalized.mode,
      language: normalized.language,
      sourceText: normalized.text,
      rewrittenText: rewritten,
      reason: `根据“${normalized.mode}”模式整理表达；未新增引用、未改变原文出处。`,
      sourceCitation: normalized.sourceCitation,
      isAiGenerated: true,
      reviewStatus: "needs_review",
      reviewReminder: "改写内容必须由用户审核，不能标记为原文，也不能替代学术判断。",
    };
  },

  async suggestTags(input: { text: string }) {
    const methods = inferList(input.text, methodRules);
    const theories = inferList(input.text, theoryRules);
    const suggestions = Array.from(new Set(["待复核", ...methods.slice(0, 2), ...theories.slice(0, 2)])).map((name) => ({
      name,
      reason: name === "待复核" ? "上传后自动生成，提醒用户核对解析结果。" : "从文本中的理论或方法线索识别。",
    }));

    return { type: "tag_suggestion", suggestions, status: "pending" };
  },

  async suggestFolder(input: { text: string }) {
    const theories = inferList(input.text, theoryRules);
    const methods = inferList(input.text, methodRules);
    const folderName = theories.length ? "理论机制待整理" : methods.length ? "方法与模型待整理" : "自动解析待复核";
    return {
      type: "folder_suggestion",
      folderName,
      reason: "根据文本中较明显的理论或方法线索归档，用户可修改。",
      status: "pending",
    };
  },

  async suggestKnowledgeNodes(input: { text: string }) {
    const quality = assessTextQuality(input.text);
    if (quality.usable) {
      const real = await runAiJson<{ nodes?: KnowledgeNodeSuggestion[]; reviewReminder?: string }>({
        task: "suggest_knowledge_nodes",
        prompt: [
          "你是一名科研知识网络编辑。请把论文精读结果转成可长期积累的知识网络节点，输出 JSON：nodes, reviewReminder。",
          "nodes 每项必须包含 title, nodeType, reason, confidence。title 必须是 2-18 个字的中文学术概念或方法名，例如“交易成本理论”“数字乡村”“双重差分 DID”，不能是整句话。",
          "nodeType 只能使用 topic, subtopic, theory, concept, method, data, variable, finding, debate, gap, quote, representative_paper。",
          "不要把学校、作者、期刊名、基金项目、参考文献、页眉页脚、目录、致谢、乱码、普通年份、普通地名当作节点。",
          "reason 要说明它为什么能成为节点，以及它和这篇文献的关系。confidence 为 0-100；没有稳定证据的节点不要输出。",
          "请从文献文本中建议知识网络节点，输出 JSON：nodes, reviewReminder。",
          "nodes 每项必须包含 title, nodeType, reason, confidence。",
          "nodeType 只能使用 topic, subtopic, theory, concept, method, data, variable, finding, debate, gap, quote, representative_paper。",
          "要求：节点必须是稳定知识点，不要把学校、期刊名、页眉、整段句子或乱码当作节点。",
          "文献文本：",
          input.text,
        ].join("\n\n"),
        maxTokens: 1600,
      });
      const realNodes = real.ok && Array.isArray(real.data.nodes) ? real.data.nodes.filter((node) => node.title && node.nodeType).slice(0, 10) : [];
      if (realNodes.length) {
        return {
          type: "knowledge_node_suggestion",
          provider: real.ok ? providerName(real.provider, real.model) : "mock",
          nodes: realNodes,
          sourceText: compact(input.text, 240),
          status: "pending",
          reviewReminder: real.ok && real.data.reviewReminder ? real.data.reviewReminder : "AI 只提出候选节点，必须由用户确认后才算点亮。",
        };
      }
    }

    const nodes: KnowledgeNodeSuggestion[] = quality.usable
      ? keyInfoCandidates(input.text).map((item) => ({
          title: item.title,
          nodeType: item.type,
          reason: item.reason,
          confidence: item.confidence,
        }))
      : [];

    return {
      type: "knowledge_node_suggestion",
      nodes,
      sourceText: compact(input.text, 240),
      status: "pending",
      reviewReminder: nodes.length ? "AI 只提出候选节点，必须由用户确认后才算点亮。" : `暂未生成节点：${quality.usable ? "没有识别到足够稳定的主题、理论、方法或变量线索。" : quality.reason}`,
    };
  },

  async suggestClaims(input: { text: string }) {
    const quality = assessTextQuality(input.text);
    if (!quality.usable) {
      return {
        type: "claim_suggestion",
        claims: [],
        status: "pending",
        reviewReminder: `暂不推荐证据链：${quality.reason}`,
      };
    }

    const real = await runAiJson<{
      claims?: Array<{ title: string; topic: string; explanation: string; originalText: string; writingUse?: string; credibilityNote?: string }>;
      reviewReminder?: string;
    }>({
      task: "suggest_claims",
      prompt: [
        "你是一名论文证据链编辑。请从论文中提出“可用于写作的候选观点”，并给出可回到原文核对的证据句，输出 JSON：claims, reviewReminder。",
        "claims 每项必须包含 title, topic, explanation, originalText；可包含 writingUse, credibilityNote。",
        "title 必须是 AI 概括后的学术判断，不要直接复制原文。explanation 用中文解释这条观点能说明什么。originalText 必须是原文中的短证据句或短段落，最多 220 字。",
        "writingUse 只能从“引言、文献综述、理论机制、方法说明、结果讨论、研究不足”中选择。credibilityNote 要说明证据是否直接、是否仍需核对页码。",
        "不要把参考文献、致谢、作者贡献、基金项目、页眉页脚、目录、图表噪声或 OCR 乱码当作观点或证据。",
        "请从文献文本中推荐观点-证据链候选，输出 JSON：claims, reviewReminder。",
        "claims 每项必须包含 title, topic, explanation, originalText，可选 writingUse, credibilityNote。",
        "要求：originalText 必须来自原文；不要编造页码、DOI、作者或文献；每条观点要短而清楚。",
        "文献文本：",
        input.text,
      ].join("\n\n"),
      maxTokens: 1800,
    });
    const realClaims = real.ok && Array.isArray(real.data.claims) ? real.data.claims.filter((claim) => claim.title && claim.originalText).slice(0, 6) : [];
    if (realClaims.length) {
      return {
        type: "claim_suggestion",
        provider: real.ok ? providerName(real.provider, real.model) : "mock",
        claims: realClaims,
        status: "pending",
        reviewReminder: real.ok && real.data.reviewReminder ? real.data.reviewReminder : "系统只推荐来自原文的候选证据，不生成虚假页码、DOI 或引用。",
      };
    }

    const sentence = sentenceCandidates(input.text)[0];
    return {
      type: "claim_suggestion",
      claims: sentence
        ? [
            {
              title: `待确认观点：${sentence.slice(0, 42)}`,
              topic: firstUsefulLine(input.text) || "待命名主题",
              explanation: "该句可作为证据链候选，请用户确认观点表述、页码和适用位置。",
              originalText: sentence,
            },
          ]
        : [],
      status: "pending",
      reviewReminder: "系统只推荐来自原文的候选证据，不生成虚假页码、DOI 或引用。",
    };
  },

  async interpretEvidence(input: {
    originalText: string;
    paperTitle?: string;
    researchTopic?: string;
    contextBefore?: string;
    contextAfter?: string;
    writingUse?: string;
  }) {
    const originalText = safeCleanValue(input.originalText, "", 900);
    const quality = assessTextQuality(originalText);
    if (!quality.usable) {
      return {
        type: "evidence_interpretation",
        provider: "local",
        fallback: true,
        suggestion: null,
        reviewReminder: `暂时无法形成学术判断：${quality.reason}`,
      };
    }

    const real = await runAiJson<{
      title?: string;
      explanationZh?: string;
      writingUse?: string;
      credibilityNote?: string;
      reviewReminder?: string;
    }>({
      task: "interpret_evidence",
      prompt: [
        "你是一名严谨的中文学术证据编辑。请只解释给定的原文证据句，不扩展原文没有支持的结论。",
        "输出 JSON：title, explanationZh, writingUse, credibilityNote, reviewReminder。",
        "title：用中文概括为一条可检索、可比较的学术判断，18-45字；不能复制或截断原文，不能加‘候选观点’。",
        "explanationZh：用中文说明这句原文直接支持什么判断、不能证明什么，40-120字。",
        "writingUse 只能从‘引言、文献综述、理论机制、方法说明、结果讨论、研究不足’中选择。",
        "credibilityNote：说明这条证据是直接结果、机制、方法、背景还是间接线索，并提醒核对页码和上下文。",
        "不得编造作者、页码、样本、系数、DOI、理论或因果关系。原文是英文时也必须用中文输出 title 和 explanationZh。",
        input.paperTitle ? `论文题名：${safeCleanValue(input.paperTitle, "", 260)}` : "",
        input.researchTopic ? `已确认研究主题：${safeCleanValue(input.researchTopic, "", 180)}` : "",
        input.writingUse ? `用户暂定写作位置：${safeCleanValue(input.writingUse, "", 40)}` : "",
        input.contextBefore ? `上文（只用于理解语境）：${safeCleanValue(input.contextBefore, "", 500)}` : "",
        `唯一允许解释的原文证据：${originalText}`,
        input.contextAfter ? `下文（只用于理解语境）：${safeCleanValue(input.contextAfter, "", 500)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      maxTokens: 900,
    });

    const title = real.ok ? safeCleanValue(real.data.title, "", 90) : "";
    const explanationZh = real.ok ? safeCleanValue(real.data.explanationZh, "", 320) : "";
    const validChineseJudgment =
      /[\u3400-\u9fff]/.test(title) &&
      /[\u3400-\u9fff]/.test(explanationZh) &&
      title.length >= 8 &&
      explanationZh.length >= 20 &&
      !/^(候选观点|待确认观点|原文|研究表明)[:：]?$/i.test(title);

    if (!real.ok || !validChineseJudgment) {
      return {
        type: "evidence_interpretation",
        provider: real.ok ? providerName(real.provider, real.model) : "local",
        fallback: true,
        suggestion: null,
        reviewReminder: real.ok
          ? "真实模型返回的内容没有通过中文学术判断质量检查，已保留原文并等待人工命名。"
          : "真实模型暂时不可用，已保留原文；候选观点不会伪装成 AI 结论。",
      };
    }

    return {
      type: "evidence_interpretation",
      provider: providerName(real.provider, real.model),
      fallback: false,
      suggestion: {
        title,
        explanationZh,
        writingUse: normalizeEvidenceWritingUse(real.data.writingUse || input.writingUse),
        credibilityNote: safeCleanValue(real.data.credibilityNote, "仍需核对原文页码和上下文。", 220),
      },
      reviewReminder: safeCleanValue(real.data.reviewReminder, "AI 只负责概括判断；原文、页码和人工确认仍是正式证据的依据。", 220),
    };
  },

  async findRelatedExcerpts(input: { text: string }) {
    return {
      type: "related_excerpt_suggestion",
      query: input.text,
      strategy: "关键词匹配 + 简单文本相似度",
      reviewReminder: "MVP 先用关键词匹配；后续可替换为向量检索。",
    };
  },

  async extractTheories(text: string) {
    return this.suggestKnowledgeNodes({ text });
  },

  async extractMethods(text: string) {
    return this.identifyMethods({ text });
  },

  async identifyMethods(input: { text: string }) {
    const real = await runAiJson<{ methods?: string[]; evidenceText?: string; reviewReminder?: string }>({
      task: "identify_methods",
      prompt: [
        "请识别论文使用的研究方法，输出 JSON：methods, evidenceText, reviewReminder。",
        "要求：只列出文本中有依据的方法；不确定就返回空数组。",
        "论文文本：",
        input.text,
      ].join("\n\n"),
      maxTokens: 900,
    });
    if (real.ok && Array.isArray(real.data.methods) && real.data.methods.length) {
      return {
        type: "method_identification",
        provider: providerName(real.provider, real.model),
        methods: real.data.methods,
        evidenceText: real.data.evidenceText || compact(input.text, 220),
        status: "pending",
        reviewReminder: real.data.reviewReminder || "方法候选需要对照方法章节确认。",
      };
    }

    const methods = inferList(input.text, methodRules);
    return {
      type: "method_identification",
      methods,
      evidenceText: compact(input.text, 220),
      status: "pending",
      reviewReminder: methods.length ? "方法候选需要对照方法章节确认。" : "暂未识别明确方法。",
    };
  },

  async explainTheory(input: { theoryName: string; context?: string }) {
    const real = await runAiJson<{ explanation?: string; contextFit?: string; status?: string }>({
      task: "explain_theory",
      prompt: [
        "请解释一个理论卡片，输出 JSON：explanation, contextFit, status。",
        `理论名称：${input.theoryName}`,
        input.context ? `文献语境：${input.context}` : "",
        "要求：说明该理论的核心含义、机制、可用于论文的哪个位置；没有文献语境时不要编造代表文献。",
      ]
        .filter(Boolean)
        .join("\n\n"),
      maxTokens: 1000,
    });
    if (real.ok && real.data.explanation) {
      return {
        type: "theory_explanation",
        provider: providerName(real.provider, real.model),
        theoryName: input.theoryName,
        explanation: real.data.explanation,
        contextFit: real.data.contextFit || compact(input.context || "", 180),
        status: real.data.status || "draft",
      };
    }

    return {
      type: "theory_explanation",
      theoryName: input.theoryName,
      explanation: `${input.theoryName} 可作为解释研究机制的理论卡片；请补充定义、代表文献和与你研究问题的关系。`,
      contextFit: compact(input.context || "", 180),
      status: "draft",
    };
  },

  async generateLiteratureMatrix(paperIds: string[]) {
    return {
      type: "literature_matrix",
      provider: "mock",
      paperIds,
      generatedAt: new Date().toISOString(),
      reviewReminder: "矩阵是综述素材，不是论文正文；低质量文本会被标记为待复核。",
    };
  },

  async generateReviewMaterial(input: { paperIds: string[]; researchTopic?: string }) {
    return {
      type: "review_material",
      researchTopic: input.researchTopic || "",
      paperIds: input.paperIds,
      sections: ["主题聚类", "理论脉络", "方法对比", "结论对比", "不足与未来方向"],
      reviewReminder: "只生成结构化素材，不直接生成完整论文。",
    };
  },

  async generateReviewOutline(paperIds: string[], researchTopic: string) {
    return {
      type: "review_outline",
      researchTopic,
      paperIds,
      outline: ["界定研究主题", "梳理理论与机制", "比较数据和方法", "归纳结论、争议与空白"],
      reviewReminder: "提纲需要结合真实文献逐条调整。",
    };
  },

  async comparePapers(input: { paperIds: string[] }) {
    return {
      type: "paper_comparison",
      paperIds: input.paperIds,
      dimensions: ["主题", "理论", "方法", "数据", "结论", "局限"],
      status: "draft",
    };
  },

  async searchLocalLibrary(input: { query: string }) {
    return {
      type: "local_library_search",
      query: input.query,
      strategy: "关键词匹配 + 简单相似度",
      status: "ready",
    };
  },
};
