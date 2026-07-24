import { runAiJson } from "@/lib/ai-provider";
import type { LibrarySearchSource } from "@/lib/search";
import { safeCleanValue } from "@/lib/text-quality";

export type LibraryAnswerClaim = {
  judgment: string;
  explanation: string;
  sourceIds: string[];
  writingUse: string;
};

export type LibraryAnswer = {
  status: "ready" | "insufficient" | "ai_unavailable";
  provider: string;
  summary: string;
  answer: string;
  confidence: "high" | "medium" | "low";
  claims: LibraryAnswerClaim[];
  boundaries: string[];
  followUpQuestions: string[];
  sourceCount: number;
  sourcePaperCount: number;
};

type AiLibraryAnswer = {
  summary?: string;
  answer?: string;
  claims?: Array<{
    judgment?: string;
    explanation?: string;
    sourceIds?: string[];
    writingUse?: string;
  }>;
  boundaries?: string[];
  followUpQuestions?: string[];
};

export async function answerFromLibrarySources(question: string, inputSources: LibrarySearchSource[]) {
  const sources = inputSources.slice(0, 18);
  const paperCount = new Set(sources.map((source) => source.paperId)).size;
  const originalCount = sources.filter((source) => source.isOriginal).length;

  if (!sources.length || paperCount < 1) {
    return insufficientAnswer("当前范围没有检索到能回答这个问题的文献材料。请换一个更具体的问题，或先为相关文献完成精读与摘录。", sources);
  }

  const sourceText = sources
    .map((source, index) => {
      const page = source.pageNumber ? `，第 ${source.pageNumber} 页` : "，页码待核";
      const evidenceType = source.isOriginal ? "原文来源" : "已整理精读字段（需回原文核对）";
      return [
        `[S${index + 1}] ${evidenceType}`,
        `文献：${source.paperTitle}${source.year ? `（${source.year}）` : ""}${page}`,
        `位置：${source.sourceLabel}${source.section ? ` / ${source.section}` : ""}`,
        `内容：${safeCleanValue(source.originalText || source.context, "", 1000)}`,
        source.explanation ? `已有解释：${safeCleanValue(source.explanation, "", 320)}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const real = await runAiJson<AiLibraryAnswer>({
    task: "answer_local_library_question",
    system: [
      "你是一名严谨的中文科研文献分析师。",
      "你只能依据提供的本地来源回答，不得调用常识补充事实，不得编造作者、文献、页码、统计量、理论或因果关系。",
      "每一条学术判断都必须引用至少一个有效来源编号；证据不足时必须明确说不足。",
      "原文来源可以作为直接证据；已整理精读字段只能作为待回原文核对的线索。",
      "不得因为关键词相近就把不同研究对象、不同问题层级或不同因果方向合并为同一共识。",
      "所有输出必须是合法 JSON。",
    ].join("\n"),
    prompt: [
      `用户问题：${safeCleanValue(question, "", 500)}`,
      "请输出 JSON：summary, answer, claims, boundaries, followUpQuestions。",
      "summary：用 1 句话直接回答，30-90 字。",
      "answer：用 1-3 个简洁段落综合比较来源；区分共识、差异、边界或证据不足，不要逐篇复述摘要。",
      "claims：最多 4 条；每条包含 judgment（学术判断）、explanation（为什么这样判断及其边界）、sourceIds（只能填 S1 这类现有编号）、writingUse（引言/文献综述/理论机制/方法比较/结果讨论/研究空白之一）。",
      "若来源横跨多个主题或研究对象，应拆成不同判断；无法形成统一结论时直接说明‘不宜合并’，不要强行概括为共识。",
      "judgment 和 explanation 中使用文献题名、作者或研究对象描述来源，不要直接写 S1、S2；来源编号只放在 sourceIds。",
      "boundaries：列出 1-3 条当前材料不能证明什么，尤其说明样本、方法、页码或跨文献一致性不足。",
      "followUpQuestions：给出 2-3 个能继续推进研究的问题，不要泛泛建议多读文献。",
      "如果来源之间不能支持稳定结论，summary 和 answer 必须明确写‘当前证据不足’，但仍可指出具体缺口。",
      "本地来源如下：",
      sourceText,
    ].join("\n\n"),
    maxTokens: 1800,
    temperature: 0.15,
  });

  if (!real.ok) {
    return {
      ...insufficientAnswer("已找到本地来源，但真实 AI 当前不可用，因此没有把原文片段伪装成综合结论。请检查模型连接后重试。", sources),
      status: "ai_unavailable" as const,
      provider: real.provider,
    };
  }

  const sourceIdMap = new Map(sources.map((source, index) => [`S${index + 1}`, source]));
  const claims = (Array.isArray(real.data.claims) ? real.data.claims : [])
    .map((claim) => {
      const sourceIds = Array.from(new Set((claim.sourceIds ?? []).map(String).filter((id) => sourceIdMap.has(id)))).slice(0, 6);
      return {
        judgment: cleanAiNarrative(claim.judgment, "", 220),
        explanation: cleanAiNarrative(claim.explanation, "", 520),
        sourceIds,
        writingUse: normalizeWritingUse(claim.writingUse),
      };
    })
    .filter((claim) => claim.judgment.length >= 8 && claim.explanation.length >= 18 && claim.sourceIds.length > 0)
    .slice(0, 4);

  if (!claims.length) {
    return insufficientAnswer("模型没有生成通过来源校验的学术判断。系统已保留检索来源，请缩小问题范围后重试。", sources, providerLabel(real.provider, real.model));
  }

  const citedIds = new Set(claims.flatMap((claim) => claim.sourceIds));
  const citedSources = Array.from(citedIds).map((id) => sourceIdMap.get(id)).filter(Boolean) as LibrarySearchSource[];
  const citedPaperCount = new Set(citedSources.map((source) => source.paperId)).size;
  const citedOriginalCount = citedSources.filter((source) => source.isOriginal).length;
  const confidence: LibraryAnswer["confidence"] = citedPaperCount >= 3 && citedOriginalCount >= 3 ? "high" : citedPaperCount >= 2 && (citedOriginalCount >= 1 || originalCount >= 2) ? "medium" : "low";

  return {
    status: "ready",
    provider: providerLabel(real.provider, real.model),
    summary: cleanAiNarrative(real.data.summary, claims[0].judgment, 260),
    answer: cleanAiNarrative(real.data.answer, claims.map((claim) => claim.judgment).join("；"), 1800),
    confidence,
    claims,
    boundaries: normalizeStringList(real.data.boundaries, 3, "正式写作前仍需逐条核对原文页码、研究设计和适用边界。"),
    followUpQuestions: normalizeStringList(real.data.followUpQuestions, 3, "还需要哪些不同方法或不同样本的文献来检验这一判断？"),
    sourceCount: citedSources.length,
    sourcePaperCount: citedPaperCount,
  };
}

export function selectAnswerSources(sources: LibrarySearchSource[], limit = 18) {
  const selected: LibrarySearchSource[] = [];
  const perPaper = new Map<string, number>();
  const sorted = [...sources].sort((left, right) => {
    if (left.isOriginal !== right.isOriginal) return left.isOriginal ? -1 : 1;
    return right.score - left.score;
  });

  for (const source of sorted) {
    const used = perPaper.get(source.paperId) ?? 0;
    if (used >= 2) continue;
    selected.push(source);
    perPaper.set(source.paperId, used + 1);
    if (selected.length >= limit) break;
  }

  if (selected.length < limit) {
    for (const source of sources) {
      if (selected.some((item) => item.id === source.id)) continue;
      selected.push(source);
      if (selected.length >= limit) break;
    }
  }
  return selected;
}

function insufficientAnswer(summary: string, sources: LibrarySearchSource[], provider = "local") : LibraryAnswer {
  return {
    status: "insufficient",
    provider,
    summary,
    answer: summary,
    confidence: "low",
    claims: [],
    boundaries: ["当前材料不足以形成可写入论文的稳定判断。"],
    followUpQuestions: ["把问题缩小到一个主题、理论、方法或结论后，现有文献能否提供直接原文证据？"],
    sourceCount: sources.length,
    sourcePaperCount: new Set(sources.map((source) => source.paperId)).size,
  };
}

function normalizeWritingUse(value?: string) {
  const clean = safeCleanValue(value, "文献综述", 30);
  return ["引言", "文献综述", "理论机制", "方法比较", "结果讨论", "研究空白"].find((item) => clean.includes(item)) || "文献综述";
}

function normalizeStringList(value: unknown, limit: number, fallback: string) {
  const items = Array.isArray(value) ? value.map((item) => cleanAiNarrative(String(item), "", 320)).filter(Boolean) : [];
  return items.length ? items.slice(0, limit) : [fallback];
}

function cleanAiNarrative(value: unknown, fallback: string, maxLength: number) {
  return safeCleanValue(String(value ?? ""), fallback, maxLength)
    .replace(/\bS\d+\s*[（(]\s*([^）)]{2,160})\s*[）)]/g, "$1")
    .replace(/\bS\d+\b/g, "对应来源")
    .replace(/(?<=[\u3400-\u9fff）》”])\s*,\s*(?=[\u3400-\u9fff《“])/g, "，")
    .replace(/(?<=[\u3400-\u9fff）》”])\s*;\s*(?=[\u3400-\u9fff《“])/g, "；")
    .replace(/(?<=[\u3400-\u9fff）》”])\s*:\s*(?=[\u3400-\u9fff《“])/g, "：")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function providerLabel(provider: string, model: string) {
  return model ? `${provider}:${model}` : provider;
}
