const PLACEHOLDER_TITLE_RE = /^(?:download|paper|article|untitled|unknown|sr\s*proof|proof)(?:\s*\d+)?$/i;
const PURPOSE_VERB_RE = /(?:旨在|意在|试图|系统分析|深入分析|重点分析|探讨|考察|检验|识别|揭示|提出|构建|梳理|阐释|说明|采用|运用|选取|基于.{0,20}(?:数据|样本|模型|方法)|aims?\s+to|examines?|analy[sz]es?|investigates?|explores?|proposes?|constructs?|uses?)/i;

function clean(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLoose(value) {
  return clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function trimGenericStudySuffix(value) {
  let result = value.replace(/影响效应研究$/, "影响").replace(/影响研究$/, "影响");
  const suffixes = [
    /(?:的)?实证研究$/,
    /(?:的)?案例研究$/,
    /(?:的)?比较研究$/,
    /(?:的)?理论研究$/,
    /(?:的)?研究$/,
    /(?:的)?实证分析$/,
    /(?:的)?比较分析$/,
    /(?:的)?分析$/,
    /(?:的)?探析$/,
    /(?:的)?考察$/,
  ];
  for (const suffix of suffixes) {
    const next = result.replace(suffix, "").trim();
    if (next !== result && normalizeLoose(next).length >= 5) {
      result = next;
      break;
    }
  }
  return result.replace(/影响效应$/, "影响");
}

/**
 * Turn a bibliographic title into a concise research-topic noun phrase without
 * inventing concepts that are absent from the title.
 */
export function abstractResearchTopicFromTitle(value) {
  const original = clean(value)
    .replace(/\.(?:pdf|caj)$/i, "")
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .trim();
  if (!original || PLACEHOLDER_TITLE_RE.test(original)) return "";

  let topic = original
    .replace(/^\((?:脱钩|终稿|校样|全文|网络首发|优先出版)\)\s*/i, "")
    .replace(/^[^—–-]{1,48}\s+-\s+\d{4}\s+-\s+(?=[A-Za-z])/, "")
    .replace(/_[^_]{1,28}$/, "")
    .replace(/\bAI\s*\+\s*(?=[\u4e00-\u9fff])/gi, "人工智能")
    .replace(/人工智能\s*\+\s*/g, "人工智能")
    .replace(/^\s*[一二三四五六七八九十0-9]+[、.．]\s*/, "")
    .trim();

  const dash = topic.match(/^(.{4,80}?)(?:——|—|–)\s*(.+)$/);
  if (dash && /^(?:基于|来自|以|从|兼论|一个)|(?:视角|证据|案例|检验|数据)/.test(dash[2])) topic = dash[1].trim();

  const colon = topic.match(/^(.{4,80}?)[：:]\s*(.+)$/);
  if (colon && /^(?:基于|来自|以|从|兼论|一个)|(?:视角下|经验证据|案例证据|实证检验)/.test(colon[2])) topic = colon[1].trim();

  const structuralSuffix = topic.match(
    /^(.{4,72}?)的(?:逻辑基础|理论逻辑|现实基础|内在逻辑|作用逻辑|现实梗阻|现实困境|发展困境|实践困境|困境摆脱|制约因素)(?:[、，与及].{0,48})?$/,
  );
  if (structuralSuffix) topic = structuralSuffix[1].trim();

  topic = trimGenericStudySuffix(topic)
    .replace(/^(.{2,28})的风险和共担风险偏好$/, "$1风险与共担风险偏好")
    .replace(/[：:———–\-、，,；;。.!?？！\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (normalizeLoose(topic).length < 4) return original;
  if (topic.length > 90) {
    const firstClause = topic.split(/[：:；;。.!?？！]/)[0]?.trim();
    if (firstClause && normalizeLoose(firstClause).length >= 5 && firstClause.length <= 90) return firstClause;
  }
  return topic.slice(0, 90);
}

export function isTitleDerivedTopicPaste(topic, title) {
  const value = clean(topic);
  const source = clean(title);
  if (!value || !source || normalizeLoose(value) !== normalizeLoose(source)) return false;
  const abstracted = abstractResearchTopicFromTitle(source);
  return Boolean(abstracted && normalizeLoose(abstracted) !== normalizeLoose(source));
}

/** A research object must be a compact entity/phenomenon label, not an aim sentence. */
export function normalizeResearchObjectCandidate(value) {
  const text = clean(value)
    .replace(/^(?:研究对象|分析对象|样本对象)\s*[：:]\s*/i, "")
    .replace(/[。.!?？！]+$/g, "")
    .trim();
  if (!text || /^(?:待人工确认|未识别|未稳定识别|暂无|不适用)/.test(text)) return "";
  if (text.length > 48 || PURPOSE_VERB_RE.test(text)) return "";
  if (/[。.!?？！]/.test(text) || /(?:本文|本研究|文章|作者).{0,8}(?:研究|分析|认为|发现|提出)/.test(text)) return "";
  if (/^(?:研究|分析|探讨|识别|提出|构建|揭示|检验)/.test(text)) return "";
  return text;
}
