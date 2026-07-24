import { PrismaClient } from "@prisma/client";
import { buildCrossPaperAnalysis } from "../src/lib/cross-paper-analysis.mjs";
import { buildClaimEvidenceTrace } from "../src/lib/evidence-trace.mjs";
import { summarizeTaskRuns } from "../src/lib/task-metrics.mjs";

const prisma = new PrismaClient();
const strict = process.argv.includes("--strict");
const inactivePattern = /不可采用|AI复核未通过|证据无法定位|原文无法定位/;

try {
  const [papers, claims, taskRuns] = await Promise.all([
    prisma.paper.findMany({
      select: {
        id: true,
        title: true,
        journal: true,
        year: true,
        doi: true,
        researchMethod: true,
        researchRegion: true,
        researchObject: true,
        dataSources: true,
        authors: {
          select: { author: { select: { name: true } } },
          orderBy: { order: "asc" },
        },
      },
    }),
    prisma.claim.findMany({
      include: {
        evidenceLinks: {
          include: {
            paper: {
              select: {
                id: true,
                title: true,
                journal: true,
                year: true,
                doi: true,
                authors: {
                  select: { author: { select: { name: true } } },
                  orderBy: { order: "asc" },
                },
              },
            },
            excerpt: {
              select: {
                id: true,
                content: true,
                pageNumber: true,
                sourceSection: true,
                comment: true,
              },
            },
          },
        },
        evidences: {
          include: {
            paper: {
              select: {
                id: true,
                title: true,
                journal: true,
                year: true,
                doi: true,
                authors: {
                  select: { author: { select: { name: true } } },
                  orderBy: { order: "asc" },
                },
              },
            },
            excerpt: {
              select: {
                id: true,
                content: true,
                pageNumber: true,
                sourceSection: true,
                comment: true,
              },
            },
          },
        },
      },
    }),
    prisma.taskRun.findMany({
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
  ]);

  const activeClaims = claims.filter((claim) => !inactivePattern.test(String(claim.tags || "")));
  const traces = activeClaims.map((claim) => buildClaimEvidenceTrace(claim));
  const crossPaperAnalysis = buildCrossPaperAnalysis(
    activeClaims,
    papers.map((paper) => paper.id),
    papers,
  );
  const taskMetrics = summarizeTaskRuns(taskRuns);
  const metadata = summarizeMetadata(papers);
  const trace = summarizeTraces(traces);
  const gates = buildGates({ trace, crossPaperAnalysis, metadata, taskMetrics });
  const result = {
    auditedAt: new Date().toISOString(),
    scope: {
      paperCount: papers.length,
      activeClaimCount: activeClaims.length,
      inactiveClaimCount: claims.length - activeClaims.length,
      recordedTaskRunCount: taskRuns.length,
    },
    evidenceTrace: trace,
    crossPaperAnalysis: {
      ...crossPaperAnalysis.summary,
      verifiedClusterCount: crossPaperAnalysis.clusters.filter((cluster) => cluster.verified).length,
      writableClusterCount: crossPaperAnalysis.clusters.filter((cluster) => cluster.writable).length,
      evidenceBackedGapCount: crossPaperAnalysis.gaps.filter((gap) => gap.status === "evidence_backed_candidate").length,
      verificationRequiredGapCount: crossPaperAnalysis.gaps.filter((gap) => gap.status === "verification_required").length,
      disputePreview: crossPaperAnalysis.disputes.slice(0, 5).map(clusterPreview),
      gapPreview: crossPaperAnalysis.gaps.slice(0, 5).map((gap) => ({
        title: gap.title,
        status: gap.status,
        score: gap.score,
        evidenceBasis: gap.evidenceBasis,
        missingEvidence: gap.missingEvidence,
      })),
    },
    metadata,
    taskMetrics,
    versionTrace: {
      modelVersions: unique(taskRuns.map(formatModelTrace)),
      skillVersions: unique(taskRuns.map((run) => [run.skillName, run.skillVersion].filter(Boolean).join("@"))),
      workflowVersions: unique(taskRuns.map((run) => run.workflowVersion)),
      promptVersions: unique(taskRuns.map((run) => run.promptVersion)),
    },
    gates,
    status: gates.every((gate) => gate.pass) ? "PASS" : "NEEDS_WORK",
  };

  console.log(JSON.stringify(result, null, 2));
  if (strict && result.status !== "PASS") process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

function summarizeTraces(traces) {
  const sourceCount = sum(traces, (trace) => trace.sourceCount);
  const completeCount = sum(traces, (trace) => trace.completeCount);
  const usableCount = sum(traces, (trace) => trace.usableCount);
  const pageCoveredCount = sum(traces, (trace) => Math.round((trace.pageCoverage / 100) * trace.sourceCount));
  const sourceTextCoveredCount = sum(traces, (trace) => Math.round((trace.sourceTextCoverage / 100) * trace.sourceCount));
  const readerLocatorCoveredCount = sum(traces, (trace) => Math.round((trace.readerLocatorCoverage / 100) * trace.sourceCount));
  return {
    claimCount: traces.length,
    completeClaimCount: traces.filter((trace) => trace.status === "complete").length,
    partialClaimCount: traces.filter((trace) => trace.status === "partial").length,
    blockedClaimCount: traces.filter((trace) => trace.status === "blocked").length,
    sourceCount,
    completeSourceCount: completeCount,
    usableSourceCount: usableCount,
    completeCoverage: percent(completeCount, sourceCount),
    usableCoverage: percent(usableCount, sourceCount),
    pageCoverage: percent(pageCoveredCount, sourceCount),
    sourceTextCoverage: percent(sourceTextCoveredCount, sourceCount),
    readerLocatorCoverage: percent(readerLocatorCoveredCount, sourceCount),
    averageTraceScore: traces.length ? Math.round(sum(traces, (trace) => trace.score) / traces.length) : 0,
    topRepairs: aggregateRepairs(traces),
  };
}

function formatModelTrace(run) {
  const provider = String(run.provider || "").trim();
  const model = String(run.model || "").trim();
  const modelVersion = String(run.modelVersion || "").trim();
  const configuredModel = [provider, model].filter(Boolean).join("/");
  if (!modelVersion || modelVersion === model) return configuredModel;
  return `${configuredModel || "unknown"}@${modelVersion}`;
}

function summarizeMetadata(papers) {
  const withAuthors = papers.filter((paper) => paper.authors.some((item) => clean(item.author?.name))).length;
  const withJournal = papers.filter((paper) => clean(paper.journal)).length;
  const withYear = papers.filter((paper) => Number.isInteger(paper.year) && paper.year > 1500).length;
  const withDoi = papers.filter((paper) => normalizeDoi(paper.doi)).length;
  const validDoi = papers.filter((paper) => /^10\.\d{4,9}\/\S+$/i.test(normalizeDoi(paper.doi))).length;
  const citationReady = papers.filter(
    (paper) =>
      clean(paper.title) &&
      paper.authors.some((item) => clean(item.author?.name)) &&
      Number.isInteger(paper.year) &&
      paper.year > 1500,
  ).length;
  return {
    paperCount: papers.length,
    authorCoverage: percent(withAuthors, papers.length),
    journalCoverage: percent(withJournal, papers.length),
    yearCoverage: percent(withYear, papers.length),
    doiCoverage: percent(withDoi, papers.length),
    validDoiCoverage: percent(validDoi, papers.length),
    citationReadyCoverage: percent(citationReady, papers.length),
    note: "“引用就绪”只表示本地题录字段齐全；DOI 注册状态仍应通过 Crossref 等独立来源核验。",
  };
}

function buildGates({ trace, crossPaperAnalysis, metadata, taskMetrics }) {
  const gates = [
    gate("原文证据可用覆盖", trace.usableCoverage, 90, "补齐被阻断的原文证据"),
    gate("证据页码覆盖", trace.pageCoverage, 85, "回到 PDF 定位页码"),
    gate("原文一键定位覆盖", trace.readerLocatorCoverage, 90, "补齐可直接打开的文献、页码和原句查询参数"),
    gate("证据完整追溯覆盖", trace.completeCoverage, 75, "补齐页码、摘录锚点和来源字段"),
    gate("引用就绪覆盖", metadata.citationReadyCoverage, 90, "核对作者、年份和题名"),
    gate("期刊覆盖", metadata.journalCoverage, 85, "联网补元数据或人工确认期刊"),
    {
      name: "可写跨文献观点簇",
      value: crossPaperAnalysis.clusters.filter((cluster) => cluster.writable).length,
      target: 3,
      unit: "个",
      pass: crossPaperAnalysis.clusters.filter((cluster) => cluster.writable).length >= 3,
      nextAction: "为相近观点补齐至少两篇独立文献、页码和人工确认",
    },
    {
      name: "有证据约束的争议或空白",
      value: crossPaperAnalysis.gaps.filter((gap) => gap.status === "evidence_backed_candidate").length,
      target: 1,
      unit: "个",
      pass: crossPaperAnalysis.gaps.some((gap) => gap.status === "evidence_backed_candidate"),
      nextAction: "补充反向证据、边界条件和方法差异",
    },
    {
      name: "完整任务成功率记录",
      value: taskMetrics.completeTaskSuccessRate,
      target: 90,
      unit: "%",
      pass: taskMetrics.completedRunCount > 0 && taskMetrics.completeTaskSuccessRate >= 90,
      nextAction: taskMetrics.completedRunCount ? "检查失败任务并分类修复" : "先运行一次 AI 精读或综述任务以建立基线",
    },
    {
      name: "人工纠错率记录",
      value: taskMetrics.humanCorrectionRate,
      target: 0,
      unit: "%",
      pass: taskMetrics.humanReviewedItems > 0,
      nextAction: taskMetrics.humanReviewedItems ? "继续积累审核样本，按任务类型定位高纠错环节" : "人工确认或修改建议时记录审核结果",
    },
    {
      name: "单位任务成本可计算",
      value: taskMetrics.unitTaskCostMicros ?? 0,
      target: 1,
      unit: "微货币单位",
      pass: taskMetrics.totalCostMicros > 0,
      nextAction: "在 .env 配置模型输入与输出的每百万 token 价格",
    },
  ];
  return gates.map((item) =>
    item.pass
      ? {
          ...item,
          nextAction: "已通过，持续监测；数据或模型版本变化后重新审计。",
        }
      : item,
  );
}

function gate(name, value, target, nextAction) {
  return { name, value, target, unit: "%", pass: value >= target, nextAction };
}

function clusterPreview(cluster) {
  return {
    title: cluster.title,
    kind: cluster.kind,
    status: cluster.status,
    paperCount: cluster.paperCount,
    evidenceCount: cluster.evidenceCount,
    traceCoverage: cluster.trace.completeCoverage,
    conflictAxes: cluster.conflictAxes,
  };
}

function aggregateRepairs(traces) {
  const counts = new Map();
  for (const trace of traces) {
    for (const item of trace.missing || []) counts.set(item.label, (counts.get(item.label) || 0) + item.count);
  }
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 8);
}

function sum(items, selector) {
  return items.reduce((total, item) => total + Number(selector(item) || 0), 0);
}

function percent(value, total) {
  return total ? Math.round((value / total) * 1000) / 10 : 0;
}

function unique(values) {
  return Array.from(new Set(values.map(clean).filter(Boolean))).sort();
}

function normalizeDoi(value) {
  return clean(value)
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]\s*/i, "")
    .replace(/[),.;，。]+$/, "");
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
