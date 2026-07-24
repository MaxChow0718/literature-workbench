import { buildClaimEvidenceTrace } from "./evidence-trace.mjs";
import { hasExactTag } from "./tag-state.mjs";

const CLUSTER_THRESHOLD = 0.43;

export function buildCrossPaperAnalysis(claims = [], allowedPaperIds = [], papers = []) {
  const allowed = new Set((Array.isArray(allowedPaperIds) ? allowedPaperIds : []).filter(Boolean));
  const paperContext = new Map((Array.isArray(papers) ? papers : []).map((paper) => [paper.id, paper]));
  const entries = (Array.isArray(claims) ? claims : [])
    .map((claim) => buildClaimEntry(claim, allowed, paperContext))
    .filter(Boolean);
  const grouped = clusterEntries(entries);
  const clusters = grouped
    .map((members, index) => buildCluster(members, index))
    .sort(compareClusters);
  const consensus = clusters.filter((cluster) => cluster.kind === "consensus");
  const disputes = clusters.filter((cluster) => cluster.kind === "dispute");
  const boundaries = clusters.filter((cluster) => cluster.kind === "boundary");
  const gaps = clusters
    .map(buildGapCandidate)
    .filter((gap) => gap !== null)
    .sort((left, right) => right.score - left.score);
  const tracedSourceCount = clusters.reduce((sum, cluster) => sum + cluster.trace.completeCount, 0);
  const sourceCount = clusters.reduce((sum, cluster) => sum + cluster.trace.sourceCount, 0);

  return {
    clusters,
    consensus,
    disputes,
    boundaries,
    gaps,
    summary: {
      clusterCount: clusters.length,
      consensusCount: consensus.length,
      disputeCount: disputes.length,
      boundaryCount: boundaries.length,
      gapCount: gaps.length,
      paperCount: new Set(clusters.flatMap((cluster) => cluster.paperIds)).size,
      evidenceCount: sourceCount,
      traceCoverage: sourceCount ? Math.round((tracedSourceCount / sourceCount) * 100) : 0,
      statement:
        clusters.length === 0
          ? "当前还没有足够的观点—原文—来源关系，无法进行跨文献判断。"
          : `形成 ${clusters.length} 个可审计观点簇：${consensus.length} 个共识簇、${disputes.length} 个争议簇、${boundaries.length} 个边界簇；只有通过证据门禁的项目才会进入综述。`,
    },
    nextAction:
      disputes[0]?.verificationHref
        ? `优先核验“${disputes[0].title}”中的反向证据和适用边界。`
        : gaps[0]?.verificationHref
          ? `优先补强“${gaps[0].title}”的反例、页码和方法边界。`
          : consensus[0]?.verificationHref
            ? `先复核“${consensus[0].title}”的跨文献证据，再写成综述判断。`
            : "先为相近观点绑定至少两篇独立文献的原文证据。",
  };
}

function buildClaimEntry(claim, allowed, paperContext) {
  if (!claim?.id) return null;
  const trace = buildClaimEvidenceTrace(claim);
  const sources = trace.sources
    .filter((source) => source.status !== "blocked" && (!allowed.size || allowed.has(source.paperId)))
    .map((source) => ({
      ...source,
      researchMethod: cleanText(paperContext.get(source.paperId)?.researchMethod),
      researchRegion: cleanText(paperContext.get(source.paperId)?.researchRegion),
      researchObject: cleanText(paperContext.get(source.paperId)?.researchObject),
      dataSources: cleanText(paperContext.get(source.paperId)?.dataSources),
    }));
  if (!sources.length) return null;
  const paperIds = Array.from(new Set(sources.map((source) => source.paperId).filter(Boolean)));
  const statement = cleanText(claim.statement || claim.title);
  const topic = cleanText(claim.topic) || inferTopic(statement);
  if (!statement || !topic) return null;
  return {
    id: claim.id,
    title: cleanText(claim.title) || statement,
    topic,
    statement,
    explanation: cleanText(claim.explanation),
    applicableSection: cleanText(claim.applicableSection) || "文献综述",
    confirmed: hasExactTag(claim.tags, "用户确认"),
    tags: cleanText(claim.tags),
    tokens: tokenSet(`${topic} ${statement}`),
    topicTokens: tokenSet(topic),
    statementTokens: tokenSet(statement),
    specificTokens: difference(tokenSet(statement), tokenSet(topic)),
    polarity: detectPolarity(statement),
    sources,
    paperIds,
    trace: summarizeTrace(sources),
    verificationHref: `/evidence?claimId=${encodeURIComponent(claim.id)}&mode=review#claim-${encodeURIComponent(claim.id)}`,
  };
}

function clusterEntries(entries) {
  const clusters = [];
  for (const entry of entries) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let index = 0; index < clusters.length; index += 1) {
      const score = clusterSimilarity(entry, clusters[index]);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex >= 0 && bestScore >= CLUSTER_THRESHOLD) clusters[bestIndex].push(entry);
    else clusters.push([entry]);
  }
  return clusters;
}

function clusterSimilarity(entry, cluster) {
  return Math.max(
    ...cluster.map((member) => {
      const exactTopic = normalizeText(entry.topic) === normalizeText(member.topic);
      const topicSimilarity = exactTopic ? 1 : jaccard(entry.topicTokens, member.topicTokens);
      const specificSimilarity = jaccard(entry.specificTokens, member.specificTokens);
      const statementSimilarity = jaccard(entry.statementTokens, member.statementTokens);
      const relationSimilarity = Math.max(specificSimilarity, statementSimilarity * 0.82);
      return topicSimilarity * 0.25 + relationSimilarity * 0.75;
    }),
  );
}

function buildCluster(members, index) {
  const sources = dedupeSources(members.flatMap((member) => member.sources));
  const paperIds = Array.from(new Set(sources.map((source) => source.paperId).filter(Boolean)));
  const supportSources = sources.filter((source) => source.decision === "support" || source.decision === "unreviewed");
  const counterSources = sources.filter((source) => source.decision === "counter");
  const boundarySources = sources.filter((source) => source.decision === "boundary");
  const polarityConflict = hasPolarityConflict(members.map((member) => member.polarity));
  const confirmedCount = members.filter((member) => member.confirmed).length;
  const trace = summarizeTrace(sources);
  const title = chooseClusterTitle(members);
  const kind =
    counterSources.length > 0 || polarityConflict
      ? "dispute"
      : boundarySources.length > 0
        ? "boundary"
        : paperIds.length >= 2
          ? "consensus"
          : "single";
  const polarityConflictConfirmed =
    !polarityConflict ||
    counterSources.length > 0 ||
    members.filter((member) => member.confirmed && member.polarity !== "unclear").length >= 2;
  const verified =
    confirmedCount > 0 &&
    paperIds.length >= 2 &&
    trace.pageCoverage >= 70 &&
    trace.sourceTextCoverage === 100 &&
    polarityConflictConfirmed &&
    (kind !== "consensus" || new Set(supportSources.map((source) => source.paperId)).size >= 2);

  return {
    id: `cluster-${index + 1}-${slug(title).slice(0, 42) || "topic"}`,
    title,
    topic: chooseTopic(members),
    kind,
    kindLabel: ({ consensus: "跨文献共识", dispute: "研究争议", boundary: "适用边界", single: "单篇线索" })[kind],
    status: verified ? "verified" : "candidate",
    verified,
    claimIds: members.map((member) => member.id),
    statements: members.map((member) => member.statement),
    paperIds,
    paperCount: paperIds.length,
    evidenceCount: sources.length,
    supportCount: supportSources.length,
    counterCount: counterSources.length,
    boundaryCount: boundarySources.length,
    polarityConflict,
    polarityConflictConfirmed,
    confirmedClaimCount: confirmedCount,
    trace,
    sources: sources.slice(0, 12),
    conflictAxes: inferConflictAxes({ members, counterSources, boundarySources, polarityConflict }),
    judgment: buildClusterJudgment({ title, kind, members, supportSources, counterSources, boundarySources, verified }),
    evidenceBoundary: buildEvidenceBoundary({ paperIds, sources, trace, verified }),
    verificationHref: members[0]?.verificationHref || "/evidence",
    writable: verified && paperIds.length >= 2,
  };
}

function buildGapCandidate(cluster) {
  if (!["dispute", "boundary"].includes(cluster.kind) || cluster.paperCount < 2) return null;
  const basis = cluster.kind === "dispute"
    ? `现有本地证据在“${cluster.title}”的影响方向、结论或解释上存在不一致。`
    : `现有本地证据显示“${cluster.title}”受到样本、地区、方法或研究对象的条件限制。`;
  const verified = cluster.verified && cluster.trace.pageCoverage >= 80;
  return {
    id: `gap-${cluster.id}`,
    clusterId: cluster.id,
    title: cluster.kind === "dispute" ? `${cluster.title}的结论分歧及其形成条件` : `${cluster.title}的适用边界与外部有效性`,
    type: cluster.kind === "dispute" ? "controversy" : "boundary",
    status: verified ? "evidence_backed_candidate" : "verification_required",
    score: Math.min(100, Math.round(cluster.trace.score * 0.62 + Math.min(cluster.paperCount, 5) * 6 + cluster.confirmedClaimCount * 4)),
    whyCandidate: `${basis}这可以形成待验证的研究问题，但不能仅凭本地库缺少文献就宣称整个学术界存在空白。`,
    suggestedQuestion:
      cluster.kind === "dispute"
        ? `在统一概念测量、样本范围和识别策略后，为什么关于“${cluster.title}”仍会得到不同方向或强度的结论？`
        : `“${cluster.title}”在不同地区、研究对象、数据和方法条件下是否仍然成立，其边界由什么机制决定？`,
    contributionRoute:
      cluster.kind === "dispute"
        ? "复现并统一测量口径，比较模型设定、样本选择和识别策略，再解释分歧来源。"
        : "扩展尚未覆盖的情境或对象，并显式检验边界条件与作用机制。",
    evidenceBasis: `${cluster.paperCount} 篇文献、${cluster.evidenceCount} 条原文证据；页码覆盖 ${cluster.trace.pageCoverage}%。`,
    missingEvidence: gapMissingEvidence(cluster),
    cluster,
    verificationHref: cluster.verificationHref,
  };
}

function buildClusterJudgment(input) {
  const lead = input.members.find((member) => member.confirmed) || input.members[0];
  if (!lead) return "";
  if (input.kind === "dispute") {
    return input.verified
      ? `已核验证据表明，围绕“${input.title}”存在不能直接合并的结论或边界差异；需要比较研究情境和识别策略后再解释。`
      : `候选判断：围绕“${input.title}”可能存在结论分歧；当前仍需核对反向证据、页码和方法边界。`;
  }
  if (input.kind === "boundary") {
    return input.verified
      ? `已核验证据支持“${lead.statement}”，但该判断受到样本、地区、对象或方法条件限制。`
      : `候选边界：${lead.statement}；当前边界证据尚未全部通过人工核验。`;
  }
  if (input.kind === "consensus") {
    return input.verified
      ? `在当前已核验的 ${new Set(input.supportSources.map((source) => source.paperId)).size} 篇文献中，证据共同支持：${lead.statement}`
      : `候选共识：${lead.statement}；尚不能写成“学术界普遍认为”。`;
  }
  return `单篇线索：${lead.statement}`;
}

function buildEvidenceBoundary({ paperIds, sources, trace, verified }) {
  return `判断仅覆盖当前本地库中的 ${paperIds.length} 篇文献和 ${sources.length} 条证据；页码覆盖 ${trace.pageCoverage}%，完整追溯覆盖 ${trace.completeCoverage}%。${verified ? "已通过当前证据门禁，仍需在投稿前复核原文语境。" : "尚未通过证据门禁，只能作为核验任务。"} `;
}

function inferConflictAxes({ members, counterSources, boundarySources, polarityConflict }) {
  const axes = [];
  if (polarityConflict || counterSources.length) axes.push("结论方向");
  if (boundarySources.some((source) => source.researchRegion)) axes.push("地区情境");
  if (boundarySources.some((source) => source.researchObject)) axes.push("研究对象");
  if (boundarySources.some((source) => source.researchMethod)) axes.push("方法与识别");
  if (boundarySources.some((source) => source.dataSources)) axes.push("数据来源");
  if (
    (polarityConflict || counterSources.length > 0 || boundarySources.length > 0) &&
    members.length > 1 &&
    new Set(members.map((member) => normalizeText(member.statement))).size > 1
  ) {
    axes.push("概念与表述");
  }
  return Array.from(new Set(axes));
}

function gapMissingEvidence(cluster) {
  const missing = [];
  if (cluster.trace.pageCoverage < 100) missing.push("补齐原文页码");
  if (cluster.counterCount === 0 && cluster.kind === "dispute" && !cluster.polarityConflict) missing.push("补充明确的反向或不显著结果");
  if (cluster.kind === "dispute" && cluster.polarityConflict && !cluster.polarityConflictConfirmed) missing.push("分别确认相反方向的跨文献判断");
  if (cluster.boundaryCount === 0) missing.push("补充样本、地区、方法或对象边界");
  if (cluster.confirmedClaimCount === 0) missing.push("人工确认跨文献判断");
  if (cluster.paperCount < 3) missing.push("增加至少一篇独立交叉文献");
  return missing;
}

function summarizeTrace(sources) {
  const count = sources.length;
  const completeCount = sources.filter((source) => source.status === "complete").length;
  const pageCount = sources.filter((source) => source.pageNumber).length;
  const sourceTextCount = sources.filter((source) => source.originalText.length >= 18).length;
  return {
    sourceCount: count,
    completeCount,
    score: count ? Math.round(sources.reduce((sum, source) => sum + source.score, 0) / count) : 0,
    completeCoverage: ratio(completeCount, count),
    pageCoverage: ratio(pageCount, count),
    sourceTextCoverage: ratio(sourceTextCount, count),
  };
}

function dedupeSources(sources) {
  const result = new Map();
  for (const source of sources) {
    const key = source.excerptId || `${source.paperId}:${normalizeText(source.originalText).slice(0, 160)}`;
    const current = result.get(key);
    if (!current || source.score > current.score) result.set(key, source);
  }
  return Array.from(result.values());
}

function chooseClusterTitle(members) {
  return members
    .map((member) => member.topic)
    .filter(Boolean)
    .sort((left, right) => left.length - right.length)[0] || members[0]?.title || "跨文献观点";
}

function chooseTopic(members) {
  const counts = new Map();
  for (const member of members) counts.set(member.topic, (counts.get(member.topic) || 0) + 1);
  return Array.from(counts.entries()).sort((left, right) => right[1] - left[1] || left[0].length - right[0].length)[0]?.[0] || "跨文献主题";
}

function inferTopic(statement) {
  return cleanText(statement).split(/[，。；;：:]/)[0].slice(0, 40);
}

function detectPolarity(value) {
  const text = cleanText(value);
  const positive = /(促进|提高|增加|改善|增强|正向|显著为正|positive|increase|improve|promote)/i.test(text);
  const negative = /(抑制|降低|减少|削弱|负向|显著为负|negative|decrease|reduce|inhibit)/i.test(text);
  const nullEffect = /(不显著|无显著|未发现|没有影响|null effect|insignificant|no effect)/i.test(text);
  if (nullEffect) return "null";
  if (positive && !negative) return "positive";
  if (negative && !positive) return "negative";
  return "unclear";
}

function hasPolarityConflict(values) {
  const meaningful = new Set(values.filter((value) => value !== "unclear"));
  return meaningful.size >= 2;
}

function tokenSet(value) {
  const text = cleanText(value).toLowerCase();
  const tokens = new Set();
  for (const segment of text.match(/[\u4e00-\u9fff]{2,}|[a-z0-9]{2,}/g) || []) {
    if (/^(研究|文献|影响|关系|分析|结果|机制|问题|study|research|effect|analysis)$/.test(segment)) continue;
    tokens.add(segment);
    if (/^[\u4e00-\u9fff]+$/.test(segment) && segment.length > 2) {
      for (let index = 0; index < segment.length - 1; index += 1) tokens.add(segment.slice(index, index + 2));
    }
  }
  return tokens;
}

function jaccard(left, right) {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const item of left) if (right.has(item)) overlap += 1;
  return overlap / (left.size + right.size - overlap);
}

function difference(left, right) {
  const result = new Set();
  for (const item of left) if (!right.has(item)) result.add(item);
  return result;
}

function compareClusters(left, right) {
  return Number(right.verified) - Number(left.verified) || right.paperCount - left.paperCount || right.evidenceCount - left.evidenceCount;
}

function ratio(value, total) {
  return total ? Math.round((value / total) * 100) : 0;
}

function slug(value) {
  return normalizeText(value).slice(0, 80);
}

function normalizeText(value) {
  return cleanText(value).toLowerCase().replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
