const OWN_STUDY_RE = /本文|本研究|本论文|本篇|本项研究|作者(?:提出|构建|发现|检验)|this\s+(?:paper|study|article|research)|the\s+present\s+study|our\s+(?:study|analysis|results?|findings?)/i;
const PRIOR_RESEARCH_RE = /现有研究|已有研究|既有研究|相关研究|既有文献|现有文献|相关文献|国内外研究|学界|previous\s+stud(?:y|ies)|prior\s+research|existing\s+(?:research|literature|studies)|the\s+literature/i;
const RESULT_RE = /结果表明|研究发现|结果显示|实证结果|回归结果|检验结果|本文发现|结果证实|结果说明|显著(?:提高|降低|促进|抑制|影响)|results?\s+(?:show|indicate|suggest|reveal|demonstrate)|findings?\s+(?:show|indicate|suggest|reveal)|we\s+(?:find|show)|our\s+(?:results?|findings?)|(?:was|were)\s+identified\s+as|as\s+expected|\d+(?:\.\d+)?%\s+(?:higher|lower)|achiev(?:e|es|ed)\s+.{0,24}(?:higher|lower)/i;
const ARGUMENT_RE = /本文(?:认为|指出|提出|主张|论证|强调|阐明|构建)|本研究(?:认为|指出|提出|表明)|核心观点|主要观点|能够|可以|有助于|this\s+(?:paper|study|article)\s+(?:argues?|proposes?|develops?|provides?|outlines?|shows?|demonstrates?)|we\s+(?:argue|propose|show|demonstrate)|\b(?:can|could|may)\s+(?:be|meet|increase|decrease|improve|reduce|promote|affect)/i;
const CONTRIBUTION_RE = /创新点|创新之处|边际贡献|学术贡献|理论贡献|实践贡献|本文(?:拓展|扩展|补充|丰富|改进|构建|首次|创新)|本研究(?:拓展|扩展|补充|丰富|改进|首次|创新)|contribut(?:e|es|ion|ions)|novel|innovation|innovations|extends?|supplements?|adds?\s+to\s+the\s+literature|extended\s+.{0,30}framework\s+proved\s+applicable\s+and\s+useful/i;
const POSITIONED_CONTRIBUTION_RE = /(?:鲜有研究|较少(?:关注|讨论|检验|考察|研究)|尚未(?:研究|检验|解释|讨论|关注)).{0,260}(?:基于此|针对(?:上述|这一)?(?:不足|问题)?).{0,80}(?:本文|本研究).{0,180}(?:提出|构建|纳入|识别|检验)/i;
const OWN_LIMITATION_RE = /本文.{0,40}(?:局限|不足|限制|未能|未纳入|无法)|本研究.{0,40}(?:局限|不足|限制|未能|未纳入|无法)|本论文.{0,40}(?:局限|不足|限制|未能|未纳入|无法)|研究样本.{0,20}(?:有限|不足)|样本(?:仅|只|局限于|限制在)|数据(?:仅|只|不足|有限)|横截面数据|外推.{0,16}(?:受限|谨慎)|limitation(?:s)?\s+of\s+(?:this|the)\s+study|this\s+study\s+(?:is|was)\s+limited|our\s+study\s+(?:is|was)\s+limited|limited\s+(?:sample|data)|cannot\s+be\s+used\s+to\s+predict|caveats?\s+in\s+this\s+research|beyond\s+the\s+scope\s+of\s+this\s+paper|not\s+been\s+tested\s+under\s+actual\s+production\s+conditions/i;
const GAP_RE = /研究空白|文献空白|研究不足|较少(?:关注|讨论|检验|考察|研究)|缺乏研究|鲜有研究|尚未(?:研究|检验|解释|讨论|关注)|仍不清楚|仍有争议|有待回答|not\s+well\s+understood|remain(?:s)?\s+unclear|underexplored|little\s+is\s+known|few\s+studies|research\s+gap|lack\s+of\s+(?:research|evidence|studies)|has\s+not\s+been\s+(?:examined|tested|studied)/i;
const FUTURE_RE = /未来研究|后续研究|进一步研究|未来可|后续可|后续应|有待进一步(?:研究|检验|考察)|值得进一步(?:研究|检验)|future\s+research|further\s+research|future\s+studies|further\s+studies|future\s+work|should\s+be\s+examined\s+in\s+future/i;
const POLICY_RE = /政策建议|政府应|相关部门应|应当(?:完善|加强|建立|健全|推进|提高|加快)|建议(?:完善|加强|建立|健全|推进|提高|加快)|policy\s*makers?\s+should|government\s+should/i;
const METHOD_RE = /研究方法|采用.{0,30}(?:模型|方法|回归|调查|访谈|实验)|问卷调查|实地调查|模型设定|识别策略|method|model|regression|survey|questionnaire|interview|experiment/i;
const THEORY_RE = /理论基础|理论框架|分析框架|基于.{0,24}理论|借鉴.{0,24}理论|theor(?:y|ies|etical)|conceptual\s+framework/i;
const VARIABLE_RE = /核心变量|被解释变量|解释变量|控制变量|中介变量|调节变量|变量定义|指标测度|variable|dependent\s+variable|independent\s+variable|mediator|moderator/i;
const HYPOTHESIS_RE = /(?:研究)?假设\s*(?:H?\d+|[一二三四五六七八九十]+)?|hypoth(?:esis|eses|esi[sz](?:e|ed)?)|\bH\d+\s*[:：.)]/i;

export const ROLE_SENSITIVE_KEY_INFO_FIELDS = new Set([
  "theoreticalBases",
  "coreVariables",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
]);

export function evidenceRoleIssue(field, sourceText) {
  const text = String(sourceText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "没有可核对的原文证据";
  if (!ROLE_SENSITIVE_KEY_INFO_FIELDS.has(field)) return "";

  switch (field) {
    case "researchMethods":
      return METHOD_RE.test(text) ? "" : "原文没有明确说明本文采用的方法或识别策略";
    case "theoreticalBases":
      return THEORY_RE.test(text) || /(?:extended|expanded|modified)\s+(?:the\s+)?(?:TPB|planned behavio[u]?r).{0,40}(?:framework|model|theory)/i.test(text)
        ? ""
        : "原文只提到概念或机制，没有明确把它作为理论或分析框架";
    case "coreVariables":
      return VARIABLE_RE.test(text) ||
        HYPOTHESIS_RE.test(text) ||
        /(?:in the optimization|the model (?:evaluates?|compares?)|we (?:evaluate|compare)|comparison of|decision dimensions?|objective (?:function|of (?:the )?model)|model (?:dimensions?|objective)|cost savings)/i.test(text)
        ? ""
        : "原文没有明确的变量定义、研究假设、指标测度或模型维度说明";
    case "researchHypotheses":
      return HYPOTHESIS_RE.test(text) ? "" : "原文没有明确提出可编号或可检验的研究假设";
    case "mainArguments":
      return ARGUMENT_RE.test(text) || RESULT_RE.test(text) ? "" : "原文是背景描述，尚未出现作者主张或本研究结果";
    case "secondaryArguments":
      return /机制|路径|渠道|异质性|边界条件|中介|调节|mechanism|channel|pathway|heterogeneity|mediat|moderat/i.test(text) || RESULT_RE.test(text)
        ? ""
        : "原文没有出现机制、路径、异质性或补充结果";
    case "mainFindings":
      return RESULT_RE.test(text) ? "" : "原文没有明确的结果、发现或结论信号";
    case "academicContribution":
    case "innovations":
      return (CONTRIBUTION_RE.test(text) || POSITIONED_CONTRIBUTION_RE.test(text)) && (OWN_STUDY_RE.test(text) || /present\s+study|these\s+findings|extended\s+.{0,30}framework\s+proved/i.test(text))
        ? ""
        : "原文没有明确说明本研究新增了什么，不能把致谢、方法过程或一般结果当作创新";
    case "researchGaps": {
      const explicitGap = GAP_RE.test(text);
      const ownsGap = PRIOR_RESEARCH_RE.test(text) || /little\s+is\s+known|few\s+studies|research\s+gap|not\s+well\s+understood|remain(?:s)?\s+unclear/i.test(text);
      return explicitGap && ownsGap ? "" : "原文没有明确指出既有研究缺少什么；本研究自身局限不能替代研究空白";
    }
    case "futureDirections":
      if (POLICY_RE.test(text) && !FUTURE_RE.test(text)) return "原文是政策建议，不是后续学术研究方向";
      return FUTURE_RE.test(text) ? "" : "原文没有明确提出未来或进一步研究任务";
    case "limitations":
      if (PRIOR_RESEARCH_RE.test(text) && !OWN_LIMITATION_RE.test(text)) return "原文讨论的是既有研究不足，不是本文自身局限";
      return OWN_LIMITATION_RE.test(text) ? "" : "原文没有明确说明本研究在样本、数据、方法、测度或外推上的边界";
    default:
      return "";
  }
}

export function isEvidenceRoleCompatible(field, sourceText) {
  return !evidenceRoleIssue(field, sourceText);
}
