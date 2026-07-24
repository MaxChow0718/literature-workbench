function clean(value, max = 320) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function trimEnding(value) {
  return clean(value, 420).replace(/[。；;，,：:\s]+$/g, "");
}

function ensureSentence(value) {
  const text = trimEnding(value);
  return text ? `${text}。` : "";
}

function isReviewedSource(source) {
  return Boolean(source?.decision && source.decision !== "unreviewed");
}

function pageLabel(source) {
  if (!source?.pageNumber) return "页码待核";
  return isReviewedSource(source)
    ? `第 ${source.pageNumber} 页`
    : `第 ${source.pageNumber} 页（自动定位，待核）`;
}

function sourceLabel(source) {
  const year = clean(source.year, 20) || "年份待核";
  return `${clean(source.paperTitle, 120) || "未命名文献"}（${year}，${pageLabel(source)}）`;
}

function firstAuthor(source) {
  const authors = clean(source?.authors, 100)
    .split(/[、,，;；]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (authors.length) return authors.length > 1 ? `${authors[0]}等` : authors[0];
  const title = clean(source?.paperTitle, 28) || "该文献";
  return `《${title}》`;
}

function inlineCitation(source) {
  const year = clean(source?.year, 20);
  return year && year !== "年份待核" ? `${firstAuthor(source)}（${year}）` : firstAuthor(source);
}

function evidenceMeaning(source) {
  const explanation = clean(source?.explanation, 320);
  const original = clean(source?.originalText, 320);
  const candidate = explanation || original;
  return trimEnding(
    candidate
      .replace(/^证据\s*\d+\s*\/\s*\d+\s*来自《[^》]+》(?:（[^）]*）)?[，,。：:\s]*/u, "")
      .replace(/^该(?:原文|证据|句)(?:表明|说明|提示|显示)?[：:\s]*/u, "")
      .replace(/^它(?:表明|说明|提示|显示)[：:\s]*/u, "")
      .replace(/[；;]\s*在“[^”]+”(?:综合|判断|比较)?中承担[^。；;]*[。；;]?$/u, "")
      .replace(/[；;]\s*正式写作前[^。]*[。]?$/u, "")
      .replace(/[，,；;]\s*(?:适合|可用于|可作为|用于)(?:支撑|说明|讨论)?[^。；;]*[。]?$/u, ""),
  );
}

function evidenceClause(source, index) {
  const meaning = evidenceMeaning(source);
  if (!meaning) return `${inlineCitation(source)}提供了第 ${index + 1} 条待核原文线索`;
  if (/^(?:提供|补充|直接说明|直接支持|揭示|发现|显示|证实|报告|识别|强调)/u.test(meaning)) {
    return `${inlineCitation(source)}的研究${meaning}`;
  }
  if (/^(?:研究|实证研究|结果|分析)(?:发现|表明|显示|说明|提示)/u.test(meaning)) {
    return `${inlineCitation(source)}的${meaning}`;
  }
  const verb = index === 0 ? "指出" : index === 1 ? "进一步表明" : "则从另一研究情境说明";
  return `${inlineCitation(source)}${verb}，${meaning}`;
}

function compactBoundary(value, sourceCount) {
  const boundary = trimEnding(value)
    .replace(/^适用边界[：:\s]*/u, "")
    .replace(/^当前由/u, "现有材料由");
  return boundary || `现有材料只覆盖 ${sourceCount} 篇本地文献，尚需核对样本、方法、研究情境与反向证据`;
}

function candidateParagraph(item) {
  const sources = (item.evidence || []).slice(0, 4);
  const judgement = trimEnding(item.statement);
  const title = clean(item.title, 100);
  const evidenceClauses = sources.map(evidenceClause);
  const evidenceText = evidenceClauses.length ? `${evidenceClauses.join("；")}。` : "尚缺可回溯的跨文献原文证据。";
  const boundaryText = compactBoundary(item.boundary, new Set(sources.map((source) => source.paperId)).size);
  const draft = [
    `围绕“${title}”，现有文献形成了一个仍需核验的初步判断：${ensureSentence(judgement)}`,
    evidenceText,
    `综合来看，上述材料在当前文献范围内构成交叉参照，但${ensureSentence(boundaryText)}`,
  ].join("");

  return {
    id: item.id,
    title,
    judgement,
    draft,
    paragraph: draft,
    parts: {
      judgement: `AI 学术判断：${ensureSentence(judgement)}`,
      evidence: `交叉证据：${evidenceText}`,
      boundary: `适用边界：${ensureSentence(boundaryText)}`,
    },
    evidence: sources.map((source) => ({
      paperId: source.paperId,
      paperTitle: clean(source.paperTitle, 160),
      authors: clean(source.authors, 120),
      year: clean(source.year, 20),
      pageNumber: source.pageNumber || null,
      pageLabel: pageLabel(source),
      originalText: clean(source.originalText, 360),
      explanation: clean(source.explanation, 220),
      decision: source.decision || "unreviewed",
      sourceLabel: sourceLabel(source),
    })),
    confirmed: item.status === "confirmed",
    blockers: Array.from(new Set(item.reasons || [])).slice(0, 5),
    verificationHref: item.verificationHref || "",
  };
}

function paragraphQualityIssue(value) {
  const text = clean(value, 1200);
  if (!text) return "段落为空";
  if (/�|\u0000|evidenceSnippets|sourceBoundary|```|(?:候选观点\s*){2,}/i.test(text)) return "段落含乱码或内部结构字段";
  if (/(.{12,40})\1/u.test(text)) return "段落存在明显重复表达";
  if (/^(?:围绕|关于)“?[^”]{0,40}”?，现有材料可将“[^”]+”作为/.test(text)) return "段落仍是模板化套话";
  return "";
}

export function buildSubmissionCandidate(synthesis = {}) {
  const sourceItems = [...(synthesis.confirmed || []), ...(synthesis.pending || [])];
  const eligible = sourceItems.filter((item) => item?.coherent !== false && item?.paperCount >= 2 && item?.evidenceCount >= 2);
  const paragraphs = eligible.slice(0, 6).map(candidateParagraph);
  const evidence = eligible.flatMap((item) => item.evidence || []);
  const autoPageRatio = evidence.length ? evidence.filter((item) => item.pageNumber).length / evidence.length : 0;
  const verifiedPageRatio = evidence.length
    ? evidence.filter((item) => item.pageNumber && isReviewedSource(item)).length / evidence.length
    : 0;
  const reviewedRatio = evidence.length ? evidence.filter(isReviewedSource).length / evidence.length : 0;
  const confirmedCount = paragraphs.filter((item) => item.confirmed).length;
  const sourcePaperCount = new Set(evidence.map((item) => item.paperId).filter(Boolean)).size;
  const paragraphIssues = paragraphs.map((item) => paragraphQualityIssue(item.draft)).filter(Boolean);
  let score = Math.max(
    8,
    Math.min(
      96,
      Math.round(
        18 +
        Math.min(30, paragraphs.length * 9) +
        autoPageRatio * 6 +
        verifiedPageRatio * 10 +
        reviewedRatio * 14 +
        Math.min(18, confirmedCount * 6),
      ),
    ),
  );
  if (paragraphIssues.length) score = Math.min(score, 55);
  const blockers = [];
  if (!paragraphs.length) blockers.push("还没有至少由两篇独立文献支撑的跨文献判断");
  if (paragraphs.length < 3) blockers.push(`可组织的跨文献段落只有 ${paragraphs.length} 条，完整综述至少需要 3 条稳定主线`);
  if (autoPageRatio < 0.8) blockers.push(`自动定位页码覆盖率 ${Math.round(autoPageRatio * 100)}%，需先补到 80% 以上`);
  if (verifiedPageRatio < 0.8) blockers.push(`人工核对页码覆盖率 ${Math.round(verifiedPageRatio * 100)}%，自动定位页码不能直接用于投稿`);
  if (reviewedRatio < 0.7) blockers.push(`证据角色核验率 ${Math.round(reviewedRatio * 100)}%，需要区分直接支持、边界和反向证据`);
  if (confirmedCount < Math.min(3, paragraphs.length || 3)) blockers.push(`只有 ${confirmedCount} 条跨文献判断经过用户确认`);
  if (paragraphIssues.length) blockers.push(`${paragraphIssues.length} 个候选段落未通过语言与结构检查：${Array.from(new Set(paragraphIssues)).join("、")}`);
  const status = !paragraphs.length ? "blocked" : score >= 85 && confirmedCount >= 3 && !paragraphIssues.length ? "review_ready" : "preflight";
  const firstPending = paragraphs.find((item) => !item.confirmed) || paragraphs[0];
  return {
    status,
    score,
    label: status === "review_ready" ? "已具备投稿前精修基础" : status === "preflight" ? "待核验候选段落" : "尚未形成可写综述",
    summary: paragraphs.length
      ? `系统已把 ${paragraphs.length} 条跨文献判断写成连贯候选段落，覆盖 ${sourcePaperCount} 篇独立文献；其中 ${confirmedCount} 条已经用户确认。`
      : "系统没有用单篇摘要或 AI 草稿硬凑综述，需先补充可定位原文和跨文献支撑。",
    paragraphs,
    metrics: {
      paragraphCount: paragraphs.length,
      sourcePaperCount,
      confirmedCount,
      autoPageRatio: Math.round(autoPageRatio * 100),
      verifiedPageRatio: Math.round(verifiedPageRatio * 100),
      reviewedEvidenceRatio: Math.round(reviewedRatio * 100),
    },
    blockers: Array.from(new Set(blockers)).slice(0, 6),
    nextAction: firstPending?.verificationHref
      ? `先核验“${firstPending.title}”的判断、证据作用和页码，再自动重写本段。`
      : blockers[0] || "进入投稿前精修：补正式引用、统一概念、检查反例并进行语言润色。",
    sourcePolicy: "候选正文只使用能回到当前 PDF 或摘要定位的材料；自动定位页码会标为待核，人工确认前不计入正式引用。",
  };
}
