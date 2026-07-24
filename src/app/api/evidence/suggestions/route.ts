import { NextResponse } from "next/server";
import { getCurrentWorkspaceId, getDefaultUserId } from "@/lib/bootstrap";
import { prisma } from "@/lib/prisma";
import { aiService } from "@/lib/ai-service";
import { derivePaperInsights, isReliableInsight, PENDING_REVIEW, UNRELIABLE_FINDING } from "@/lib/paper-insights";
import { isLikelyMojibake, safeCleanValue } from "@/lib/text-quality";
import { classifyEvidenceWritingUse, isGenericEvidenceClaimTitle } from "@/lib/evidence-suggestion-policy.mjs";
import { parseOptionalPaperIds } from "@/lib/paper-selection-request.mjs";
import { assessClaimEvidenceSupport } from "@/lib/claim-evidence-semantics.mjs";

type EvidenceSuggestionPaper = {
  id: string;
  title: string;
  abstract?: string | null;
  keywords?: string | null;
  pdfText?: string | null;
  extractedText?: string | null;
  ocrStatus?: string | null;
  researchTopic?: string | null;
  mainFindings?: string | null;
  quotableStatements?: string | null;
  excerpts?: { content: string; comment?: string | null; tagText?: string | null; pageNumber?: number | null }[];
  keyInfoExtractions?: { resultJson?: string | null; status: string }[];
};

type EvidencePayload = {
  title: string;
  topic: string;
  originalText: string;
  explanationZh: string;
  writingUse: string;
  sourceKind: string;
  credibilityNote?: string;
};

export async function POST(request: Request) {
  const userId = await getDefaultUserId();
  const workspaceId = await getCurrentWorkspaceId();
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid_body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "请求格式无效，请重新选择文献后再试。" }, { status: 400 });
  }
  const selection = parseOptionalPaperIds(body, { maxItems: 500 });
  if (!selection.ok) return NextResponse.json({ error: selection.error }, { status: 400 });
  const paperIds: string[] = selection.paperIds ?? [];
  const requestedLimit = Number(body.limit || 0);
  const batchLimit = paperIds.length ? Math.min(Math.max(paperIds.length, 1), 36) : Math.min(Math.max(requestedLimit || 18, 6), 24);
  const targetCreated = Math.min(Math.max(Number(body.targetCreated || 8), 3), 18);

  const papers = await prisma.paper.findMany({
    where: paperIds.length ? { userId, id: { in: paperIds } } : { userId },
    include: {
      excerpts: { orderBy: { createdAt: "desc" }, take: 4 },
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1, select: { resultJson: true, status: true } },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: batchLimit,
  });

  if (selection.supplied && !papers.length) {
    return NextResponse.json({ error: "没有找到所选文献，请刷新文献库后重新选择。" }, { status: 404 });
  }

  const existing = await prisma.aiSuggestion.findMany({
    where: { userId, type: "evidence_claim", status: "pending" },
    select: { id: true, paperId: true, content: true },
  });

  const existingKeys = new Set<string>();
  const lowQualityIds: string[] = [];
  for (const suggestion of existing) {
    const payload = parsePayload(suggestion.content);
    if (!isDisplayablePayload(payload, suggestion.paperId || undefined)) {
      lowQualityIds.push(suggestion.id);
      continue;
    }
    existingKeys.add(dedupeKey(suggestion.paperId || "", payload.originalText || ""));
  }

  if (lowQualityIds.length) {
    await prisma.aiSuggestion.updateMany({
      where: { id: { in: lowQualityIds }, userId },
      data: { status: "dismissed" },
    });
  }

  const created: Array<{
    id: string;
    paperId: string | null;
    title: string;
    sourceKind: string;
    writingUse: string;
  }> = [];
  let aiEnhancedCount = 0;
  let fallbackCount = 0;
  let createdAiCount = 0;
  let createdFallbackCount = 0;
  let rejectedAiCount = 0;
  const rejectionReasons = new Map<string, number>();
  const rawAiLimit = body.aiLimit === undefined || body.aiLimit === null ? (paperIds.length ? 6 : 2) : Number(body.aiLimit);
  const aiBudget = Math.min(Math.max(Number.isFinite(rawAiLimit) ? rawAiLimit : 0, 0), paperIds.length ? 12 : 4);
  const aiPayloadsByPaper = await buildAiPayloadMap(papers, aiBudget);
  let skipped = 0;
  for (const paper of papers) {
    const rawAiPayloads = aiPayloadsByPaper.get(paper.id) || [];
    const aiPayloads = rawAiPayloads.filter((payload) => {
      const issue = payloadDisplayIssue(payload, paper.id);
      if (issue) rejectionReasons.set(`AI:${issue}`, (rejectionReasons.get(`AI:${issue}`) || 0) + 1);
      return !issue;
    });
    rejectedAiCount += rawAiPayloads.length - aiPayloads.length;
    if (aiPayloads.length) {
      aiEnhancedCount += aiPayloads.length;
    }
    const fallbackPayload = aiPayloads.length ? null : buildSuggestionPayload(paper);
    const payloads = aiPayloads.length ? aiPayloads : fallbackPayload ? [fallbackPayload] : [];
    if (!payloads.length) {
      skipped += 1;
      continue;
    }
    if (!aiPayloads.length) fallbackCount += payloads.length;

    const displayablePayloads = payloads.filter((payload) => {
      const issue = payloadDisplayIssue(payload, paper.id);
      if (issue) rejectionReasons.set(`候选:${issue}`, (rejectionReasons.get(`候选:${issue}`) || 0) + 1);
      return !issue;
    });
    if (!displayablePayloads.length) {
      skipped += 1;
      continue;
    }

    for (const payload of displayablePayloads.slice(0, 3)) {
      const key = dedupeKey(paper.id, payload.originalText);
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }

      const suggestion = await prisma.aiSuggestion.create({
        data: {
          userId,
          workspaceId,
          paperId: paper.id,
          type: "evidence_claim",
          content: JSON.stringify(payload),
          reason:
            payload.sourceKind.startsWith("真实 AI 精读")
              ? "真实 AI 已把原文证据概括为候选学术判断；需人工核对语境和页码后进入正式证据链。"
              : "根据已解析文本、摘要、结论字段或用户摘录生成的证据候选，需人工确认后进入正式证据链。",
          sourceText: payload.originalText,
          status: "pending",
        },
        select: { id: true, paperId: true },
      });
      if (payload.sourceKind.startsWith("真实 AI 精读")) createdAiCount += 1;
      else createdFallbackCount += 1;
      existingKeys.add(key);
      created.push({
        id: suggestion.id,
        paperId: suggestion.paperId,
        title: payload.title,
        sourceKind: payload.sourceKind,
        writingUse: payload.writingUse,
      });
      if (!paperIds.length && created.length >= targetCreated) break;
    }
    if (!paperIds.length && created.length >= targetCreated) break;
  }

  return NextResponse.json({
    createdCount: created.length,
    aiEnhancedCount,
    fallbackCount,
    createdAiCount,
    createdFallbackCount,
    rejectedAiCount,
    rejectionReasons: Object.fromEntries(rejectionReasons),
    hiddenLowQualityCount: lowQualityIds.length,
    skippedCount: skipped,
    processedCount: papers.length,
    message: created.length
      ? `已生成 ${created.length} 条候选证据。本次只处理 ${papers.length} 篇文献以保持页面流畅；需要更多候选时可再次点击生成。`
      : `本次检查了 ${papers.length} 篇文献，没有发现新的稳定候选证据。建议先在阅读页保存更完整的原文句。`,
    suggestions: created,
  });
}

async function buildAiPayloadMap(papers: EvidenceSuggestionPaper[], limit: number) {
  const result = new Map<string, EvidencePayload[]>();
  const selected = papers.slice(0, limit);
  const concurrency = 3;
  for (let index = 0; index < selected.length; index += concurrency) {
    const batch = selected.slice(index, index + concurrency);
    const payloadGroups = await Promise.all(batch.map((paper) => buildAiSuggestionPayloads(paper)));
    batch.forEach((paper, paperIndex) => result.set(paper.id, payloadGroups[paperIndex] || []));
  }
  return result;
}

async function buildAiSuggestionPayloads(paper: EvidenceSuggestionPaper): Promise<EvidencePayload[]> {
  if (paper.ocrStatus === "needs_ocr") return [];
  const analysisText = buildEvidenceAnalysisText(paper);
  if (!analysisText || analysisText.length < 600 || isLikelyMojibake(analysisText)) return [];

  try {
    const result = await aiService.suggestClaims({ text: analysisText.slice(0, 12_000) });
    const claims = Array.isArray(result.claims) ? result.claims : [];
    const payloads = claims
      .map((claim) => normalizeAiClaimPayload(claim, paper))
      .filter((payload): payload is EvidencePayload => Boolean(payload))
      .slice(0, 3);
    if (payloads.length) return payloads;

    const candidate = selectBestEvidenceCandidate(paper);
    if (!candidate) return [];
    const topic = topicFromTitle(paper.title) || chooseTopic(paper);
    const interpreted = await aiService.interpretEvidence({
      originalText: candidate.text,
      paperTitle: paper.title,
      researchTopic: topic,
      writingUse: inferWritingUse(candidate.text),
    });
    if (interpreted.fallback || !interpreted.suggestion) return [];
    const normalized = normalizeAiClaimPayload({
      title: interpreted.suggestion.title,
      topic,
      explanation: interpreted.suggestion.explanationZh,
      originalText: candidate.text,
      writingUse: interpreted.suggestion.writingUse,
      credibilityNote: interpreted.suggestion.credibilityNote,
    }, paper);
    return normalized ? [{ ...normalized, sourceKind: `真实 AI 精读（已定位原文：${candidate.sourceKind}）` }] : [];
  } catch {
    return [];
  }
}

function buildEvidenceAnalysisText(paper: EvidenceSuggestionPaper) {
  const parts = [
    paper.title ? `题名：${paper.title}` : "",
    paper.abstract ? `摘要：${paper.abstract}` : "",
    paper.keywords ? `关键词：${paper.keywords}` : "",
    paper.researchTopic ? `已识别主题：${paper.researchTopic}` : "",
    paper.mainFindings ? `已识别结论：${paper.mainFindings}` : "",
    paper.quotableStatements ? `可引用语句：${paper.quotableStatements}` : "",
    ...(paper.excerpts || []).map((excerpt) => `用户摘录：${excerpt.content}`),
    paper.pdfText || paper.extractedText || "",
  ];
  return parts
    .map((part) => safeCleanValue(part, "", 5000))
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 14_000);
}

function normalizeAiClaimPayload(
  claim: { title?: string; topic?: string; explanation?: string; originalText?: string; writingUse?: string; credibilityNote?: string },
  paper: EvidenceSuggestionPaper,
): EvidencePayload | null {
  const originalText = cleanEvidenceText(claim.originalText);
  if (!isUsableEvidenceText(originalText, paper.title)) return null;
  if (!isGroundedInPaper(originalText, paper)) return null;

  const topic = chooseTopic(paper, claim.topic || undefined);
  const title = cleanAiClaimTitle(claim.title, originalText, topic);
  const explanationZh = cleanAiExplanation(claim.explanation, originalText, topic);
  if (!title || !explanationZh) return null;
  const semanticSupport = assessClaimEvidenceSupport({ claimTitle: title, explanation: explanationZh, originalText, topic });
  if (!semanticSupport.ok) return null;

  return {
    title,
    topic,
    originalText,
    explanationZh,
    writingUse: normalizeWritingUse(claim.writingUse || inferWritingUse(originalText), originalText),
    sourceKind: "真实 AI 精读",
    credibilityNote: normalizeCredibilityNote(claim.credibilityNote),
  };
}

function buildSuggestionPayload(paper: EvidenceSuggestionPaper): EvidencePayload | null {
  if (paper.ocrStatus === "needs_ocr") return null;
  // English papers need a real AI-produced Chinese judgment. Concatenating a truncated English
  // title with a Chinese suffix creates unreadable pseudo-claims and is worse than no candidate.
  if (looksMostlyEnglish(paper.title)) return null;

  const insights = derivePaperInsights({
    title: paper.title,
    abstract: paper.abstract,
    keywords: paper.keywords,
    text: paper.pdfText || paper.extractedText,
  });
  const topic = topicFromTitle(paper.title) || chooseTopic(paper, insights.researchTopic);
  const best = selectBestEvidenceCandidate(paper, insights);
  if (!best) return null;

  const interpretation = buildLocalEvidenceInterpretation(best.text, topic, best.sourceKind);

  return {
    title: interpretation.title,
    topic,
    originalText: best.text,
    explanationZh: interpretation.explanationZh,
    writingUse: inferWritingUse(best.text),
    sourceKind: best.sourceKind,
    credibilityNote: interpretation.credibilityNote,
  };
}

function selectBestEvidenceCandidate(
  paper: EvidenceSuggestionPaper,
  providedInsights?: ReturnType<typeof derivePaperInsights>,
) {
  const insights = providedInsights || derivePaperInsights({
    title: paper.title,
    abstract: paper.abstract,
    keywords: paper.keywords,
    text: paper.pdfText || paper.extractedText,
  });
  const candidates = [
    ...(paper.excerpts || []).map((excerpt) => ({ text: excerpt.content, sourceKind: "用户摘录" })),
    ...extractKeyInfoEvidenceCandidates(paper),
    { text: paper.quotableStatements, sourceKind: "已提取可引用语句" },
    { text: paper.mainFindings, sourceKind: "已提取主要结论" },
    { text: insights.quotableStatements, sourceKind: "自动识别可引用语句" },
    { text: insights.mainFindings, sourceKind: "自动识别主要结论" },
  ];

  return candidates
    .map((candidate) => ({ ...candidate, text: cleanEvidenceText(candidate.text) }))
    .find((candidate) => isUsableEvidenceText(candidate.text, paper.title) && (candidate.sourceKind === "用户摘录" || isGroundedInPaper(candidate.text, paper)));
}

const keyInfoEvidenceFields = [
  ["mainFindings", "主要结论"],
  ["mainArguments", "主要观点"],
  ["academicContribution", "学术创新"],
  ["researchGaps", "研究空白"],
  ["futureDirections", "未来方向"],
  ["limitations", "局限性"],
  ["quotableStatements", "可引用语句"],
] as const;

function extractKeyInfoEvidenceCandidates(paper: EvidenceSuggestionPaper) {
  const latest = paper.keyInfoExtractions?.[0];
  if (!latest?.resultJson) return [];

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(latest.resultJson) as Record<string, unknown>;
  } catch {
    return [];
  }

  const sources = (parsed.sources || {}) as Record<string, Record<string, unknown>>;
  const candidates: Array<{ text?: string | null; sourceKind: string }> = [];
  for (const [field, label] of keyInfoEvidenceFields) {
    const source = sources[field];
    const sourceText = cleanEvidenceText(String(source?.sourceText || ""));
    const confidence = Number(source?.evidenceConfidence ?? source?.confidence ?? 0);
    if (!sourceText || confidence < 0.5) continue;
    if (!isUsableEvidenceText(sourceText, paper.title)) continue;
    const section = safeCleanValue(String(source?.sourceSection || ""), "", 20);
    candidates.push({
      text: sourceText,
      sourceKind: `精读来源句${section ? `（${section}）` : ""}：${label}`,
    });
  }
  return candidates;
}

function isDisplayablePayload(payload: Partial<EvidencePayload>, paperId?: string) {
  return !payloadDisplayIssue(payload, paperId);
}

function payloadDisplayIssue(payload: Partial<EvidencePayload>, paperId?: string) {
  if (!paperId || !payload.originalText) return "缺少文献或原文";
  // The evidence language may differ from the AI's Chinese judgment title. Language compatibility
  // is already checked against the real paper title when the payload is first normalized.
  if (!isUsableEvidenceText(payload.originalText)) return "原文质量未通过";
  if (payload.title && looksLikeBadClaimTitle(payload.title)) return "判断标题空泛或异常";
  if (payload.title && looksLikeSameTitle(payload.title, payload.originalText)) return "判断标题照抄原文";
  if (payload.explanationZh && looksLikeSameTitle(payload.explanationZh, payload.originalText)) return "解释照抄原文";
  if (payload.explanationZh && /系统先把原句概括成一个待确认学术判断：.{90,}原文/.test(payload.explanationZh)) return "解释模板过长";
  if (payload.title && /具有.{8,80}(优势|潜力|特点|特征).{0,40}(促进|推动|提升|提高)/.test(payload.title)) return "判断逻辑空泛";
  if (payload.title && payload.originalText) {
    const semanticSupport = assessClaimEvidenceSupport({
      claimTitle: payload.title,
      explanation: payload.explanationZh,
      originalText: payload.originalText,
      topic: payload.topic,
    });
    if (!semanticSupport.ok) return `观点与原文不匹配：${semanticSupport.reason}`;
  }
  return "";
}

function isGroundedInPaper(value: string, paper: EvidenceSuggestionPaper) {
  const needle = normalizeGroundingText(value);
  if (needle.length < 16) return false;
  const corpus = normalizeGroundingText([
    paper.title,
    paper.abstract,
    paper.pdfText,
    paper.extractedText,
    ...(paper.excerpts || []).map((excerpt) => excerpt.content),
  ].filter(Boolean).join("\n"));
  return corpus.includes(needle);
}

function normalizeGroundingText(value?: string | null) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u00ad/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function chooseTopic(paper: EvidenceSuggestionPaper, derivedTopic?: string | null) {
  if (isReliableInsight(paper.researchTopic, "researchTopic", paper.title)) return safeCleanValue(paper.researchTopic, "待命名主题", 60);
  if (isReliableInsight(derivedTopic, "researchTopic", paper.title)) return safeCleanValue(derivedTopic, "待命名主题", 60);
  const titleTopic = topicFromTitle(paper.title);
  return titleTopic || "待命名主题";
}

function makeClaimTitle(text: string) {
  const cleaned = cleanEvidenceText(text)
    .replace(/[“”"']/g, "")
    .replace(/\[[^\]]+\]/g, "")
    .trim();
  return `候选观点：${cleaned.length > 42 ? `${cleaned.slice(0, 42)}...` : cleaned}`;
}

function buildLocalEvidenceInterpretation(text: string, topic: string, sourceKind: string) {
  const evidence = cleanEvidenceText(text);
  const topicLabel = compactTopicLabel(topic, evidence);
  const judgment = deriveEvidenceJudgment(evidence, topicLabel);
  const sourceLabel = sourceKind === "用户摘录" ? "用户摘录" : sourceKind.includes("精读来源句") ? "精读卡片的原文来源句" : "系统已解析正文";
  return {
    title: judgment.title,
    explanationZh: `原文可支持“${stripTerminalPunctuation(judgment.title)}”这一待确认判断。来源为${sourceLabel}；确认前请回到 PDF 核对页码、语境和作者原意。`,
    credibilityNote: `${judgment.confidenceNote} 建议至少补充页码和一条相邻文献证据，再把它写入综述材料。`,
  };
}

function makeAcademicClaimTitle(text: string, topic: string) {
  const compact = text.replace(/\s+/g, "");
  if (hasMitigationSignal(text)) {
    return `${topic}有助于缓解发展约束`;
  }
  if (hasCostSavingSignal(text)) {
    return `${topic}具有降本增效作用`;
  }
  if (hasConstraintSignal(text)) {
    return `${topic}存在制约因素`;
  }
  if (/促进|提升|提高|推动|赋能|改善|增收|增长|正向|improve|increase|promote|enhance|positive/i.test(text)) {
    return `${topic}具有促进效应`;
  }
  if (/机制|路径|传导|作用|影响|framework|mechanism|pathway|effect|impact/i.test(text)) {
    return `${topic}存在作用机制`;
  }
  if (/方法|模型|数据|样本|回归|DID|PSM|panel|regression|model|data/i.test(text)) {
    return `${topic}可作为方法或数据依据`;
  }
  if (/结论|发现|结果|表明|指出|认为|find|show|suggest|indicate|conclude/i.test(text)) {
    return `${topic}有待确认的研究发现`;
  }
  const fallback = compact.length > 22 ? compact.slice(0, 22) : compact;
  return fallback ? `${topic}：${fallback}` : makeClaimTitle(text);
}

function deriveEvidenceJudgment(text: string, topic: string) {
  const evidence = cleanEvidenceText(text);
  const structured = deriveStructuredJudgment(evidence, topic);
  if (structured) return structured;
  const meaning = distillEvidenceMeaning(evidence, topic);
  return {
    title: makeAcademicClaimTitle(evidence, topic),
    meaning,
    confidenceNote: "系统依据原文句中的关键词生成候选判断，仍需要人工核对。",
  };
}

function deriveStructuredJudgment(text: string, topic: string) {
  const evidence = normalizeEvidenceForJudgment(text);
  const mechanism = evidence.match(
    /(.{2,46}?)(?:显著|明显|有效)?(?:促进|推动|提升|提高|改善|赋能|影响)(?:了)?(.{2,60}?)(?:，|,|。|；|;|$).{0,80}?(?:通过|作用机制(?:主要)?体现为通过)(.{2,80}?)(?:促进|推动|提升|改善|影响)(?:了)?(.{2,60}?)(?:[。；;，,]|$)/,
  );
  if (mechanism) {
    const subject = subjectFromEvidenceOrTopic(mechanism[1], topic, evidence);
    const object = cleanObjectPhrase(mechanism[2]);
    const channel = cleanRelationPhrase(mechanism[3], 34);
    const target = cleanObjectPhrase(mechanism[4]) || object;
    if (subject && (object || target) && channel) {
      const effectTarget = target || object;
      return {
        title: compactClaimTitle(`${subject}通过${channel}促进${effectTarget}`),
        meaning: `${subject}可能并不是直接产生作用，而是通过${channel}等机制促进${effectTarget}。`,
        confidenceNote: "系统识别到“结果/机制/通过”等结构，适合作为机制型候选证据。",
      };
    }
  }

  const promote = evidence.match(
    /(?:研究发现|结果表明|结果显示|结论表明|实证结果表明|本文发现|数据显示)?[，,:：\s]*(.{2,48}?)(?:显著|明显|有效|持续)?(?:促进|推动|提升|提高|改善|增强|赋能)(?:了)?(.{2,72}?)(?:[。；;，,]|$)/,
  );
  if (promote) {
    const subject = subjectFromEvidenceOrTopic(promote[1], topic, evidence);
    const object = cleanObjectPhrase(promote[2]);
    if (subject && object && subject !== object) {
      return {
        title: compactClaimTitle(`${subject}促进${object}`),
        meaning: `${subject}对${object}具有促进或提升作用，这一判断需要回到原文确认变量口径、样本和模型语境。`,
        confidenceNote: "系统识别到“促进/提升/改善”等结果型信号，适合作为结果讨论候选证据。",
      };
    }
  }

  const constraint = evidence.match(/(.{2,48}?)(?:受到|面临|存在|遭遇)?(.{0,18}?)(?:制约|阻碍|限制|不足|瓶颈|困境|挑战|压力)(.{2,72}?)(?:[。；;，,]|$)/);
  if (constraint) {
    const subject = subjectFromEvidenceOrTopic(constraint[1], topic, evidence);
    const blocker = cleanRelationPhrase(`${constraint[2] || ""}${constraint[3] || ""}`, 46);
    if (subject && blocker) {
      return {
        title: compactClaimTitle(`${subject}受到${blocker}制约`),
        meaning: `${subject}的发展或作用发挥仍受到${blocker}等因素制约，可作为问题、局限或政策讨论的候选证据。`,
        confidenceNote: "系统识别到“制约/不足/瓶颈”等问题型信号，适合进入问题或局限性线索。",
      };
    }
  }

  const distribution = evidence.match(/(.{2,60}?)(?:呈现|表现出|形成)(?:“([^”]+)”|([^的。；;，,]{4,40}))(?:的)?(?:分布格局|空间格局|区域格局|特征|态势)/);
  if (distribution) {
    const subject = cleanRelationPhrase(distribution[1]) || topic;
    const pattern = cleanRelationPhrase(distribution[2] || distribution[3], 44);
    if (subject && pattern) {
      return {
        title: compactClaimTitle(`${subject}呈现${pattern}格局`),
        meaning: `${subject}存在较清晰的空间或区域差异，可用于描述研究对象的分布特征，并进一步讨论地区异质性。`,
        confidenceNote: "系统识别到“呈现/格局/区域差异”等描述型信号，适合做背景特征或异质性材料。",
      };
    }
  }

  const gap = evidence.match(/(.{0,50}?)(?:研究不足|研究较少|尚未|缺乏|有待|不足以|仍需|未来需要)(.{2,80}?)(?:[。；;，,]|$)/);
  if (gap) {
    const direction = cleanRelationPhrase(gap[2], 54);
    return {
      title: compactClaimTitle(`${topic}仍有研究空白`),
      meaning: direction ? `现有研究在${direction}方面仍需要补充，可作为后续选题或研究空白线索。` : `现有研究还存在未充分展开的部分，可作为后续选题线索。`,
      confidenceNote: "系统识别到“尚未/缺乏/有待”等空白信号，适合先进入研究空白候选。",
    };
  }

  return null;
}

function compactTopicLabel(topic: string, evidence: string) {
  const cleaned = safeCleanValue(topic, "", 80)
    .replace(/^候选观点[:：]\s*/i, "")
    .replace(/(研究|分析|机制|路径|问题|视角|效应|影响|实证|理论)$/g, "")
    .trim();
  const beforeImpact = cleaned.match(/^(.{2,28}?)(?:对|与|及其|的影响|赋能|驱动)/)?.[1];
  const evidenceSubject = evidence.match(/(?:研究发现|结果表明|结果显示|本文发现)?[，,:：\s]*(.{2,22}?)(?:显著|明显|有效)?(?:促进|推动|提升|提高|改善|赋能|影响)/)?.[1];
  const picked = cleanRelationPhrase(evidenceSubject || beforeImpact || cleaned, 28);
  return picked || "该研究主题";
}

function normalizeEvidenceForJudgment(text: string) {
  return cleanEvidenceText(text)
    .replace(/\[[^\]]+\]/g, "")
    .replace(/（[^）]{0,40}）/g, "")
    .replace(/^(摘要|Abstract|研究表明|结果表明|结果显示|结论表明|本文发现|研究发现)\s*[:：]?\s*/i, "")
    .replace(/\s+/g, "")
    .trim();
}

function cleanRelationPhrase(value?: string | null, max = 36) {
  return safeCleanValue(value, "", max + 20)
    .replace(/^(研究表明|结果表明|结果显示|结论表明|本文发现|研究发现|数据显示|表明|显示|发现)[:：，,\s]*/i, "")
    .replace(/^(在|从|对|以|基于|通过|本文|本研究|文章|作者)/, "")
    .replace(/具有.{0,80}(优势|特点|特征|潜力|作用)/g, "")
    .replace(/在.{0,60}(方面|过程|背景下)/g, "")
    .replace(/对(?=促进|推动|提升|提高|改善|增强|赋能)/g, "")
    .replace(/起到.{0,12}(关键|重要)?作用/g, "")
    .replace(/(的提升|的发展|的建设|水平|程度|效应|影响|作用)$/g, "")
    .replace(/[“”"']/g, "")
    .replace(/[。；;，,：:]+$/g, "")
    .trim()
    .slice(0, max);
}

function cleanObjectPhrase(value?: string | null, max = 34) {
  const cleaned = cleanRelationPhrase(value, max + 12)
    .replace(/发展转型升级和高质量发展/g, "现代化转型升级")
    .replace(/高质量发展起到关键/g, "高质量发展")
    .replace(/等方面/g, "")
    .replace(/这一判断.*/, "")
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function subjectFromEvidenceOrTopic(raw: string | undefined, topic: string, context = "") {
  const source = safeCleanValue(raw, "", 120);
  const earlySubject = source.match(/^(.{2,18}?)(?:具有|是|作为|通过|可以|能够|可|在)/)?.[1];
  const cleaned = cleanRelationPhrase(earlySubject || source, 30);
  if ((cleaned === "经济" || cleaned === "数字") && /数字经济/.test(context)) return "数字经济";
  if ((cleaned === "乡村" || cleaned === "数字") && /数字乡村/.test(context)) return "数字乡村";
  if (cleaned === "农业" && /智慧农业/.test(context)) return "智慧农业";
  if (!cleaned || cleaned.length < 2) return topic;
  if (cleaned.length > 22) return topic;
  if (/优势|潜力|特点|特征|方面|过程|背景|关键|作用/.test(cleaned)) return topic;
  return cleaned;
}

function compactClaimTitle(value: string) {
  const cleaned = safeCleanValue(value, "待确认学术判断", 88)
    .replace(/(.{2,24})\1+/g, "$1")
    .replace(/[。；;，,：:]+$/g, "")
    .trim();
  return cleaned.length > 64 ? `${cleaned.slice(0, 62)}...` : cleaned;
}

function stripTerminalPunctuation(value: string) {
  return safeCleanValue(value, "", 280).replace(/[。；;，,]+$/g, "");
}

function distillEvidenceMeaning(text: string, topic: string) {
  const clauses = text
    .replace(/\[[^\]]+\]/g, "")
    .replace(/（[^）]{0,30}）/g, "")
    .split(/[。；;.!?？]/)
    .map((part) => safeCleanValue(part, "", 120))
    .filter(Boolean);
  const selected =
    clauses.find((part) => /制约|阻碍|不足|促进|提升|提高|推动|赋能|机制|路径|影响|表明|发现|结果|improve|increase|reduce|effect|impact|find|show/i.test(part)) ||
    clauses[0] ||
    text;
  const readable = selected
    .replace(/^研究表明[:：]?\s*/i, "")
    .replace(/^结果表明[:：]?\s*/i, "")
    .replace(/^本文发现[:：]?\s*/i, "")
    .replace(/^the results show that\s*/i, "")
    .trim();
  if (hasMitigationSignal(readable)) {
    return `原文表明，“${topic}”可能通过缓解约束、解决瓶颈或改善资源配置来发挥作用`;
  }
  if (hasConstraintSignal(readable)) {
    const constraint = extractConstraintClause(readable);
    return `“${topic}”仍受到${constraint.length > 80 ? `${constraint.slice(0, 80)}...` : constraint}等因素制约`;
  }
  if (hasCostSavingSignal(readable)) return `原文表明，“${topic}”可能通过提高效率、降低成本、减少损耗等方式产生积极作用`;
  if (/促进|提升|提高|推动|赋能|improve|increase|promote|enhance/i.test(readable)) return `原文表明，“${topic}”可能表现为${readable.length > 80 ? `${readable.slice(0, 80)}...` : readable}`;
  if (/机制|路径|传导|framework|mechanism|pathway/i.test(readable)) return `“${topic}”可以从${readable.length > 80 ? `${readable.slice(0, 80)}...` : readable}这一机制线索展开`;
  if (/方法|模型|数据|样本|DID|PSM|regression|model|data/i.test(readable)) return `“${topic}”可借助${readable.length > 80 ? `${readable.slice(0, 80)}...` : readable}进行方法或数据说明`;
  return `原文提供了关于“${topic}”的论证线索：${readable.length > 90 ? `${readable.slice(0, 90)}...` : readable}`;
}

function hasConstraintSignal(text: string) {
  return /制约|阻碍|不足|短板|困难|瓶颈|风险|困境|挑战|压力|不稳固|减弱|抑制|不利影响|负向影响|削弱|高企|难以|仍需|仍然|依然|hard realities|constraint|barrier|risk|reduce|decrease/i.test(text);
}

function hasMitigationSignal(text: string) {
  return /有助于.{0,24}(缓解|解决|克服|突破|减少|降低|改善)|缓解.{0,24}(制约|约束|问题|压力|困境|矛盾)|解决.{0,24}(问题|约束|制约|困境|瓶颈)|克服.{0,24}(困难|制约|障碍)|突破.{0,24}(瓶颈|制约|约束)|降低.{0,12}(风险|障碍|门槛|不确定性)/.test(text);
}

function hasCostSavingSignal(text: string) {
  return /降低.{0,8}(成本|费用|投入|损耗|浪费)|节约.{0,8}(成本|费用|投入)|降本|减轻.{0,8}负担|提高.{0,8}(效率|效益|生产率)/.test(text);
}

function extractConstraintClause(text: string) {
  const afterContrast = text.split(/但|但是|然而|不过|仍然|依然|仍/i).map((part) => safeCleanValue(part, "", 120)).filter(Boolean).pop();
  const candidate = afterContrast || text;
  return candidate
    .replace(/^面临/, "")
    .replace(/^存在/, "")
    .replace(/^受到/, "")
    .replace(/[。；;]+$/, "")
    .trim();
}

function cleanAiClaimTitle(value: string | undefined, originalText: string, topic: string) {
  const title = safeCleanValue(value, "", 120)
    .replace(/^候选观点[:：]\s*/i, "")
    .replace(/^待确认观点[:：]\s*/i, "")
    .replace(/采用畜禽粪便(?=$|[，。；：])/g, "施用畜禽粪便")
    .trim();
  const unsupportedNovelty = /填补.{0,24}空白|首次(?:发现|提出|证实|揭示)/.test(title) && !/填补.{0,24}空白|首次(?:发现|提出|证实|揭示)|fill(?:s|ed|ing)?.{0,24}gap|first (?:study|evidence|demonstrat|reveal|propos)/i.test(originalText);
  if (title && !unsupportedNovelty && !looksLikeSameTitle(title, originalText) && !looksLikeBadClaimTitle(title)) return title;
  const action = hasMitigationSignal(originalText)
    ? "的约束缓解机制"
    : hasCostSavingSignal(originalText)
    ? "的降本增效作用"
    : /促进|提升|提高|驱动|推动|improve|increase|promote/i.test(originalText)
    ? "的促进作用"
    : /抑制|阻碍|制约|不利影响|负向影响|削弱|risk|reduce|decrease/i.test(originalText)
      ? "的制约机制"
      : /研究(?:较少|鲜有|缺乏|缺少)|(?:较少|鲜有|缺乏|缺少)研究|few studies|little is known|remain(?:s)? unclear/i.test(originalText)
        ? "的研究证据仍不足"
      : /机制|路径|mechanism|pathway/i.test(originalText)
        ? "的作用机制"
        : "";
  return action ? `${safeCleanValue(topic, "该主题", 40)}${action}` : "";
}

function cleanAiExplanation(value: string | undefined, originalText: string, topic: string) {
  const explanation = safeCleanValue(value, "", 260);
  if (explanation && !/这是一条候选证据|请核对原文|系统推荐/.test(explanation) && !looksLikeSameTitle(explanation, originalText)) {
    return explanation;
  }
  if (/研究表明|结果表明|研究发现|显示|指出|认为|shows?|suggests?|finds?|indicates?/i.test(originalText)) {
    return `AI 将这句原文概括为“${topic}”相关的候选学术判断；它可以支撑作者的发现或解释，但正式写作前仍需核对页码、样本和上下文。`;
  }
  return `AI 判断这句原文与“${topic}”有关，适合先保存为候选证据；请确认它具体支撑研究问题、理论机制、方法说明还是结果讨论。`;
}

function looksLikeBadClaimTitle(value: string) {
  return (
    isGenericEvidenceClaimTitle(value) ||
    /[A-Za-z][A-Za-z\s'-]{12,}(?:存在作用机制|具有促进效应|存在制约因素|有待确认的研究发现|可作为方法或数据依据)$/.test(value) ||
    /感谢|致谢|基金|作者简介|通讯作者|参考文献|DOI|页码|关键词|摘要|Abstract|Keywords/i.test(value) ||
    /^(经济|发展|研究|结果|数据)(促进|推动|提升|提高|改善|影响)/.test(value) ||
    value.length < 4 ||
    value.length > 90
  );
}

function normalizeWritingUse(value: string, originalText = "") {
  return classifyEvidenceWritingUse(safeCleanValue(value, "", 40), originalText);
}

function normalizeCredibilityNote(value?: string) {
  const cleaned = safeCleanValue(value, "AI 已给出候选判断，仍需核对原文页码和上下文。", 180)
    .replace(/无(?:需|须|必要)核对页码/g, "仍需核对页码")
    .replace(/不(?:用|需要)核对页码/g, "仍需核对页码")
    .replace(/无需人工核对/g, "仍需人工核对");
  if (/仍需|需要|核对|页码|上下文|语境/.test(cleaned)) return cleaned;
  return `${cleaned}；正式写作前仍需核对原文页码和上下文。`;
}

function inferWritingUse(text: string) {
  return classifyEvidenceWritingUse("", text);
}

function cleanEvidenceText(value?: string | number | null) {
  return safeCleanValue(value, "", 320)
    .replace(/^摘\s*要\s*[:：]\s*/i, "")
    .replace(/^Abstract\s*[:：]\s*/i, "")
    .replace(/^待确认观点[:：]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isUsableEvidenceText(value?: string | null, paperTitle?: string | null) {
  const text = cleanEvidenceText(value);
  if (!text || text === PENDING_REVIEW || text.startsWith(UNRELIABLE_FINDING) || /^未可靠识别[:：]/.test(text)) return false;
  if (text.length < 18 || text.length > 280) return false;
  if (/(?:\.\.\.|…)/.test(text)) return false;
  if (isLikelyMojibake(text) || looksLikeEncodedMojibake(text) || looksLikeEncodedMojibake(paperTitle) || tooNumeric(text)) return false;
  if (!looksCompleteEvidenceSentence(text)) return false;
  if (looksLikeLiteratureReviewCitation(text)) return false;
  if (looksLikeColumnMergeResidue(text)) return false;
  if (looksLikeSplicedEvidence(text)) return false;
  if (/[,，;；:]$/.test(text)) return false;
  if (/候选观点[:：]|系统从可读原文|这是一条候选证据|请核对原文/.test(text)) return false;
  if (/结论状态|尚未稳定定位|待复核|待确认|未定位|无建议|暂无可靠|没有生成|没有找到足够稳定/.test(text)) return false;
  if (/^和政策含义如下|^中国社会科学院|^中国现代农业经|^提出更高要求|通过对短视频创/.test(text)) return false;
  if (looksLikeSameTitle(text, paperTitle)) return false;
  if (looksLikeChinese(paperTitle) && looksMostlyEnglish(text)) return false;
  if (/get-rid-of|reply of|Study\s*&\s*Exploration|Ｓｔｕｄｙ|E-GOVERNMENT|北京工商大学|作者简介|基金项目|DOI|参考文献|journal homepage/i.test(text)) {
    return false;
  }
  if (/copyright|all rights reserved|creative commons|bona fide use|版权声明|保留所有权利|许可协议/i.test(text)) return false;
  if (/^党的.*报告指出|要致富，?先修路|^近年来[，,]|^随着|^在.*背景下|^本文以.*为例/i.test(text)) return false;
  if (/^10\.\d{4,9}\//i.test(text)) return false;
  return /研究|表明|发现|结果|影响|促进|提高|降低|机制|路径|问题|发展|农民|农业|乡村|数字|find|show|suggest|effect|impact|increase|decrease|promote|improve/i.test(text);
}

function looksCompleteEvidenceSentence(text: string) {
  const cleaned = text.trim();
  if (cleaned.length > 80 && /[的和与及在为对将把有]$/.test(cleaned)) return false;
  if (/[。！？!?]$/.test(cleaned)) return true;
  if (looksMostlyEnglish(cleaned) && /[.!?]$/.test(cleaned)) return true;
  if (/[0-9][.．]$/.test(cleaned)) return false;
  if (/[，,、；;：:]$/.test(cleaned)) return false;
  return cleaned.length >= 70 && /(表明|显示|发现|指出|认为|说明|促进|抑制|提高|降低|改善|制约|影响|suggest|show|find|indicate|improve|reduce)/i.test(cleaned);
}

function looksLikeLiteratureReviewCitation(text: string) {
  const citationCount =
    text.match(/(?:[一-龥]{2,6}(?:和[一-龥]{2,6})?等?|[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?)\s*[（(]\s*(?:19|20)\d{2}\s*[）)]/g)?.length ?? 0;
  if (citationCount >= 2) return true;
  if (citationCount >= 1 && !/(本文|本研究|实证|回归|样本|结果表明|结果显示|研究发现[:,，]?首先|we find|our results|this paper)/i.test(text)) return true;
  if (/^(针对|关于).{2,50}的研究发现/.test(text)) return true;
  if (/^(已有研究|相关研究|有学者|不少学者|文献认为|文献指出|国内外研究)/.test(text)) return true;
  return false;
}

function looksLikeColumnMergeResidue(text: string) {
  return /就业机惠金融|增会[,，]?突破|岗收|职能定$|普用数字设备|现代植保服务$|为农导意见|农技推”比例|农业大的闭环|各领与|合力训|技术人员的 下乡|具体施可以|消费扩容而言/.test(text);
}

function looksLikeSplicedEvidence(text: string) {
  const compact = text.replace(/\s+/g, "");
  if (/革虽然|推”比例|农业大的闭环|部成为|各领与|就业机惠金融|增会突破|岗收|普用数字设备/.test(compact)) return true;
  if (/研究表明.{0,80}(针对复合型人才|高校增设|基金项目|作者简介)/.test(text)) return true;
  if (/虽然.{0,20}虽然/.test(text)) return true;
  if (/(19|20)\d{2}.{0,30}(广服务|无法达到).{0,80}(比例由|提高到)/.test(text)) return true;
  const findingMarkers = (text.match(/研究表明|结果表明|研究发现|结论|首先|其次|另一方面|此外/g) || []).length;
  return findingMarkers >= 3 && text.length > 120;
}

function looksLikeEncodedMojibake(value?: string | null) {
  const compact = String(value || "").replace(/\s+/g, "");
  if (!compact) return false;
  const mojibakeHits =
    compact.match(/(?:锟|閿|鑴|闁|閻|缂|鐎|闂|濞|濡|脙|脗|芒鈧|氓聠|莽職|忙聵|猫碌|茅芦|盲赂|Ã|Â|â|ï¼|ã|å|æ|ç|è|é|ð|þ)/g)?.length ?? 0;
  const cjk = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const latin = compact.match(/[A-Za-z]/g)?.length ?? 0;
  return mojibakeHits >= 3 && (cjk < mojibakeHits * 2 || mojibakeHits / Math.max(compact.length, 1) > 0.04) && latin < compact.length * 0.7;
}

function topicFromTitle(title?: string | null) {
  const cleaned = safeCleanValue(title, "", 120)
    .replace(/[_＿].*$/, "")
    .replace(/[：:——-].*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /get-rid-of|reply of|Study\s*&\s*Exploration|大学|学院|电子政务|E-GOVERNMENT/i.test(cleaned)) return "";
  return cleaned.slice(0, 60);
}

function parsePayload(content: string): Partial<EvidencePayload> {
  try {
    return JSON.parse(content) as Partial<EvidencePayload>;
  } catch {
    return {};
  }
}

function dedupeKey(paperId: string, text: string) {
  return `${paperId}:${cleanEvidenceText(text).slice(0, 80)}`;
}

function tooNumeric(text: string) {
  const compact = text.replace(/\s/g, "");
  const digits = compact.match(/\p{N}/gu)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return compact.length > 24 && digits / Math.max(compact.length, 1) > 0.34 && letters < digits;
}

function looksLikeChinese(value?: string | null) {
  return /[\u4e00-\u9fff]/.test(String(value || ""));
}

function looksMostlyEnglish(value?: string | null) {
  const text = String(value || "");
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  return letters >= 24 && chinese < 4;
}

function looksLikeSameTitle(value?: string | null, title?: string | null) {
  const text = normalizeForCompare(value);
  const target = normalizeForCompare(title);
  return Boolean(text && target && target.length >= 10 && (text === target || text.includes(target) || target.includes(text)));
}

function normalizeForCompare(value?: string | null) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}
