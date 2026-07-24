const nextActionByCheck = {
  evidence_boundary: "先把低证据段落降级为核验任务，再重新生成。",
  local_sources: "先清理无法回到本地文献库的引用，再重新生成。",
  readability: "先修复乱码、残句或结构泄漏，再重新生成。",
  actionability: "先把每个研究方向改成明确问题，并补上具体核验动作。",
};

/**
 * Explain the actual failing gate. A generic warning must not tell the user to
 * repair research questions when the only missing step is human verification.
 */
export function buildReviewAuditCopy(checks = [], readinessNextAction = "") {
  const unresolved = checks.filter((check) => check?.status !== "pass");
  const level = checks.some((check) => check?.status === "fail")
    ? "fail"
    : unresolved.length
      ? "warning"
      : "pass";

  if (level === "pass") {
    return {
      level,
      summary: "生成结果通过内容门禁：来源可回溯、低证据未越权、每个方向都有下一步。",
      nextAction: readinessNextAction || "继续核对原文、页码和适用边界。",
    };
  }

  const primary = unresolved.find((check) => check.status === "fail") || unresolved[0];
  const details = unresolved.map((check) => check.detail).filter(Boolean).join("；");
  const nextAction = primary?.id === "review_state"
    ? readinessNextAction || "先完成核心文献和跨文献判断的人工核验。"
    : nextActionByCheck[primary?.id] || readinessNextAction || "先处理未通过项目，再重新生成。";

  return {
    level,
    summary: level === "fail"
      ? `生成结果未通过内容门禁：${details}`
      : `内容结构已通过，但还不能作为正式综述：${details}`,
    nextAction,
  };
}
