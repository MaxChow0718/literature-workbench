import { prisma } from "@/lib/prisma";
import { inferPublicationKind } from "@/lib/text-quality";

export type WorkbenchTaskType =
  | "metadata"
  | "ocr"
  | "key_info"
  | "knowledge"
  | "evidence"
  | "review_matrix"
  | "ai_failed";

export type WorkbenchTaskPriority = "high" | "medium" | "low";

export type WorkbenchTask = {
  id: string;
  type: WorkbenchTaskType;
  title: string;
  description: string;
  paperId?: string | null;
  paperTitle?: string | null;
  href: string;
  actionLabel: string;
  priority: WorkbenchTaskPriority;
  source: "paper" | "aiSuggestion" | "keyInfoExtraction" | "system";
  createdAt: string;
};

type BuildTaskOptions = {
  limit?: number;
};

export async function buildWorkbenchTasks(userId: string, options: BuildTaskOptions = {}) {
  const limit = options.limit ?? 12;
  const [papers, suggestions] = await Promise.all([
    prisma.paper.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        abstract: true,
        journal: true,
        publisher: true,
        year: true,
        fileName: true,
        ocrStatus: true,
        status: true,
        researchTopic: true,
        researchMethod: true,
        mainFindings: true,
        updatedAt: true,
        authors: {
          select: { author: { select: { name: true } } },
          orderBy: { order: "asc" },
        },
        keyInfoExtractions: {
          where: { status: "pending" },
          select: { id: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        _count: {
          select: {
            excerpts: true,
            evidenceLinks: true,
            evidences: true,
            knowledgeNodes: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 80,
    }),
    prisma.aiSuggestion.findMany({
      where: { userId, status: "pending" },
      select: {
        id: true,
        type: true,
        content: true,
        reason: true,
        paperId: true,
        createdAt: true,
        paper: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 80,
    }),
  ]);

  const tasks: WorkbenchTask[] = [];

  for (const paper of papers) {
    const authorCount = paper.authors.length;
    const missingFields = getMissingMetadataFields({
      title: paper.title,
      fileName: paper.fileName,
      authorCount,
      journal: paper.journal,
      publisher: paper.publisher,
      year: paper.year,
      abstract: paper.abstract,
    });

    if (missingFields.length > 0) {
      tasks.push({
        id: `metadata:${paper.id}`,
        type: "metadata",
        title: `补全文献信息：${missingFields.join("、")}`,
        description: "先确认题名、作者、期刊、年份和摘要。确认后，知识网络、证据链和文献矩阵会更可靠。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/papers/${paper.id}`,
        actionLabel: "去补全",
        priority: missingFields.includes("题名") || missingFields.includes("作者") ? "high" : "medium",
        source: "paper",
        createdAt: paper.updatedAt.toISOString(),
      });
    }

    if (paper.ocrStatus === "needs_ocr") {
      tasks.push({
        id: `ocr:${paper.id}`,
        type: "ocr",
        title: "这篇 PDF 需要 OCR 或人工补录",
        description: "当前文本层质量不足，系统不会用乱码生成知识网络。请先运行 OCR，或补录摘要和核心信息。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/papers/${paper.id}`,
        actionLabel: "处理 OCR",
        priority: "high",
        source: "paper",
        createdAt: paper.updatedAt.toISOString(),
      });
    }

    const pendingExtraction = paper.keyInfoExtractions[0];
    const hasCoreKeyInfo = hasUsefulText(paper.researchTopic) && hasUsefulText(paper.researchMethod) && hasUsefulText(paper.mainFindings);
    if (pendingExtraction) {
      tasks.push({
        id: `key-info:${pendingExtraction.id}`,
        type: "key_info",
        title: "确认 AI 提取的主题、方法和结论",
        description: "AI 已经给出研究主题、方法、理论、结论等候选项。你确认后，它们才会进入正式矩阵和知识网络。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/papers/${paper.id}`,
        actionLabel: "去确认",
        priority: "medium",
        source: "keyInfoExtraction",
        createdAt: pendingExtraction.createdAt.toISOString(),
      });
    }

    if (!pendingExtraction && !hasCoreKeyInfo && paper.ocrStatus !== "needs_ocr") {
      tasks.push({
        id: `key-info-needed:${paper.id}`,
        type: "key_info",
        title: "生成并确认这篇文献的精读卡片",
        description: "缺少研究主题、方法或主要结论。先生成导师式精读建议，再确认哪些内容能进入正式矩阵。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/papers/${paper.id}#key-info-review`,
        actionLabel: "去生成",
        priority: missingFields.length > 0 ? "medium" : "high",
        source: "paper",
        createdAt: paper.updatedAt.toISOString(),
      });
    }

    const evidenceCount = paper._count.excerpts + paper._count.evidenceLinks + paper._count.evidences;
    if (hasCoreKeyInfo && evidenceCount === 0) {
      tasks.push({
        id: `evidence-needed:${paper.id}`,
        type: "evidence",
        title: "为这篇文献保存至少 1 条原文证据",
        description: "没有原文摘录时，AI 结论只能当候选。去阅读页选中能支撑结论的句子，保存为证据句。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/reader?paperId=${paper.id}`,
        actionLabel: "去选句",
        priority: "medium",
        source: "paper",
        createdAt: paper.updatedAt.toISOString(),
      });
    }

    if (hasCoreKeyInfo && paper._count.knowledgeNodes === 0) {
      tasks.push({
        id: `knowledge-needed:${paper.id}`,
        type: "knowledge",
        title: "把这篇文献接入知识网络",
        description: "文献已有核心字段，但还没有关联主题、理论、方法或变量节点。接入后才能形成网络和综述脉络。",
        paperId: paper.id,
        paperTitle: displayPaperTitle(paper.title, paper.fileName),
        href: `/knowledge?q=${encodeURIComponent(paper.researchTopic || paper.title)}`,
        actionLabel: "去关联",
        priority: "medium",
        source: "paper",
        createdAt: paper.updatedAt.toISOString(),
      });
    }
  }

  for (const suggestion of suggestions) {
    const task = taskFromSuggestion(suggestion);
    if (task) tasks.push(task);
  }

  if (papers.length >= 3) {
    tasks.push({
      id: "review-matrix:library",
      type: "review_matrix",
      title: "用已确认文献生成一版文献矩阵",
      description: "适合在补完题名、作者、摘要后生成。矩阵会按主题、方法、理论、结论和不足整理，而不是直接替你写论文。",
      href: "/review",
      actionLabel: "生成矩阵",
      priority: "low",
      source: "system",
      createdAt: new Date().toISOString(),
    });
  }

  const uniqueTasks = dedupeTasks(tasks)
    .sort((a, b) => priorityWeight(b.priority) - priorityWeight(a.priority) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit);

  return {
    tasks: uniqueTasks,
    taskStats: {
      total: uniqueTasks.length,
      high: uniqueTasks.filter((task) => task.priority === "high").length,
      metadata: uniqueTasks.filter((task) => task.type === "metadata").length,
      knowledge: uniqueTasks.filter((task) => task.type === "knowledge").length,
      evidence: uniqueTasks.filter((task) => task.type === "evidence").length,
    },
  };
}

function getMissingMetadataFields(input: {
  title: string;
  fileName?: string | null;
  authorCount: number;
  journal?: string | null;
  publisher?: string | null;
  year?: number | null;
  abstract?: string | null;
}) {
  const missing: string[] = [];
  if (isWeakTitle(input.title, input.fileName)) missing.push("题名");
  if (input.authorCount === 0) missing.push("作者");
  const publicationKind = inferPublicationKind({ fileName: input.fileName, title: input.title, source: input.publisher });
  if (!input.journal?.trim() && publicationKind === "journal-article") missing.push("期刊");
  if (!input.year) missing.push("年份");
  if (!input.abstract?.trim()) missing.push("摘要");
  return missing;
}

function isWeakTitle(title: string, fileName?: string | null) {
  const normalizedTitle = normalizeLoose(title);
  const normalizedFileName = normalizeLoose((fileName || "").replace(/\.pdf$/i, ""));
  if (!normalizedTitle) return true;
  if (normalizedTitle.includes("待识别文献")) return true;
  if (normalizedTitle.includes("未命名文献")) return true;
  if (/^(untitled|unknown|document|paper|pdf|srproofread|proofread|fulltext|download|scan|caj|cnki)\d*$/.test(normalizedTitle)) return true;
  if (normalizedFileName && normalizedTitle === normalizedFileName && /proof|scan|download|fulltext|cnki|caj|全文|正文/i.test(fileName || "")) return true;
  return false;
}

function normalizeLoose(value: string) {
  return value.toLowerCase().replace(/[\s_\-().，。、《》【】[\]]+/g, "").trim();
}

function hasUsefulText(value?: string | null) {
  const text = String(value || "").trim();
  return Boolean(text) && !/^(待确认|未识别|暂无|未定位|需要补证据|人工确认)$/i.test(text);
}

function displayPaperTitle(title: string, fileName?: string | null) {
  if (!isWeakTitle(title, fileName)) return title;
  return fileName ? `文件：${fileName}` : "待识别文献";
}

function taskFromSuggestion(suggestion: {
  id: string;
  type: string;
  content: string;
  reason?: string | null;
  paperId?: string | null;
  createdAt: Date;
  paper?: { title: string } | null;
}): WorkbenchTask | null {
  const paperTitle = suggestion.paper?.title ?? null;
  const preview = suggestion.reason || previewSuggestionContent(suggestion.content);
  const base = {
    id: `suggestion:${suggestion.id}`,
    paperId: suggestion.paperId,
    paperTitle,
    createdAt: suggestion.createdAt.toISOString(),
    source: "aiSuggestion" as const,
  };

  if (suggestion.type === "knowledge_node" || suggestion.type === "suggest_knowledge_nodes") {
    return {
      ...base,
      type: "knowledge",
      title: "确认是否点亮知识网络节点",
      description: preview || "系统发现了可进入知识网络的主题、理论、方法或变量。确认前不会写入正式知识网络。",
      href: "/knowledge",
      actionLabel: "去点亮",
      priority: "medium",
    };
  }

  if (suggestion.type === "evidence_claim" || suggestion.type === "suggest_claims") {
    return {
      ...base,
      type: "evidence",
      title: "确认是否加入观点证据链",
      description: preview || "系统发现了可能支撑综述观点的原文句。确认后可进入证据链，用于后续综述素材。",
      href: "/evidence",
      actionLabel: "去确认",
      priority: "medium",
    };
  }

  if (suggestion.type === "ocr_needed") {
    return {
      ...base,
      type: "ocr",
      title: "处理文本质量问题",
      description: preview || "这篇文献可能需要 OCR 或人工补录，先处理后再生成知识网络和矩阵。",
      href: suggestion.paperId ? `/papers/${suggestion.paperId}` : "/library",
      actionLabel: "去处理",
      priority: "high",
    };
  }

  if (suggestion.type === "ai_processing_failed") {
    return {
      ...base,
      type: "ai_failed",
      title: "AI 解析失败，需要重试或补录",
      description: preview || "系统没有得到稳定结果。建议打开文献详情页，先补摘要或重新提取文本。",
      href: suggestion.paperId ? `/papers/${suggestion.paperId}` : "/library",
      actionLabel: "查看原因",
      priority: "high",
    };
  }

  if (suggestion.type === "key_info_extraction") {
    return {
      ...base,
      type: "key_info",
      title: "确认关键内容提取结果",
      description: preview || "AI 提取内容需要人工确认，确认后才进入正式字段。",
      href: suggestion.paperId ? `/papers/${suggestion.paperId}` : "/library",
      actionLabel: "去确认",
      priority: "medium",
    };
  }

  return null;
}

function previewSuggestionContent(content: string) {
  try {
    const parsed = JSON.parse(content) as {
      title?: string;
      reason?: string;
      originalText?: string;
      description?: string;
      suggestions?: { title?: string; reason?: string }[];
      claims?: { title?: string; statement?: string; reason?: string }[];
      nodes?: { title?: string; reason?: string }[];
    };
    return (
      parsed.reason ||
      parsed.description ||
      parsed.title ||
      parsed.originalText ||
      parsed.suggestions?.[0]?.reason ||
      parsed.suggestions?.[0]?.title ||
      parsed.claims?.[0]?.reason ||
      parsed.claims?.[0]?.statement ||
      parsed.claims?.[0]?.title ||
      parsed.nodes?.[0]?.reason ||
      parsed.nodes?.[0]?.title ||
      ""
    );
  } catch {
    return content;
  }
}

function dedupeTasks(tasks: WorkbenchTask[]) {
  const seen = new Set<string>();
  return tasks.filter((task) => {
    const key = task.paperId ? [task.type, task.paperId].join("|") : [task.type, task.title, task.description.slice(0, 80)].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function priorityWeight(priority: WorkbenchTaskPriority) {
  return { high: 3, medium: 2, low: 1 }[priority];
}
