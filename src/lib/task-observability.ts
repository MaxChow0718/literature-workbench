import { prisma } from "@/lib/prisma";
import { calculateTaskCost, estimateTokenUsage } from "@/lib/task-metrics.mjs";

export type TaskTraceContext = {
  userId?: string;
  workspaceId?: string | null;
  paperId?: string | null;
  inputItems?: number;
  skillName?: string;
  skillVersion?: string;
  promptVersion?: string;
  workflowVersion?: string;
};

export type AiUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  source?: "provider" | "estimated";
};

const WORKFLOW_VERSION = process.env.WORKBENCH_WORKFLOW_VERSION || "evidence-workflow-2026.07";

const TASK_VERSION_RULES: Array<{
  pattern: RegExp;
  skillName: string;
  skillVersion: string;
  promptVersion: string;
}> = [
  { pattern: /translate|翻译/i, skillName: "academic_translation", skillVersion: "2.2.0", promptVersion: "translation-json-v3" },
  { pattern: /rewrite|改写/i, skillName: "academic_rewrite", skillVersion: "2.1.0", promptVersion: "rewrite-grounded-v3" },
  { pattern: /key.?info|精读|extract/i, skillName: "paper_close_reading", skillVersion: "4.0.0", promptVersion: "evidence-card-v6" },
  { pattern: /review|综述|matrix/i, skillName: "evidence_review_synthesis", skillVersion: "4.2.0", promptVersion: "cross-paper-cssci-v6-compact" },
  { pattern: /claim|evidence|观点|证据/i, skillName: "claim_evidence_reasoning", skillVersion: "3.2.0", promptVersion: "claim-trace-v4" },
  { pattern: /knowledge|知识/i, skillName: "knowledge_network", skillVersion: "3.0.0", promptVersion: "knowledge-network-v3" },
];

export function resolveTaskVersion(taskType: string, trace?: TaskTraceContext) {
  const rule = TASK_VERSION_RULES.find((item) => item.pattern.test(taskType));
  return {
    skillName: trace?.skillName || rule?.skillName || "general_research_assistant",
    skillVersion: trace?.skillVersion || rule?.skillVersion || "1.0.0",
    promptVersion: trace?.promptVersion || rule?.promptVersion || "json-grounded-v1",
    workflowVersion: trace?.workflowVersion || WORKFLOW_VERSION,
  };
}

export async function recordAiTaskRun(input: {
  taskType: string;
  status: "success" | "failed";
  provider?: string;
  model?: string;
  prompt: string;
  outputText?: string;
  usage?: AiUsage;
  durationMs: number;
  errorCode?: string;
  trace?: TaskTraceContext;
  attempts?: string[];
}) {
  const durationMs = Math.max(0, Math.round(input.durationMs));
  const completedAt = new Date();
  const startedAt = new Date(completedAt.getTime() - durationMs);
  const usage = normalizedUsage(input.usage, input.prompt, input.outputText || "");
  const costMicros = calculateTaskCost({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    inputCostPerMillion: process.env.AI_INPUT_COST_PER_MILLION,
    outputCostPerMillion: process.env.AI_OUTPUT_COST_PER_MILLION,
  });
  const versions = resolveTaskVersion(input.taskType, input.trace);
  try {
    const run = await prisma.taskRun.create({
      data: {
        userId: input.trace?.userId || null,
        workspaceId: input.trace?.workspaceId || null,
        paperId: input.trace?.paperId || null,
        taskType: input.taskType,
        status: input.status,
        provider: input.provider || null,
        model: input.model || null,
        modelVersion: input.model || null,
        skillName: versions.skillName,
        skillVersion: versions.skillVersion,
        workflowVersion: versions.workflowVersion,
        promptVersion: versions.promptVersion,
        inputItems: Math.max(0, Number(input.trace?.inputItems || 1)),
        outputItems: input.status === "success" ? 1 : 0,
        successItems: input.status === "success" ? 1 : 0,
        failedItems: input.status === "failed" ? 1 : 0,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        tokenSource: usage.source,
        costMicros,
        currency: process.env.AI_COST_CURRENCY || "USD",
        durationMs,
        errorCode: input.errorCode || null,
        metadataJson: JSON.stringify({
          attempts: (input.attempts || []).slice(0, 8),
          pricingConfigured: costMicros !== null,
        }),
        startedAt,
        completedAt,
      },
      select: { id: true },
    });
    return { id: run.id, usage, costMicros, currency: process.env.AI_COST_CURRENCY || "USD", versions };
  } catch {
    return { id: null, usage, costMicros, currency: process.env.AI_COST_CURRENCY || "USD", versions };
  }
}

export async function recordHumanReview(input: {
  taskType: string;
  userId?: string;
  workspaceId?: string | null;
  paperId?: string | null;
  reviewedItems?: number;
  corrections?: number;
  metadata?: Record<string, unknown>;
}) {
  const versions = resolveTaskVersion(input.taskType);
  try {
    return await prisma.taskRun.create({
      data: {
        userId: input.userId || null,
        workspaceId: input.workspaceId || null,
        paperId: input.paperId || null,
        taskType: input.taskType,
        status: "success",
        provider: "human",
        model: "manual-review",
        modelVersion: "human",
        skillName: versions.skillName,
        skillVersion: versions.skillVersion,
        workflowVersion: versions.workflowVersion,
        promptVersion: versions.promptVersion,
        inputItems: Math.max(0, Number(input.reviewedItems || 1)),
        outputItems: Math.max(0, Number(input.reviewedItems || 1)),
        successItems: Math.max(0, Number(input.reviewedItems || 1)),
        humanReviewedItems: Math.max(0, Number(input.reviewedItems || 1)),
        humanCorrections: Math.max(0, Number(input.corrections || 0)),
        tokenSource: "none",
        currency: process.env.AI_COST_CURRENCY || "USD",
        metadataJson: JSON.stringify(input.metadata || {}),
        completedAt: new Date(),
      },
    });
  } catch {
    return null;
  }
}

function normalizedUsage(usage: AiUsage | undefined, prompt: string, outputText: string) {
  const inputTokens = Number(usage?.inputTokens || 0);
  const outputTokens = Number(usage?.outputTokens || 0);
  if (usage && (Number.isFinite(Number(usage.inputTokens)) || Number.isFinite(Number(usage.outputTokens)))) {
    return {
      inputTokens: Math.max(0, Math.round(inputTokens)),
      outputTokens: Math.max(0, Math.round(outputTokens)),
      source: usage?.source || "provider",
    } as const;
  }
  return estimateTokenUsage(prompt, outputText);
}
