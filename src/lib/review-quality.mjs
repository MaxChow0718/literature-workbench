const pendingPattern = /^(?:待确认|待补充|待核对|未识别|暂缺|无|不详)$/;

const generatedEvidencePlaceholderPatterns = [
  /^AI\s*摘要草稿[：:]/i,
  /结论状态[：:]\s*(?:尚未|未能|暂无)/i,
  /尚未在(?:摘要|结果|结论|正文)[^。；;]{0,32}(?:稳定定位|定位到)/,
  /系统根据已解析字段生成的候选摘录/,
  /(?:当前|暂时)没有(?:找到|定位到)[^。；;]{0,28}原文(?:证据|句子|依据)/,
  /需要(?:回到|前往)(?:摘要|结果|结论|正文)[^。；;]{0,24}(?:核对|补证)/,
];

function clean(value, max = 180) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Keep file-system and import artefacts out of review prose without mutating
 * the stored bibliographic record. The review may still link back to the
 * original paper for correction.
 */
export function normalizeReviewPaperTitle(value) {
  let title = String(value ?? "")
    .normalize("NFKC")
    .replace(/\.pdf$/i, "")
    .replace(/^[（(](?:脱钩|修改稿|终稿|定稿)[）)]\s*/u, "")
    .trim();

  const zoteroFilename = title.match(/^[^-—]{1,42}\s*[-—]\s*(?:19|20)\d{2}\s*[-—]\s*(.{8,})$/u);
  if (zoteroFilename?.[1]) title = zoteroFilename[1].trim();

  title = title
    .replace(/[＿_]\s*(?:[A-Za-z][A-Za-z .'-]{1,48}|[\u3400-\u9fff·]{2,12})(?:等)?$/u, "")
    .replace(/农民增收入/g, "农民增收")
    .replace(/^农民增收\s*[-—–_:：]\s*(?=.{0,48}农民(?:持续)?增收)/u, "")
    .replace(/\s+([，。；：！？])/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();

  return title || "未命名文献";
}

export function uniqueReviewPaperTitles(values, max = 16) {
  const seen = new Set();
  const result = [];
  for (const value of values || []) {
    const title = normalizeReviewPaperTitle(value);
    const key = title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(title);
    if (result.length >= max) break;
  }
  return result;
}

export function buildReviewCorpusBoundary(titles = []) {
  const normalized = uniqueReviewPaperTitles(titles, Math.max(1, titles.length));
  let chineseTitleCount = 0;
  let englishTitleCount = 0;
  let mixedTitleCount = 0;

  for (const title of normalized) {
    const chineseChars = title.match(/[\u3400-\u9fff]/g)?.length || 0;
    const latinChars = title.match(/[A-Za-z]/g)?.length || 0;
    if (chineseChars && latinChars && latinChars >= Math.max(4, chineseChars * 0.75)) mixedTitleCount += 1;
    else if (chineseChars) chineseTitleCount += 1;
    else if (latinChars) englishTitleCount += 1;
  }

  const parts = [
    chineseTitleCount ? `中文题名 ${chineseTitleCount} 篇` : "",
    englishTitleCount ? `英文题名 ${englishTitleCount} 篇` : "",
    mixedTitleCount ? `中英混合题名 ${mixedTitleCount} 篇` : "",
  ].filter(Boolean);
  const languageSummary = parts.length ? `按题名字符初步识别为${parts.join("、")}` : "题名语言暂不能稳定识别";
  return `本次范围共 ${normalized.length} 篇去重后的本地文献，${languageSummary}。该统计只描述当前选入文献，不能证明已经穷尽中文或英文研究。`;
}

function clipReviewSentence(value, max = 420) {
  const text = clean(value, Math.max(max * 2, 900));
  if (text.length <= max) return text;
  const clipped = text.slice(0, max + 1);
  const boundary = Math.max(clipped.lastIndexOf("。"), clipped.lastIndexOf("；"), clipped.lastIndexOf("？"), clipped.lastIndexOf("！"));
  return `${(boundary >= Math.floor(max * 0.55) ? clipped.slice(0, boundary + 1) : clipped.slice(0, max)).trim()}……`;
}

function substantiveGapJudgement(value, fallback) {
  const sentences = String(value || "")
    .split(/(?<=[。！？；])/u)
    .map((item) => item
      .replace(/^候选判断(?:[（(][^）)]*[）)])?[：:]?\s*/u, "")
      .replace(/当前只能作为检索和精读问题[^。！？；]*[。！？；]?$/u, "")
      .replace(/请按下方核验任务[^。！？；]*[。！？；]?$/u, "")
      .trim())
    .filter(Boolean)
    .filter((item) => !/^(?:系统判断|CSSCI\s*闸门|判断依据|主要风险)/i.test(item))
    .filter((item) => !/(?:目前由主题聚类|由主题聚类、关键字段|不能直接写成领域空白|尚缺人工复核、反例文献)/.test(item));
  return clipReviewSentence(sentences.slice(0, 2).join(""), 360) || fallback;
}

export function sanitizeReviewContributionClaim(value, fallback = "") {
  const text = clean(value, 360);
  const safeFallback = clean(fallback, 300) || "潜在贡献在于整合现有理论、方法与证据边界";
  if (!text) return safeFallback;
  if (/(?:首次|首创|开创性|填补(?:了)?(?:国内外|国内|学界)?空白|尚无(?:任何)?研究|前所未有|唯一(?:的)?研究)/u.test(text)) {
    return `${safeFallback}（首创性尚未验证，需通过系统检索确认。）`;
  }
  return text;
}

function reviewClauses(value) {
  return clean(value, 900)
    .replace(/(?:系统判断|CSSCI\s*闸门|判断依据|主要风险)[：:][^。！？；]*[。！？；]?/giu, " ")
    .replace(/([。！？；])/g, "$1\n")
    .replace(/(但是|但|然而|不过|与此同时|仍然|仍|尚未|尚|未能|缺少)/g, "\n$1")
    .split(/\n+/)
    .map((item) => item.trim().replace(/^[，、；;]+|[，、；;]+$/g, ""))
    .filter((item) => item.length >= 8);
}

function firstMatchingClause(clauses, pattern) {
  return clauses.find((item) => pattern.test(item)) || "";
}

function clearResearchQuestion(gap, title, cluster) {
  const suggested = clipReviewSentence(gap.suggestedQuestion, 280)
    .replace(/^(?:待核验|候选问题|研究问题|AI\s*检索假设)[：:]\s*/iu, "")
    .trim();
  const questionSignal = /(如何|为何|为什么|是否|能否|何种|哪些|多大|影响|作用|机制|关系|差异|边界|条件|路径|效应)/u;
  if (suggested.length >= 12 && questionSignal.test(suggested)) {
    return /[？?]$/.test(suggested) ? suggested.replace(/\?$/, "？") : `${suggested}？`;
  }
  const titleQuestion = title.replace(/^(?:待核验|AI\s*检索假设)[：:]\s*/iu, "").trim();
  if (titleQuestion.length >= 12 && questionSignal.test(titleQuestion)) {
    return /[？?]$/.test(titleQuestion) ? titleQuestion.replace(/\?$/, "？") : `${titleQuestion}？`;
  }
  const fallback = buildReviewGapTitle(cluster, titleQuestion);
  return /[？?]$/.test(fallback) ? fallback.replace(/\?$/, "？") : `${fallback}？`;
}

/**
 * Present one research-gap decision once. The API stores richer audit fields,
 * but researchers should not have to read the same gate, boundary and action
 * under five different labels.
 */
export function buildCompactReviewGapPresentation(gap = {}) {
  const title = clean(gap.title, 180) || "待核验研究方向";
  const cluster = clean(gap.cluster, 100) || "当前主题";
  const score = Number.isFinite(gap.maturityScore) ? Math.max(0, Math.min(100, Math.round(gap.maturityScore))) : 0;
  const label = clean(gap.maturityLabel, 60) || (gap.evidenceLevel === "high" ? "可写主线" : gap.evidenceLevel === "medium" ? "候选方向" : "阅读任务");
  const formalParagraphReady = Boolean(gap.formalParagraphReady);
  const fatalRisks = Array.isArray(gap.cssciReviewGate?.fatalRisks) ? gap.cssciReviewGate.fatalRisks : [];
  const missingLiterature = Array.isArray(gap.missingLiterature) ? gap.missingLiterature : [];
  const unresolved = Array.from(new Set([
    ...fatalRisks.map((item) => clean(item, 180)).filter(Boolean),
    ...missingLiterature.map((item) => `缺少${clean(item, 120)}`).filter((item) => item !== "缺少"),
  ])).slice(0, 4);
  if (!formalParagraphReady && !unresolved.length) unresolved.push("尚未绑定经用户确认的跨文献判断");

  const designParts = gap.evidenceLevel === "low" || /跨主题检索假设/.test(String(gap.cluster || ""))
    ? []
    : [gap.feasibleDesign, gap.dataAndMethod]
        .map((item) => clean(item, 360).replace(/^建议方案（未验证）[：:]?\s*/u, ""))
        .filter(Boolean);

  const judgement = substantiveGapJudgement(
    gap.whyGap,
    formalParagraphReady
      ? `当前证据已支持把“${title}”作为综述主线，但仍需核对适用边界。`
      : `${cluster}文献已形成一定规模，但现有材料尚未完成对“${title}”的跨文献比较，也缺少足够的反例或边界证据。`,
  );
  const clauses = reviewClauses(judgement);
  const directContrast = judgement.match(/(?:但是|但|然而|不过|与此同时)[，,\s]*[^。！？；]*(?:仍然|仍|尚未|尚|未能|不清楚|不明确|不足|缺少|缺乏|未被|没有系统)[^。！？；]*/u);
  const directKnown = directContrast?.index && directContrast.index > 0 ? judgement.slice(0, directContrast.index).replace(/[，,；;\s]+$/u, "") : "";
  const contrastIndex = clauses.findIndex((item) => /^(?:但是|但|然而|不过|与此同时|仍然|仍|尚未|尚|未能|缺少)|(?:尚未|仍不|仍未|不清楚|不明确|不足|缺少|缺乏|未被|没有系统)/u.test(item));
  const knownClause = directKnown
    || firstMatchingClause(clauses.slice(0, contrastIndex >= 0 ? contrastIndex : clauses.length), /(?:已有|现有|既有|文献|研究|证据|发现|表明|讨论|关注|解释)/u)
    || clauses.find((item, index) => index !== contrastIndex && !/(?:不足|缺少|缺乏|尚未|仍未|不清楚)/u.test(item))
    || "当前文献库已出现与该问题相关的研究线索，但还没有形成可直接引用的跨文献共识。";
  const firstUnknownClause = (contrastIndex >= 0 ? clauses[contrastIndex] : "")
    || firstMatchingClause(clauses, /(?:尚未|仍不|仍未|不清楚|不明确|不足|缺少|缺乏|未被|没有系统)/u);
  const followingBoundaryClause = contrastIndex >= 0 && /^(?:仍然|仍|尚未|尚|未能|缺少)/u.test(clauses[contrastIndex + 1] || "")
    ? clauses[contrastIndex + 1]
    : "";
  const unknownClause = directContrast?.[0] || [firstUnknownClause, followingBoundaryClause].filter(Boolean).join("，")
    || `现有材料还不能回答“${title}”涉及的作用关系、适用对象和边界条件。`;
  const knownIsEvidenceBased = formalParagraphReady || (
    /(?:发现|表明|显示|影响|促进|抑制|降低|提高|作用|机制|效应|关系)/u.test(knownClause)
    && !/(?:已有|现有|当前).{0,32}\d+\s*篇.{0,24}(?:文献|材料|本地库|进入)/u.test(knownClause)
  );
  const honestKnownClause = knownIsEvidenceBased
    ? knownClause
    : `${cluster}当前有相关文献进入候选池，但尚未形成经用户核验的跨文献共识。`;
  const significance = clipReviewSentence(gap.whyTopJournal, 260)
    || `只有把这一未回答问题说清，才能判断现有结论能否推广，并形成区别于重复验证的增量贡献。`;
  const question = clearResearchQuestion(gap, title, cluster);
  const verification = gap.evidenceLevel === "low"
    ? clipReviewSentence(gap.verificationAction || gap.nextEvidence?.[0], 280) || "先补两篇直接相关文献和可定位原文，再判断这个空白是否成立。"
    : clipReviewSentence(gap.feasibleDesign || gap.dataAndMethod || gap.verificationAction || gap.nextEvidence?.[0], 320)
      .replace(/^建议方案（未验证）[：:]?\s*/u, "")
      || "比较不同样本、方法与情境下的结论，并用反例文献检验边界。";

  return {
    title,
    problem: question,
    status: `${label} · ${score}/100 · ${formalParagraphReady ? "已有核验段落" : "等待补证或确认"}`,
    judgement,
    known: clipReviewSentence(honestKnownClause, 260),
    knownIsEvidenceBased,
    unknown: clipReviewSentence(unknownClause, 280),
    significance,
    verification,
    evidence: clipReviewSentence(gap.evidenceSummary, 460) || "当前没有足够的可回溯文献与原文证据。",
    unresolved: unresolved.join("；") || "暂无自动识别的致命问题，仍需人工核对原文。",
    question,
    design: designParts.length ? `待验证方案：${Array.from(new Set(designParts)).join(" ")}` : "",
    paragraph: formalParagraphReady ? clipReviewSentence(gap.writableParagraph, 900) : "",
    nextAction: clipReviewSentence(gap.verificationAction || gap.nextEvidence?.[0], 260) || "先补两篇直接相关文献和可回溯原文，再重新判断。",
  };
}

/**
 * A research gap is only useful when it is phrased as a question and paired
 * with a concrete verification task. Normalize both local and AI-produced
 * gaps before they reach the audit or interface.
 */
export function ensureReviewGapActionability(gaps = []) {
  return gaps.map((gap) => {
    const view = buildCompactReviewGapPresentation(gap);
    const currentQuestion = clean(gap?.suggestedQuestion, 260);
    const suggestedQuestion = /[？?]$/.test(currentQuestion)
      ? currentQuestion.replace(/\?$/u, "？")
      : clean(view.problem, 260).replace(/\?$/u, "？") || "这个研究方向尚未形成可核验的问题？";
    const currentEvidence = Array.isArray(gap?.nextEvidence)
      ? gap.nextEvidence.map((item) => clean(item, 180)).filter(Boolean)
      : [];
    const verificationAction = clean(
      gap?.verificationAction || currentEvidence[0] || view.nextAction,
      260,
    ) || "先补两篇直接相关文献和可定位原文，再重新判断这个空白是否成立。";

    return {
      ...gap,
      suggestedQuestion,
      verificationAction,
      nextEvidence: currentEvidence.length ? currentEvidence : [verificationAction],
    };
  });
}

/**
 * Internal AI placeholders describe missing evidence; they are not source text.
 * Reject them before sentence extraction so trimming cannot erase the warning.
 */
export function isGeneratedReviewEvidencePlaceholder(value) {
  const text = clean(value, 800);
  return Boolean(text) && generatedEvidencePlaceholderPatterns.some((pattern) => pattern.test(text));
}

/**
 * Evidence shown to a user must still read like a sentence after extraction.
 * Long CJK blocks with almost no clause punctuation are usually column merges,
 * missing line breaks, or OCR streams and should stay out of review queues.
 */
export function isReadableReviewEvidenceText(value) {
  const text = clean(value, 800);
  if (text.length < 18 || isGeneratedReviewEvidencePlaceholder(text)) return false;
  const cjkCount = text.match(/[\u3400-\u9fff]/g)?.length || 0;
  const punctuationCount = text.match(/[，。；：！？、,.!?;:]/g)?.length || 0;
  const cjkRatio = cjkCount / Math.max(text.length, 1);
  if (cjkRatio >= 0.55 && text.length >= 120 && punctuationCount < 2) return false;
  if (cjkRatio >= 0.55 && text.length >= 220 && punctuationCount < 4) return false;
  return true;
}

const reviewDomainMatchers = [
  ["农业社会化服务", /农业社会化服务|农业服务|服务外包|生产托管|托管服务|农机服务|农机作业服务|小农户与现代农业/],
  ["数字农业", /数字农业|数字乡村|数字技术|智慧农业|数智农业|农业数字化|数据要素|农业大数据|农村电商|电子商务|互联网/],
  ["农民增收", /农民增收|农户增收|农民收入|农户收入|城乡收入|收入差距|收入质量|收入韧性|收入分配|就业机会|高铁.*农民|农民.*受益/],
  ["农业技术推广", /农业技术推广|农技推广|推广体系|technology adoption|agricultural extension/i],
  ["风险保险", /风险偏好|农业保险|收入风险|共担风险|不确定性/],
  ["绿色韧性", /绿色发展|农业韧性|气候变化|生态韧性|green|climate|resilien/i],
  ["生产率效率", /全要素生产率|农业生产率|技术效率|\bTFP\b|productivity/i],
];

function reviewDomainFamilies(value) {
  const text = clean(value, 500);
  return reviewDomainMatchers.filter(([, pattern]) => pattern.test(text)).map(([family]) => family);
}

function reviewMatchTokens(value) {
  const text = clean(value, 500).toLowerCase();
  const domain = reviewDomainFamilies(text);
  const english = Array.from(text.matchAll(/[a-z][a-z-]{2,}/g)).map((match) => match[0]);
  const chinese = Array.from(text.matchAll(/[\u4e00-\u9fa5]{2,12}/g)).flatMap((match) => {
    const phrase = match[0];
    if (phrase.length <= 4) return [phrase];
    return [phrase, ...Array.from({ length: phrase.length - 1 }, (_, index) => phrase.slice(index, index + 2))];
  });
  const stopwords = new Set(["研究", "机制", "影响", "如何", "通过", "及其", "对于", "是否", "什么", "哪些", "以及", "条件", "结构", "问题", "当前", "已有"]);
  return Array.from(new Set([...domain, ...english, ...chinese].filter((item) => item.length >= 2 && !stopwords.has(item))));
}

function reviewGapSimilarity(left, right) {
  const leftTokens = new Set(reviewMatchTokens(left));
  const rightTokens = new Set(reviewMatchTokens(right));
  if (!leftTokens.size || !rightTokens.size) return 0;
  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) overlap += 1;
  }
  return overlap / Math.min(leftTokens.size, rightTokens.size);
}

/**
 * Match an AI gap only when a local gap covers the same research domain.
 * Cross-domain AI ideas stay as search hypotheses instead of borrowing an
 * unrelated cluster's papers and evidence.
 */
export function findReviewGapMatch(gap, localGaps, minimumScore = 0.3) {
  const title = clean(gap?.title, 180);
  const question = clean(gap?.suggestedQuestion, 260);
  const combined = `${title} ${question}`.trim();
  const requestedFamilies = reviewDomainFamilies(combined);
  const best = (localGaps || [])
    .map((local, index) => {
      const localText = `${clean(local?.cluster, 100)} ${clean(local?.title, 180)} ${clean(local?.suggestedQuestion, 260)}`;
      const localFamilies = reviewDomainFamilies(localText);
      const coversCrossDomainIdea = requestedFamilies.length < 2 || requestedFamilies.every((family) => localFamilies.includes(family));
      const explicitCluster = clean(local?.cluster, 100);
      const score = coversCrossDomainIdea
        ? Math.max(
            explicitCluster && combined.includes(explicitCluster) ? 2 + Math.min(explicitCluster.length, 20) / 100 : 0,
            reviewGapSimilarity(title, local?.title),
            reviewGapSimilarity(title, local?.cluster),
            reviewGapSimilarity(question, local?.suggestedQuestion),
          )
        : 0;
      return { index, score };
    })
    .sort((left, right) => right.score - left.score)[0];
  return best && best.score >= minimumScore ? best : null;
}

/**
 * Cluster from bibliographic/topic signals, not incidental words in a finding.
 * This prevents an AI/talent-education paper from silently becoming evidence for
 * a digital-agriculture mechanism claim.
 */
export function classifyReviewCluster(card, researchTopic = "") {
  const title = clean(card?.title, 240).toLowerCase();
  const topic = clean(card?.topic, 180).toLowerCase();
  const variables = clean(card?.variables, 180).toLowerCase();
  const text = `${title} ${topic} ${variables}`;

  // A clear bibliographic title is more trustworthy than a historical AI tag.
  // Only fall back to topic/variable fields when the title has no domain signal.
  if (/人才培养|职业教育|高职院校|课程|教学|专业建设|产教融合|创新创业大赛/.test(title)) return "农业人才培养与教育";
  if (/社会化服务|agricultural socialized service|service outsourcing/.test(title)) return "农业社会化服务";
  if (/农技推广|技术推广|推广体系|agricultural extension|technology adoption/.test(title)) return "农业技术推广与采纳";
  if (/风险偏好|农业保险|收入风险|共担风险|不确定性/.test(title)) return "农户风险与保险";
  if (/数字农业|数字乡村|智慧农业|农业数字化|人工智能|数据要素|农业大数据|农村电商|电子商务|互联网|\bai\b|digital agriculture|digital village|smart agriculture/.test(title)) return "数字农业与数字乡村";
  if (/农民增收|农户收入|收入质量|收入差距|农民.*受益|高铁.*农民|farmer income|rural income/.test(title)) return "农民增收";
  if (/绿色|韧性|气候|carbon|climate|green|resilien/.test(title)) return "绿色发展与农业韧性";
  if (/全要素|\btfp\b|生产率|productivity/.test(title)) return "农业生产率与效率";
  if (/小农户|现代农业|有机衔接/.test(title)) return "小农户与现代农业衔接";

  if (/人才培养|职业教育|高职院校|课程|教学|专业建设|产教融合|创新创业大赛/.test(text)) {
    return "农业人才培养与教育";
  }
  if (/农技推广|技术推广|推广体系|agricultural extension|technology adoption/.test(text)) {
    return "农业技术推广与采纳";
  }
  if (/风险偏好|农业保险|收入风险|共担风险|不确定性/.test(text)) {
    return "农户风险与保险";
  }
  if (/社会化服务|agricultural socialized service|service outsourcing/.test(text)) return "农业社会化服务";
  if (/数字农业|数字乡村|智慧农业|数字化|数据要素|农业大数据|农村电商|电子商务|互联网|digital agriculture|digital village|smart agriculture/.test(text)) {
    return "数字农业与数字乡村";
  }
  if (/农民增收|农户收入|收入质量|收入差距|farmer income|rural income/.test(text)) return "农民增收";
  if (/绿色|韧性|气候|carbon|climate|green|resilien/.test(text)) return "绿色发展与农业韧性";
  if (/全要素|\btfp\b|生产率|productivity/.test(text)) return "农业生产率与效率";
  if (/小农户|现代农业|有机衔接/.test(text)) return "小农户与现代农业衔接";

  const fallback = clean(card?.topic || card?.title, 28);
  if (fallback && !pendingPattern.test(fallback)) return fallback;
  return clean(researchTopic, 28) || "综合主题";
}

export function reviewLabelFitsCluster(label, clusterLabel, kind = "generic") {
  const value = clean(label, 100);
  const cluster = clean(clusterLabel, 100);
  if (!value || pendingPattern.test(value)) return false;

  const educationSignal = /人才培养|产教融合|跨学科|职业教育|课程|教学|专业建设/;
  const educationCluster = /人才培养|教育/.test(cluster);
  if (!educationCluster && educationSignal.test(value)) return false;

  if (kind === "theory") {
    const establishedTheory = /(理论|分析框架|理论框架|理论模型|视角)$/;
    const knownTheory = /^(TPB|UTAUT|TOE|SEM|计划行为|技术接受|创新扩散|新制度经济学|资源依赖|能力贫困|生计框架)/i;
    if (!establishedTheory.test(value) && !knownTheory.test(value)) return false;
  }

  if (kind === "data") {
    if (!isUsableReviewDataSource(value)) return false;
    if (!educationCluster && /课程设置|教学案例|专业人才方案/.test(value)) return false;
    if (/https?|htt\s*p\s*s?|www\.|官网[,，、:：]?\s*htt/i.test(value)) return false;
    if (/数据来源本文|本文研究的|数据来自/.test(value) && value.length > 36) return false;
  }

  return true;
}

export function isUsableReviewDataSource(value) {
  const text = clean(value, 180)
    .replace(/^数据来源[：:]\s*/u, "")
    .replace(/[。；;，,]+$/u, "")
    .trim();
  if (!text || pendingPattern.test(text)) return false;
  if (/https?|htt\s*p\s*s?|www\.|\/\/data|官网[,，、:：]?\s*htt/i.test(text)) return false;
  if (/^\d+\s*(?:个|份|户|家|名|篇)?(?:样本)?$/u.test(text)) return false;
  if (/^(?:县域|省级|地级市|农户|企业)?(?:面板)?数据$/u.test(text)) return false;
  if (/^(?:样本|数据|资料|数据库|统计数据)$/u.test(text)) return false;
  if (text.length > 120 && !/(CFPS|CHFS|CLDS|CHARLS|CGSS|CRRS|CHIP|数据库|调查|问卷|年鉴|普查|统计局|访谈|案例|政策文本|文献资料|遥感|气象)/i.test(text)) return false;
  return /(CFPS|CHFS|CLDS|CHARLS|CGSS|CRRS|CHIP|数据库|调查|问卷|年鉴|普查|统计局|访谈|案例|政策文本|文献资料|样本|统计|面板|遥感|气象|试点|企业数据|农户数据)/i.test(text);
}

export function isUsableReviewHypothesis(value) {
  const text = clean(value, 420)
    .replace(/^可记录的研究假设或理论预期是[：:]\s*/u, "")
    .replace(/^未提出显式假设[；;，,：:]?\s*/u, "")
    .trim();
  if (!text || pendingPattern.test(text)) return false;
  if (/^(?:不适用|本文没有|这篇文章不是|未识别|未提出|尚未识别)/u.test(text)) return false;
  if (/稳健性检验.{0,12}稳健性检验|作者预期\s*\d(?:\s+\d)+/u.test(text)) return false;
  if (/生产函数通常被假设|投入产出变量均为对数形式|柯布[-—]?道格拉斯形式/u.test(text)) return false;
  if (/https?|www\.|参考文献|基金项目|作者简介/i.test(text)) return false;
  const numberCount = text.match(/\d/g)?.length || 0;
  if (text.length > 20 && numberCount / text.length > 0.28) return false;
  const hasPrediction = /(H\d+|假设|理论预期|隐含预期|预期|预计|可能|倾向|正向|负向|促进|抑制|提高|降低|改善|影响|中介|调节|差异|通过.{0,40}(?:作用|机制))/i.test(text);
  const hasRelation = /(影响|促进|抑制|提高|降低|改善|作用|关系|差异|中介|调节|通过|导致|有利于|不利于)/u.test(text);
  return hasPrediction && hasRelation && text.length >= 16;
}

export function filterReviewLabelsForCluster(labels, clusterLabel, kind = "generic", max = 5) {
  return Array.from(new Set((labels || []).map((item) => clean(item, 100)).filter((item) => reviewLabelFitsCluster(item, clusterLabel, kind)))).slice(0, max);
}

export function reviewClusterFitsTopic(clusterLabel, researchTopic = "") {
  const cluster = clean(clusterLabel, 100);
  const topic = clean(researchTopic, 240);
  if (!topic) return true;
  if (/农业人才培养与教育/.test(cluster) && !/人才|教育|高职|产教|职业院校/.test(topic)) return false;
  const requestedFamilies = reviewDomainFamilies(topic);
  if (!requestedFamilies.length) return reviewGapSimilarity(cluster, topic) >= 0.2;
  const clusterFamilies = reviewDomainFamilies(cluster);
  if (clusterFamilies.length) return clusterFamilies.some((family) => requestedFamilies.includes(family));
  return reviewGapSimilarity(cluster, topic) >= 0.2;
}

/**
 * Apply the requested topic at paper level before clustering. Broad agriculture
 * similarity is not enough for a core-paper queue: the title/topic must share
 * at least one requested research family, or have a meaningful token overlap.
 */
export function reviewPaperFitsTopic(card, researchTopic = "") {
  const topic = clean(researchTopic, 240);
  if (!topic) return true;
  const title = clean(card?.title, 240);
  const sourceScope = clean(card?.scopeText, 1600);
  const bibliographicText = `${title} ${sourceScope}`.trim();
  const requestedFamilies = reviewDomainFamilies(topic);
  const bibliographicFamilies = reviewDomainFamilies(bibliographicText);
  if (requestedFamilies.length) {
    return bibliographicFamilies.some((family) => requestedFamilies.includes(family));
  }
  const paperText = `${bibliographicText} ${clean(card?.topic, 180)} ${clean(card?.variables, 180)}`;
  return reviewGapSimilarity(paperText, topic) >= 0.2;
}

/**
 * A support paper must match the explicit domain of the local gap. This is
 * intentionally stricter than full-text keyword matching: related papers are
 * shown as evidence, so a historical AI tag cannot make an unrelated title
 * look supportive.
 */
export function paperTitleFitsReviewGap(title, gap) {
  const paperTitle = clean(title, 240);
  const cluster = clean(gap?.cluster, 120);
  const gapTitle = clean(gap?.title, 180);
  if (!paperTitle || /跨主题检索假设/.test(cluster)) return false;

  const clusterFamilies = reviewDomainFamilies(cluster);
  const titleFamilies = reviewDomainFamilies(gapTitle);
  const requiredFamilies = clusterFamilies.length ? clusterFamilies : titleFamilies;
  const paperFamilies = reviewDomainFamilies(paperTitle);
  if (requiredFamilies.length) return requiredFamilies.every((family) => paperFamilies.includes(family));

  const tokens = reviewMatchTokens(`${cluster} ${gapTitle}`);
  const paperTokens = new Set(reviewMatchTokens(paperTitle));
  return tokens.some((token) => paperTokens.has(token));
}

export function harmonizeGapAssessment(maturity, gate) {
  const maturityScore = Number.isFinite(maturity?.score) ? maturity.score : 0;
  const gateScore = Number.isFinite(gate?.score) ? gate.score : 0;
  const score = Math.max(0, Math.min(100, maturityScore, gateScore));
  const ready = maturity?.level === "high" && gate?.level === "ready";
  const candidate = !ready && maturity?.level !== "low" && gate?.level !== "reading";
  return {
    score,
    level: ready ? "ready" : candidate ? "candidate" : "reading",
    label: ready ? "可写主线" : candidate ? "候选方向" : "阅读任务",
    decision: ready ? "可推进为综述主线" : candidate ? "可作为候选选题继续补证" : "暂不建议写成研究空白",
  };
}

export function buildReviewGapTitle(label, researchTopic = "") {
  const cluster = clean(label, 120);
  if (/农业社会化服务/.test(cluster)) return "农业社会化服务的组织、信任与交易成本机制是否存在情境差异";
  if (/农民增收/.test(cluster)) return "农民增收研究是否充分解释了收入质量、韧性与分配效应";
  if (/数字/.test(cluster)) return "数字技术赋能农业的作用机制、受益差异与边界条件是否清晰";
  if (/技术推广|推广体系|extension/.test(cluster)) return "农业技术推广研究是否从供给数量推进到农户采纳效果与激励机制";
  if (/生产率|效率|全要素|TFP/i.test(cluster)) return "农业生产率研究能否区分技术、服务与制度协同的独立作用";
  if (/绿色|韧性/.test(cluster)) return "气候与绿色转型研究是否解释了农业适应能力的微观机制";
  if (/风险|保险|不确定/.test(cluster)) return "风险冲击下农户行为、收入恢复与政策支持的适用边界是否明确";
  const subject = cluster && cluster !== "综合主题" ? cluster : clean(researchTopic, 120) || "当前主题";
  return `待核验：${subject}研究中的机制、识别与边界条件是否充分`;
}

export function buildEvidenceBoundHypotheses(input = {}) {
  const scope = clean(input.scope, 120) || "当前研究问题";
  const explicitHypotheses = Array.from(
    new Set((input.explicitHypotheses || []).map((item) => clean(item, 320)).filter(Boolean)),
  ).slice(0, 3);
  const variables = Array.from(
    new Set((input.variables || []).map((item) => clean(item, 80)).filter((item) => item.length >= 2)),
  ).slice(0, 4);

  if (!input.formalParagraphReady) {
    return [`当前只保留研究问题，不生成 H1/H2/H3：围绕“${scope}”尚缺经过确认的跨文献判断、变量关系与理论推导。`];
  }
  if (explicitHypotheses.length) {
    return explicitHypotheses.map((hypothesis, index) => `文献命题 ${index + 1}（待按你的研究设计重构）：${hypothesis}`);
  }
  if (variables.length >= 2) {
    return [`可检验命题（尚未定方向）：需要围绕“${variables[0]}”与“${variables[1]}”的关系补足理论推导、变量定义和反向证据后，再由用户确认是否写成正式假设。`];
  }
  return ["当前只保留研究问题，不生成正式假设：现有材料尚未稳定识别自变量、因变量、作用机制与边界条件。"];
}
