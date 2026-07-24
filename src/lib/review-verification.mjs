const MIN_CORE_PAPERS = 6;
const MAX_CORE_PAPERS = 12;

export function buildCoreVerificationPlan(cards = [], clusters = []) {
  const papers = Array.isArray(cards) ? cards.filter((card) => card?.id) : [];
  if (!papers.length) {
    return {
      targetCount: 0,
      requiredForDraft: 0,
      completedCount: 0,
      systemReadyCount: 0,
      completionScore: 0,
      label: "暂无可核验文献",
      summary: "请先选择文献并生成综述材料。",
      nextAction: "先选择至少一篇文献。",
      nextPaper: null,
      papers: [],
    };
  }

  const targetCount = coreTargetCount(papers.length);
  const selected = selectDiverseCorePapers(papers, clusters, targetCount);
  const planPapers = selected.map((paper, index) => toVerificationPaper(paper, index));
  const completedCount = planPapers.filter((paper) => paper.verified).length;
  const systemReadyCount = planPapers.filter((paper) => paper.systemReady).length;
  const requiredForDraft = Math.min(targetCount, Math.max(3, Math.ceil(targetCount * 0.7)));
  const completionScore = requiredForDraft ? Math.min(100, Math.round((completedCount / requiredForDraft) * 100)) : 0;
  const nextPaper = planPapers.find((paper) => !paper.verified) ?? null;

  return {
    targetCount,
    requiredForDraft,
    completedCount,
    systemReadyCount,
    completionScore,
    label:
      completedCount >= requiredForDraft
        ? "核心文献核验已过门槛"
        : completedCount > 0
          ? "核心文献核验进行中"
          : "先核验核心文献",
    summary:
      completedCount >= requiredForDraft
        ? `已核验 ${completedCount}/${targetCount} 篇核心文献，达到正文草稿所需的代表性核验门槛。`
        : `系统已从 ${papers.length} 篇文献中筛出 ${targetCount} 篇核心文献；先完成其中 ${requiredForDraft} 篇，再把跨文献判断写入正文。`,
    nextAction: nextPaper
      ? `下一篇先核验《${nextPaper.title}》：确认主要结论、原文证据和方法边界。`
      : "核心文献已全部核验，可以重新生成综述并逐条检查引用。",
    nextPaper,
    papers: planPapers,
  };
}

function coreTargetCount(total) {
  if (total <= MIN_CORE_PAPERS) return total;
  return Math.min(total, MAX_CORE_PAPERS, Math.max(MIN_CORE_PAPERS, Math.round(Math.sqrt(total)) + 2));
}

function selectDiverseCorePapers(cards, clusters, targetCount) {
  const selected = [];
  const selectedIds = new Set();
  const clusterQueues = (Array.isArray(clusters) ? clusters : [])
    .map((cluster) => (Array.isArray(cluster?.papers) ? [...cluster.papers].sort(compareCorePaper) : []))
    .filter((queue) => queue.length);

  let cursor = 0;
  while (selected.length < targetCount && clusterQueues.some((queue) => queue.length)) {
    const queue = clusterQueues[cursor % clusterQueues.length];
    cursor += 1;
    while (queue.length) {
      const candidate = queue.shift();
      if (!candidate?.id || selectedIds.has(candidate.id)) continue;
      selected.push(candidate);
      selectedIds.add(candidate.id);
      break;
    }
  }

  for (const paper of [...cards].sort(compareCorePaper)) {
    if (selected.length >= targetCount) break;
    if (!paper?.id || selectedIds.has(paper.id)) continue;
    selected.push(paper);
    selectedIds.add(paper.id);
  }

  return selected.sort((left, right) => Number(right.reviewed) - Number(left.reviewed) || compareCorePaper(left, right));
}

function compareCorePaper(left, right) {
  return corePaperPriority(right) - corePaperPriority(left) || String(left?.title || "").localeCompare(String(right?.title || ""), "zh-CN");
}

function corePaperPriority(paper) {
  const usefulDimensions = [paper?.topic, paper?.theory, paper?.method, paper?.finding].filter(isUsefulValue).length;
  return (
    (paper?.reviewed ? 34 : 0) +
    Math.min(Number(paper?.evidenceCount || 0), 12) * 4 +
    Math.min(Number(paper?.score || 0), 100) * 0.45 +
    usefulDimensions * 7 -
    (paper?.textQuality === "weak" ? 30 : 0)
  );
}

function toVerificationPaper(paper, index) {
  const studyType = normalizeStudyType(paper?.studyType);
  const methodRequired = studyType === "empirical" || studyType === "unknown";
  const missing = [];
  if (paper?.pendingKeyInfo) missing.push("AI 精读卡片");
  const metadataMissing = [
    !isUsefulValue(paper?.title) ? "题名" : "",
    !isUsefulValue(paper?.authors) ? "作者" : "",
    !isUsefulYear(paper?.year) ? "年份" : "",
    !isUsefulValue(paper?.journal) ? "期刊" : "",
  ].filter(Boolean);
  if (metadataMissing.length) missing.push(`题录（${metadataMissing.join("、")}）`);
  if (paper?.textQuality === "weak") missing.push("正文质量");
  if (!Number(paper?.evidenceCount || 0)) missing.push("原文证据");
  if (!isUsefulValue(paper?.topic)) missing.push("研究主题");
  if (!isUsefulValue(paper?.finding)) missing.push("主要结论");
  if (methodRequired && !isUsefulValue(paper?.method)) missing.push("研究方法");
  const systemReady = missing.length === 0;
  const reviewed = Boolean(paper?.reviewed);
  const verified = reviewed && systemReady;
  const stage = verificationStage({ paper, metadataMissing, systemReady, reviewed });
  const action = verificationAction(paper?.id, stage);
  const checks = [
    verificationCheck("metadata", "题录", metadataMissing.length === 0, metadataMissing.length ? `缺少${metadataMissing.join("、")}` : "题名、作者、年份和期刊已齐全"),
    verificationCheck("text", "全文", paper?.textQuality !== "weak", paper?.textQuality === "weak" ? "需重新提取或 OCR" : "可读文本已就绪"),
    verificationCheck(
      "analysis",
      "精读卡片",
      !paper?.pendingKeyInfo && isUsefulValue(paper?.topic) && (!methodRequired || isUsefulValue(paper?.method)) && isUsefulValue(paper?.finding),
      paper?.pendingKeyInfo
        ? "有 AI 判断待逐条确认"
        : methodRequired
          ? "主题、方法和结论需要补齐"
          : `${studyTypeLabel(studyType)}不强制要求实证方法；需确认主题和核心判断`,
    ),
    verificationCheck("evidence", "原文证据", Number(paper?.evidenceCount || 0) > 0, Number(paper?.evidenceCount || 0) ? `${Number(paper.evidenceCount)} 条可追溯证据` : "至少保存 1 条原文证据"),
    verificationCheck("review", "人工确认", verified, reviewed && !systemReady ? "已读标记存在，但前置质量门尚未通过" : reviewed ? "本篇已完成核验" : "等待你完成最终确认"),
  ];
  const progress = Math.round((checks.filter((check) => check.done).length / checks.length) * 100);
  const dimensions = [
    verificationDimension("研究问题", paper?.topic, true),
    verificationDimension("理论基础", paper?.theory, false),
    verificationDimension("研究假设", paper?.hypothesis, false),
    verificationDimension("研究方法", paper?.method, methodRequired, methodRequired ? "待核验" : `${studyTypeLabel(studyType)}可标记不适用`),
    verificationDimension("研究结果", paper?.finding, true),
    verificationDimension("学术创新", paper?.contribution, false),
    verificationDimension("局限性", paper?.limitation, false),
    verificationDimension("原文证据", Number(paper?.evidenceCount || 0) ? `${Number(paper.evidenceCount)} 条` : "", true),
  ];
  return {
    id: paper.id,
    rank: index + 1,
    title: String(paper.title || "未命名文献"),
    authors: String(paper.authors || "作者待确认"),
    year: String(paper.year || "年份待确认"),
    journal: String(paper.journal || "期刊待确认"),
    topic: String(paper.topic || "主题待确认"),
    studyType,
    studyTypeLabel: studyTypeLabel(studyType),
    evidenceCount: Number(paper.evidenceCount || 0),
    qualityScore: Number(paper.score || 0),
    reviewed,
    verified,
    systemReady,
    stage,
    progress,
    checks,
    dimensions,
    missing,
    reason: verified
      ? "已完成精读确认，可作为正式综述的核心来源。"
      : reviewed
        ? `虽然已标记为已读，但仍需补齐${missing.join("、") || "前置质量门"}，才会计入正式核验进度。`
      : systemReady
        ? `系统字段和 ${Number(paper.evidenceCount || 0)} 条证据已就绪，只差核对原文语境与方法边界。`
        : `先处理${missing.join("、") || "关键字段"}，再完成本篇核验。`,
    actionLabel: action.label,
    actionHref: action.href,
    href: action.href,
  };
}

function verificationStage({ paper, metadataMissing, systemReady, reviewed }) {
  const studyType = normalizeStudyType(paper?.studyType);
  const methodRequired = studyType === "empirical" || studyType === "unknown";
  if (reviewed && systemReady) return "completed";
  if (metadataMissing.length) return "metadata";
  if (paper?.textQuality === "weak") return "text";
  if (paper?.pendingKeyInfo || !isUsefulValue(paper?.topic) || !isUsefulValue(paper?.finding) || (methodRequired && !isUsefulValue(paper?.method))) return "analysis";
  if (!Number(paper?.evidenceCount || 0)) return "evidence";
  return "finalize";
}

function verificationAction(paperId, stage) {
  const id = encodeURIComponent(String(paperId || ""));
  const returnTo = encodeURIComponent("/review?refreshCore=1&advanceCore=1#core-verification");
  const taskLabels = {
    metadata: "补齐题录",
    text: "修复全文",
    analysis: "确认精读卡片",
    evidence: "保存原文证据",
    finalize: "完成本篇核验",
    completed: "复查本篇",
  };
  return {
    label: taskLabels[stage] || "继续核验",
    href: `/papers/${id}?source=review-core&task=${encodeURIComponent(stage)}&returnTo=${returnTo}#core-verification-task`,
  };
}

function verificationCheck(id, label, done, detail) {
  return { id, label, done: Boolean(done), detail };
}

function verificationDimension(label, value, required, missingDetail = "") {
  const done = isUsefulValue(value);
  return {
    label,
    done,
    required,
    detail: done ? String(value).replace(/\s+/g, " ").trim().slice(0, 100) : missingDetail || (required ? "待核验" : "未明确时可标记不适用"),
  };
}

function normalizeStudyType(value) {
  const normalized = String(value || "unknown").trim().toLowerCase();
  return ["empirical", "theoretical", "review"].includes(normalized) ? normalized : "unknown";
}

function studyTypeLabel(value) {
  return {
    empirical: "实证文章",
    theoretical: "理论文章",
    review: "综述文章",
    unknown: "文章类型待确认",
  }[normalizeStudyType(value)];
}

function isUsefulYear(value) {
  const year = Number(String(value || "").match(/(?:19|20)\d{2}/)?.[0] || 0);
  return year >= 1900 && year <= new Date().getFullYear() + 1;
}

function isUsefulValue(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length < 2) return false;
  return !/^(作者待确认|年份待确认|期刊待确认|主题待确认|待确认|待复核|未识别|未定位|暂无|不适用|unknown|null)$/i.test(text);
}
