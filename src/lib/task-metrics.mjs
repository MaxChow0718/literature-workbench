export function estimateTokenUsage(inputText = "", outputText = "") {
  return {
    inputTokens: estimateTokens(inputText),
    outputTokens: estimateTokens(outputText),
    source: "estimated",
  };
}

/**
 * @param {{
 *   inputTokens?: number,
 *   outputTokens?: number,
 *   inputCostPerMillion?: number | string,
 *   outputCostPerMillion?: number | string
 * }} input
 */
export function calculateTaskCost({
  inputTokens = 0,
  outputTokens = 0,
  inputCostPerMillion,
  outputCostPerMillion,
} = /** @type {any} */ ({})) {
  const inputRate = finiteRate(inputCostPerMillion);
  const outputRate = finiteRate(outputCostPerMillion);
  if (inputRate === null || outputRate === null) return null;
  const majorCurrencyCost = (Number(inputTokens || 0) / 1_000_000) * inputRate + (Number(outputTokens || 0) / 1_000_000) * outputRate;
  return Math.max(0, Math.round(majorCurrencyCost * 1_000_000));
}

export function summarizeTaskRuns(runs = []) {
  const items = Array.isArray(runs) ? runs : [];
  const operationalItems = items.filter((run) => run.provider !== "human");
  const finished = operationalItems.filter((run) => ["success", "failed"].includes(run.status));
  const successful = finished.filter((run) => run.status === "success");
  const successItems = operationalItems.reduce((sum, run) => sum + positive(run.successItems), 0);
  const failedItems = operationalItems.reduce((sum, run) => sum + positive(run.failedItems), 0);
  const reviewedItems = items.reduce((sum, run) => sum + positive(run.humanReviewedItems), 0);
  const corrections = items.reduce((sum, run) => sum + positive(run.humanCorrections), 0);
  const costMicros = operationalItems.reduce((sum, run) => sum + positive(run.costMicros), 0);
  const inputTokens = operationalItems.reduce((sum, run) => sum + positive(run.inputTokens), 0);
  const outputTokens = operationalItems.reduce((sum, run) => sum + positive(run.outputTokens), 0);
  const durationValues = operationalItems.map((run) => positive(run.durationMs)).filter(Boolean);
  const unitDivisor = successItems || successful.length;
  const orderedOperationalItems = [...operationalItems].sort((left, right) => timestamp(right.createdAt) - timestamp(left.createdAt));
  const recentItems = orderedOperationalItems.slice(0, 10);
  const recentFinished = recentItems.filter((run) => ["success", "failed"].includes(run.status));
  const latestOperationalRun = orderedOperationalItems[0] || null;
  const currentVersionKey = latestOperationalRun ? taskVersionKey(latestOperationalRun) : "";
  const currentVersionItems = currentVersionKey
    ? operationalItems.filter((run) => taskVersionKey(run) === currentVersionKey)
    : [];
  const currentVersionFinished = currentVersionItems.filter((run) => ["success", "failed"].includes(run.status));
  const currentVersionsByTask = Array.from(groupBy(operationalItems, (run) => run.taskType || "unknown").entries())
    .map(([taskType, taskRuns]) => summarizeCurrentTaskVersion(taskType, taskRuns))
    .filter(Boolean)
    .sort((left, right) => timestamp(right.lastRunAt) - timestamp(left.lastRunAt));
  const byTask = Array.from(groupBy(operationalItems, (run) => run.taskType || "unknown").entries())
    .map(([taskType, taskRuns]) => {
      const taskFinished = taskRuns.filter((run) => ["success", "failed"].includes(run.status));
      const taskSuccessful = taskFinished.filter((run) => run.status === "success");
      const taskSuccessItems = taskRuns.reduce((sum, run) => sum + positive(run.successItems), 0);
      const taskCost = taskRuns.reduce((sum, run) => sum + positive(run.costMicros), 0);
      const taskReviewed = taskRuns.reduce((sum, run) => sum + positive(run.humanReviewedItems), 0);
      const taskCorrections = taskRuns.reduce((sum, run) => sum + positive(run.humanCorrections), 0);
      return {
        taskType,
        runCount: taskRuns.length,
        successRate: percent(taskSuccessful.length, taskFinished.length),
        correctionRate: taskReviewed ? percent(taskCorrections, taskReviewed) : null,
        unitCostMicros: taskSuccessItems || taskSuccessful.length ? Math.round(taskCost / (taskSuccessItems || taskSuccessful.length)) : null,
      };
    })
    .sort((left, right) => right.runCount - left.runCount);

  return {
    runCount: items.length,
    operationalRunCount: operationalItems.length,
    completedRunCount: finished.length,
    successfulRunCount: successful.length,
    completeTaskSuccessRate: percent(successful.length, finished.length),
    recentRunCount: recentFinished.length,
    recentTaskSuccessRate: percent(recentFinished.filter((run) => run.status === "success").length, recentFinished.length),
    currentVersionRunCount: currentVersionFinished.length,
    currentVersionTaskSuccessRate: percent(
      currentVersionFinished.filter((run) => run.status === "success").length,
      currentVersionFinished.length,
    ),
    currentVersion: latestOperationalRun
      ? {
          taskType: latestOperationalRun.taskType || "unknown",
          provider: latestOperationalRun.provider || "",
          model: latestOperationalRun.modelVersion || latestOperationalRun.model || "",
          skillName: latestOperationalRun.skillName || "",
          skillVersion: latestOperationalRun.skillVersion || "",
          promptVersion: latestOperationalRun.promptVersion || "",
        }
      : null,
    currentVersionsByTask,
    itemSuccessRate: percent(successItems, successItems + failedItems),
    humanReviewedItems: reviewedItems,
    humanCorrections: corrections,
    humanCorrectionRate: reviewedItems ? percent(corrections, reviewedItems) : null,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    totalCostMicros: costMicros,
    unitTaskCostMicros: unitDivisor ? Math.round(costMicros / unitDivisor) : null,
    averageDurationMs: durationValues.length
      ? Math.round(durationValues.reduce((sum, value) => sum + value, 0) / durationValues.length)
      : null,
    byTask,
  };
}

function summarizeCurrentTaskVersion(taskType, taskRuns) {
  const ordered = [...taskRuns].sort((left, right) => timestamp(right.createdAt) - timestamp(left.createdAt));
  const latest = ordered[0];
  if (!latest) return null;
  const versionKey = taskVersionKey(latest);
  const currentRuns = ordered.filter((run) => taskVersionKey(run) === versionKey);
  const finished = currentRuns.filter((run) => ["success", "failed"].includes(run.status));
  const successful = finished.filter((run) => run.status === "success");
  const successItems = currentRuns.reduce((sum, run) => sum + positive(run.successItems), 0);
  const costMicros = currentRuns.reduce((sum, run) => sum + positive(run.costMicros), 0);
  const durationValues = currentRuns.map((run) => positive(run.durationMs)).filter(Boolean);
  return {
    taskType,
    runCount: finished.length,
    successRate: percent(successful.length, finished.length),
    provider: latest.provider || "",
    model: latest.modelVersion || latest.model || "",
    skillName: latest.skillName || "",
    skillVersion: latest.skillVersion || "",
    promptVersion: latest.promptVersion || "",
    workflowVersion: latest.workflowVersion || "",
    unitCostMicros:
      successItems || successful.length ? Math.round(costMicros / (successItems || successful.length)) : null,
    averageDurationMs: durationValues.length
      ? Math.round(durationValues.reduce((sum, value) => sum + value, 0) / durationValues.length)
      : null,
    lastRunAt: latest.createdAt || latest.completedAt || null,
  };
}

function estimateTokens(value) {
  const text = String(value || "");
  const chinese = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const other = Math.max(0, text.length - chinese);
  return Math.max(0, Math.ceil(chinese / 1.6 + other / 4));
}

function finiteRate(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function percent(value, total) {
  return total ? Math.round((value / total) * 1000) / 10 : 0;
}

function groupBy(items, keyFn) {
  const groups = new Map();
  for (const item of items) {
    const key = keyFn(item);
    const group = groups.get(key) || [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}

function taskVersionKey(run) {
  return [
    run.taskType,
    run.provider,
    run.modelVersion || run.model,
    run.skillName,
    run.skillVersion,
    run.promptVersion,
  ]
    .map((value) => String(value || ""))
    .join("|");
}

function timestamp(value) {
  const time = new Date(value || 0).getTime();
  return Number.isFinite(time) ? time : 0;
}
