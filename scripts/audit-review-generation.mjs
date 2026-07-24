const baseUrl = process.env.WORKBENCH_BASE_URL || "http://127.0.0.1:3000";
const researchTopic = process.env.REVIEW_AUDIT_TOPIC || "农业社会化服务、数字农业与农民增收";

const paperResponse = await fetch(`${baseUrl}/api/papers`);
if (!paperResponse.ok) throw new Error(`无法读取文献库：HTTP ${paperResponse.status}。请先启动工作台。`);

const paperPayload = await paperResponse.json();
const paperIds = Array.isArray(paperPayload.papers) ? paperPayload.papers.map((paper) => paper.id).filter(Boolean) : [];
if (!paperIds.length) throw new Error("文献库为空，无法执行综述回归。");

const reviewResponse = await fetch(`${baseUrl}/api/review/top-journal`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ paperIds, researchTopic, forceAi: true }),
});
const review = await reviewResponse.json().catch(() => ({}));
if (!reviewResponse.ok) throw new Error(review.error || `综述接口失败：HTTP ${reviewResponse.status}`);

const gaps = Array.isArray(review.researchGaps) ? review.researchGaps : [];
const unverifiedParagraphViolations = gaps.filter(
  (gap) =>
    !gap.formalParagraphReady &&
    (!/^暂不(?:生成正式|建议写成(?:正式)?)综述段落/.test(String(gap.writableParagraph || "")) ||
      !String(gap.writableParagraph || "").includes("核验任务")),
);
const verifiedParagraphViolations = gaps.filter(
  (gap) => gap.formalParagraphReady && (!(gap.verifiedSynthesisIds?.length) || !String(gap.writableParagraph || "").trim()),
);
const generatedPlaceholderEvidence = gaps.flatMap((gap) =>
  (gap.evidenceCandidates || [])
    .filter((candidate) =>
      /AI\s*摘要草稿|结论状态[：:]\s*(?:尚未|未能|暂无)|尚未在(?:摘要|结果|结论|正文).{0,32}(?:稳定定位|定位到)|系统根据已解析字段生成的候选摘录/.test(
        String(candidate.text || ""),
      ),
    )
    .map((candidate) => ({ gap: gap.title, text: String(candidate.text || "").slice(0, 100) })),
);
const maturityContradictions = gaps.filter((gap) => {
  const gateScore = Number(gap.cssciReviewGate?.score ?? -1);
  const maturityScore = Number(gap.maturityScore ?? -2);
  if (gateScore !== maturityScore) return true;
  if (gap.evidenceLevel === "low" && !/(阅读任务|检索假设)/.test(String(gap.maturityLabel || ""))) return true;
  return false;
});
const unsupportedSearchHypotheses = gaps.filter(
  (gap) =>
    String(gap.title || "").startsWith("AI 检索假设") &&
    ((gap.relatedPapers?.length || 0) > 0 || (gap.evidenceCandidates?.length || 0) > 0),
);
const unrelatedSupport = gaps.flatMap((gap) =>
  (gap.relatedPapers || [])
    .filter((paper) => !paperLooksRelatedToGap(paper.title, gap))
    .map((paper) => ({ gap: gap.title, paper: paper.title })),
);
const unverifiedDesignViolations = gaps.filter(
  (gap) =>
    !String(gap.feasibleDesign || "").startsWith("建议方案（未验证）") ||
    !String(gap.dataAndMethod || "").startsWith("建议方案（未验证）"),
);

const serialized = JSON.stringify(review);
const contaminationChecks = [
  { label: "乱码替代字符", pattern: /锟斤拷|�/ },
  { label: "模型协议或代码块残留", pattern: /evidenceSnippets|```/i },
  { label: "跨领域历史污染", pattern: /Foreign Direct Investment|统计水平上显著|103\*/i },
  { label: "网址碎片", pattern: /htt\s*p\s*s?|www\./i },
];
const contamination = contaminationChecks.filter(({ pattern }) => pattern.test(serialized));
const draft = String(review.reviewDraft?.fullDraft || "");
const draftCount = Number(draft.match(/当前材料基础：共\s*(\d+)\s*篇文献/)?.[1] || 0);
const draftCountMismatch = draftCount !== Number(review.meta?.paperCount || 0);
const excludedTopicLeak = !/人才|教育|高职|产教/.test(researchTopic) && /人才培养|高职院校|产教融合|职业教育/.test(draft);
const selectedCountMismatch =
  Number(review.meta?.selectedPaperCount || review.meta?.paperCount || 0) - Number(review.meta?.paperCount || 0) !==
  Number(review.meta?.excludedPaperCount || 0);

const audit = review.outputAudit || {};
const readiness = review.readiness || {};
const synthesis = review.crossPaperSynthesis || {};
const overallGate = review.overallGate || {};
const failures = [];
const reviewBlockers = [];
const failedAuditChecks = (audit.checks || []).filter((check) => check.status === "fail");
const warnedAuditChecks = (audit.checks || []).filter((check) => check.status === "warning");
if (failedAuditChecks.length || (audit.score || 0) < 90) failures.push(`输出门禁仅 ${audit.score || 0} 分（${audit.level || "missing"}）`);
if (!failedAuditChecks.length && warnedAuditChecks.length) {
  reviewBlockers.push(...warnedAuditChecks.map((check) => `${check.label}：${check.detail}`));
}
if (unverifiedParagraphViolations.length) failures.push(`${unverifiedParagraphViolations.length} 个未确认方向越权生成正文`);
if (verifiedParagraphViolations.length) failures.push(`${verifiedParagraphViolations.length} 个正式段落缺少已确认跨文献判断`);
if (generatedPlaceholderEvidence.length) failures.push(`${generatedPlaceholderEvidence.length} 条 AI 占位文本冒充原文证据`);
if (maturityContradictions.length) failures.push(`${maturityContradictions.length} 个空白卡的成熟度、证据级别或闸门分数互相矛盾`);
if (unsupportedSearchHypotheses.length) failures.push(`${unsupportedSearchHypotheses.length} 个 AI 检索假设错误继承了本地证据`);
if (unrelatedSupport.length) failures.push(`${unrelatedSupport.length} 条支撑文献与研究空白不同题`);
if (unverifiedDesignViolations.length) failures.push(`${unverifiedDesignViolations.length} 个数据/方法方案没有标明“未验证”`);
if (contamination.length) failures.push(`发现 ${contamination.length} 类乱码、网址碎片或领域污染`);
if (draftCountMismatch) failures.push(`草稿篇数 ${draftCount} 与实际纳入篇数 ${review.meta?.paperCount || 0} 不一致`);
if (selectedCountMismatch) failures.push("选中文献、纳入文献与排除文献的统计口径不一致");
if (excludedTopicLeak) failures.push("被排除的教育/人才主题文献仍混入综述草稿");
if (typeof readiness.frameworkScore !== "number" || typeof readiness.verifiedWritingScore !== "number") failures.push("未拆分框架完整度与可写度");
if (!review.meta?.aiEnhanced) failures.push("真实 AI 增强未完成");
if (typeof overallGate.score !== "number") failures.push("缺少统一的综述总体准备度");
if (!Number(synthesis.confirmedCount || 0) && Number(overallGate.score || 0) > 45) failures.push("没有已确认跨文献判断时总体准备度超过 45 分硬上限");
if (overallGate.status === "review_ready" && (Number(synthesis.confirmedCount || 0) < 3 || review.submissionCandidate?.status !== "review_ready")) {
  failures.push("总体门槛在跨文献判断或投稿候选未达标时错误显示为可精修");
}
if (!Number(synthesis.confirmedCount || 0) && Number(synthesis.pendingCount || 0)) {
  reviewBlockers.push(`${synthesis.pendingCount} 条跨文献候选判断等待用户核验，正式共识段落保持锁定`);
}
const verifiedSection = draft.split("## 一、已确认的跨文献判断")[1]?.split("## 二、")[0] || "";
const formalConsensusViolation = !Number(synthesis.confirmedCount || 0) && !/暂不生成正式综述段落/.test(verifiedSection);
if (formalConsensusViolation) failures.push("没有已确认跨文献判断时仍生成了正式共识段落");

const report = {
  selectedPaperCount: review.meta?.selectedPaperCount ?? paperIds.length,
  includedPaperCount: review.meta?.paperCount || 0,
  excludedPaperCount: review.meta?.excludedPaperCount || 0,
  provider: review.meta?.provider || "local",
  aiEnhanced: Boolean(review.meta?.aiEnhanced),
  frameworkScore: readiness.frameworkScore,
  verifiedWritingScore: readiness.verifiedWritingScore,
  crossPaperVerificationScore: readiness.crossPaperVerificationScore,
  confirmedCrossPaperCount: synthesis.confirmedCount || 0,
  pendingCrossPaperCount: synthesis.pendingCount || 0,
  verifiedParagraphCount: synthesis.verifiedParagraphCount || 0,
  outputAuditScore: audit.score,
  outputAuditLevel: audit.level,
  overallReadinessScore: overallGate.score,
  overallReadinessStatus: overallGate.status,
  researchGapCount: gaps.length,
  evidenceClueCount: review.meta?.evidenceCount || 0,
  unverifiedParagraphViolations: unverifiedParagraphViolations.length,
  verifiedParagraphViolations: verifiedParagraphViolations.length,
  generatedPlaceholderEvidence: generatedPlaceholderEvidence.length,
  maturityContradictions: maturityContradictions.length,
  unsupportedSearchHypotheses: unsupportedSearchHypotheses.length,
  unrelatedSupportCount: unrelatedSupport.length,
  unrelatedSupportExamples: unrelatedSupport.slice(0, 10),
  unverifiedDesignViolations: unverifiedDesignViolations.length,
  contaminationCount: contamination.length,
  contaminationTypes: contamination.map(({ label }) => label),
  draftCountMismatch,
  excludedTopicLeak,
  formalConsensusViolation,
  status: failures.length ? "FAIL" : reviewBlockers.length ? "NEEDS_USER_REVIEW" : "PASS",
  failures,
  reviewBlockers: Array.from(new Set(reviewBlockers)),
};

console.log(JSON.stringify(report, null, 2));
if (failures.length) process.exitCode = 1;

function paperLooksRelatedToGap(title, gap) {
  const text = String(title || "");
  const cluster = `${gap.cluster || ""} ${gap.title || ""}`;
  if (/跨主题检索假设/.test(cluster)) return false;
  if (/农业社会化服务/.test(cluster)) return /社会化服务|农业服务|服务体系|农机作业服务|农机服务|服务市场|小农|生产托管|合作社|组织化|服务供给|服务外包/.test(text);
  if (/技术推广|推广体系|extension/.test(cluster)) return /技术推广|农业推广|推广体系|农技|extension|采纳|推广服务|推广人员/i.test(text);
  if (/风险|保险|不确定/.test(cluster)) return /风险|保险|不确定|韧性|冲击|灾害|风险偏好/.test(text);
  if (/农民增收|收入/.test(cluster)) return /增收|收入|收益|受益|共同富裕|劳动转移|要素配置|分配|收入韧性/.test(text);
  if (/数字/.test(cluster)) return /数字|智慧|人工智能|AI|物联网|数智|数字乡村|数字农业|电商|互联网/i.test(text);
  if (/生产率|效率|全要素|TFP/i.test(cluster)) return /生产率|效率|全要素|TFP|高质量发展|技术效率|绿色全要素/i.test(text);
  if (/绿色|韧性|气候/.test(cluster)) return /绿色|韧性|气候|碳|生态|环境|灾害|适应|green|climate|resilience/i.test(text);
  return true;
}
