function clamp(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function dimension(id, label, score, detail, action, href, pass = 85, warning = 50) {
  const normalized = clamp(score);
  return {
    id,
    label,
    score: normalized,
    status: normalized >= pass ? "pass" : normalized >= warning ? "warning" : "fail",
    detail,
    action,
    href,
  };
}

/**
 * Produce one publication-readiness score from every evidence gate. Individual
 * diagnostics remain visible, but none of them can make an unverified draft
 * look ready on its own.
 */
export function buildUnifiedReviewGate(input = {}) {
  const readiness = input.readiness || {};
  const verification = input.verificationPlan || {};
  const synthesis = input.crossPaperSynthesis || {};
  const submission = input.submissionCandidate || {};
  const audit = input.outputAudit || {};
  const gaps = Array.isArray(input.researchGaps) ? input.researchGaps : [];
  const meta = input.meta || {};

  const targetCount = Math.max(0, Number(verification.targetCount || 0));
  const completedCount = Math.max(0, Number(verification.completedCount || 0));
  const requiredForDraft = Math.max(0, Number(verification.requiredForDraft || 0));
  const confirmedCount = Math.max(0, Number(synthesis.confirmedCount || 0));
  const pendingCount = Math.max(0, Number(synthesis.pendingCount || 0));
  const verifiedParagraphCount = Math.max(0, Number(synthesis.verifiedParagraphCount || 0));
  const formalGapCount = gaps.filter((gap) => gap?.formalParagraphReady).length;
  const strongestGapScore = gaps.length
    ? Math.max(...gaps.map((gap) => clamp(gap?.maturityScore ?? gap?.cssciReviewGate?.score)))
    : 0;

  const systemScore = clamp(readiness.systemSynthesisScore ?? readiness.frameworkScore ?? readiness.score);
  const humanScore = clamp(
    readiness.humanVerificationScore ??
      verification.completionScore ??
      (targetCount ? (completedCount / targetCount) * 100 : 0),
  );
  const crossPaperScore = clamp((confirmedCount / 3) * 100);
  const outputScore = clamp(audit.score);
  const submissionScore = clamp(submission.score);
  const gapScore = formalGapCount ? Math.max(55, strongestGapScore) : Math.min(48, strongestGapScore);
  const aiScore = meta.aiEnhanced ? 100 : 25;
  const verificationDetail = requiredForDraft && completedCount < requiredForDraft
    ? `已核验 ${completedCount}/${requiredForDraft} 篇（候选池 ${targetCount || 0} 篇），还需 ${Math.max(0, requiredForDraft - completedCount)} 篇。${verification.nextAction || "请继续核验下一篇核心文献。"}`
    : `已核验 ${completedCount}/${requiredForDraft || targetCount || 0} 篇，核心文献代表性门槛已通过。`;

  const dimensions = [
    dimension(
      "system",
      "文献与结构",
      systemScore,
      `系统已完成题录、全文、精读字段和主题结构检查；当前结构分 ${systemScore}/100。`,
      "修复文献",
      "/library",
    ),
    dimension(
      "verification",
      "核心文献核验",
      humanScore,
      verificationDetail,
      "核验下一篇",
      verification.nextPaper?.href || "#core-verification",
    ),
    dimension(
      "synthesis",
      "跨文献判断",
      crossPaperScore,
      confirmedCount
        ? `已有 ${confirmedCount} 条经过用户确认的跨文献判断，${verifiedParagraphCount} 条已形成可追溯段落。`
        : pendingCount
          ? `已有 ${pendingCount} 条候选判断，但尚未确认，不能写成领域共识。`
          : "还没有由两篇以上独立文献共同支撑的已确认判断。",
      "核验观点与证据",
      synthesis.pending?.[0]?.verificationHref || "/evidence",
    ),
    dimension(
      "gap",
      "研究空白",
      gapScore,
      formalGapCount
        ? `${formalGapCount} 个方向已绑定人工确认的跨文献判断；最强方向成熟度 ${strongestGapScore}/100。`
        : `当前 ${gaps.length} 个方向仍是候选或补证任务，没有可直接写入正文的研究空白。`,
      "核对空白",
      "#review-gaps-directions",
    ),
    dimension(
      "prose",
      "段落与来源",
      Math.min(outputScore, submissionScore || outputScore),
      `${audit.summary || "尚未完成生成结果审计"}${submission.blockers?.length ? `；仍有 ${submission.blockers.length} 个投稿阻断项。` : ""}`,
      "检查候选稿",
      "#review-draft-panel",
    ),
    dimension(
      "ai",
      "真实 AI 精读",
      aiScore,
      meta.aiEnhanced
        ? `已使用 ${meta.provider || "已配置模型"} 做跨文献增强。`
        : `本次使用本地规则回退${meta.fallbackReason ? `：${meta.fallbackReason}` : "，尚未完成真实 AI 增强"}。`,
      "检查 AI 配置",
      "/settings#ai-settings",
    ),
  ];

  const weights = { system: 0.16, verification: 0.19, synthesis: 0.24, gap: 0.13, prose: 0.18, ai: 0.1 };
  let score = Math.round(
    dimensions.reduce((sum, item) => sum + item.score * (weights[item.id] || 0), 0),
  );

  // These caps encode non-negotiable publication boundaries.
  if (!meta.aiEnhanced) score = Math.min(score, 60);
  if (!confirmedCount) score = Math.min(score, 45);
  else if (confirmedCount < 2) score = Math.min(score, 65);
  else if (confirmedCount < 3) score = Math.min(score, 82);
  if (!formalGapCount) score = Math.min(score, 70);
  if (requiredForDraft && completedCount < requiredForDraft) score = Math.min(score, 84);
  if (audit.level === "fail") score = Math.min(score, 50);
  else if (audit.level === "warning") score = Math.min(score, 82);
  if (submission.status === "blocked") score = Math.min(score, 45);
  else if (submission.status === "preflight") score = Math.min(score, 88);
  score = clamp(score);

  const blockers = dimensions
    .filter((item) => item.status !== "pass")
    .map((item) => `${item.label}：${item.detail}`)
    .slice(0, 6);

  let status = "blocked";
  if (
    score >= 90 &&
    meta.aiEnhanced &&
    confirmedCount >= 3 &&
    formalGapCount > 0 &&
    (!requiredForDraft || completedCount >= requiredForDraft) &&
    audit.level === "pass" &&
    submission.status === "review_ready"
  ) {
    status = "review_ready";
  } else if (score >= 72 && confirmedCount > 0 && verifiedParagraphCount > 0) {
    status = "draft_ready";
  } else if (score >= 45 && confirmedCount > 0) {
    status = "preparing";
  }

  const priority =
    (!meta.aiEnhanced && dimensions.find((item) => item.id === "ai")) ||
    (requiredForDraft && completedCount < requiredForDraft && dimensions.find((item) => item.id === "verification")) ||
    (confirmedCount < 3 && dimensions.find((item) => item.id === "synthesis")) ||
    (!formalGapCount && dimensions.find((item) => item.id === "gap")) ||
    dimensions.find((item) => item.status !== "pass") ||
    dimensions.find((item) => item.id === "prose");

  const label =
    status === "review_ready"
      ? "具备投稿前精修基础"
      : status === "draft_ready"
        ? "已有可核验综述段落"
        : status === "preparing"
          ? "正在形成可靠综述"
          : "暂不适合写入正文";
  const summary =
    status === "review_ready"
      ? `六层质量门已经通过，当前 ${score}/100；可以进入语言、引用和目标期刊规范精修。`
      : `当前总体准备度 ${score}/100。系统不会用结构分、AI 分或候选段落分掩盖未完成的人工核验。`;

  return {
    score,
    status,
    label,
    summary,
    nextAction: priority?.detail || "逐条核对原文、页码、样本、方法和引用格式。",
    actionLabel: priority?.action || "检查综述草稿",
    actionHref: priority?.href || "#review-draft-panel",
    dimensions,
    blockers,
  };
}
