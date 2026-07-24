import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const target = Number(process.argv.find((arg) => arg.startsWith("--target="))?.split("=")[1] || 3);
const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.split("=")[1] || 300);

const sourcePriority = [
  "mainFindings",
  "mainArguments",
  "researchGaps",
  "futureDirections",
  "researchHypotheses",
  "theoreticalBases",
  "researchMethods",
  "dataSources",
];

const writingUseByField = {
  mainFindings: "研究结论比较",
  mainArguments: "文献综述",
  researchGaps: "研究空白",
  futureDirections: "未来方向",
  researchHypotheses: "理论机制",
  theoreticalBases: "理论机制",
  researchMethods: "方法说明",
  dataSources: "方法说明",
  extractedText: "文献综述",
};

function clean(value, max = 1000) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function normalize(value) {
  return clean(value)
    .replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "")
    .toLowerCase()
    .slice(0, 180);
}

function splitSentences(text) {
  const normalized = clean(text, 8000)
    .replace(/([。！？；!?;])\s*/g, "$1\n")
    .replace(/([A-Za-z0-9])\.\s+(?=[A-Z\u4e00-\u9fff])/g, "$1.\n");
  return normalized
    .split(/\n+/)
    .map((item) => clean(item, 220))
    .filter(Boolean);
}

function hasCjk(value) {
  return /[\u4e00-\u9fff]/.test(clean(value));
}

function digitRatio(value) {
  const text = clean(value);
  return (text.match(/\d/g) || []).length / Math.max(text.length, 1);
}

function looksLikeTitleHeader(value, paper) {
  const text = normalize(value);
  const title = normalize(paper.title || "");
  if (!title || title.length < 18 || !text) return false;
  return text.includes(title.slice(0, 22)) || title.includes(text.slice(0, Math.min(30, text.length)));
}

function looksLikeMetadataNoise(text) {
  return (
    /^(DOI|CNKI|ISSN|Abstract|Keywords?|References?|Acknowledg(e)?ments?)[:：\s]/i.test(text) ||
    /中国知网|cnki\.net|https?:\/\/|www\.|中图分类号|文献标识码|收稿日期|作者简介|基金项目|责任编辑|参考文献|致谢|通讯作者|项目编号|E-?mail/i.test(text)
  );
}

function looksLikeOcrOrLayoutNoise(text) {
  if (/�|锟|\(cid:\d+\)|[A-Za-z]\s+[A-Za-z]\s+[A-Za-z]\s+[A-Za-z]/.test(text)) return true;
  if (/^[\d\s,.;:%()~\-—]+$/.test(text)) return true;
  if (digitRatio(text) > 0.38) return true;
  if (/[，,、；;]\s*[，,、；;]/.test(text)) return true;
  if (/\.{3,}|……/.test(text)) return true;
  if (/成的服务合作社|聚裕农机|引导社|为农导意见|户提供农业|高位统筹,完|高位统筹，完|职能定$|现代植保服务$|让城乡要素自由流$|以期为实现农业高质量$/.test(text)) return true;
  if (/北京师范大学继续教育|教师培训学院|在一和毛学峰|张\s*\[\d+\]|SPECIAL TOPIC/i.test(text)) return true;
  if (/\d\s+0\s+\d\s+\d|\(\S*2\s*0\s*2\s*\d\s*[;；]?$/.test(text)) return true;
  const openParens = (text.match(/[（(]/g) || []).length;
  const closeParens = (text.match(/[）)]/g) || []).length;
  if (openParens !== closeParens) return true;
  if (/^[,，。；;:：\])）]+/.test(text)) return true;
  return false;
}

function looksLikeCitationOrBibliography(text) {
  return (
    /^[A-Z][A-Za-z-]+(?:\s+et\s+al\.?)?\s*[（(]?\d{4}[）)]?[,，]/.test(text) ||
    /^[（(]?\d{4}[）)]?[,，]/.test(text) ||
    (/(等|et al\.?)\s*[（(]?\d{4}[）)]?/.test(text) && !/本文|本研究|文章|结果|发现|表明/.test(text))
  );
}

function hasEvidenceVerb(text) {
  return /研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|本文认为|本文指出|本文提出|本文发现|本研究发现|说明|表明|显示|证明|揭示|影响|促进|抑制|提高|降低|改善|制约|驱动|导致|有助于|需要|应当|建议/.test(text);
}

function looksBadEvidence(value, paper) {
  const text = clean(value, 500);
  if (text.length < 28 || text.length > 160) return true;
  if (!hasCjk(text)) return true;
  // Policy quotations and broken extraction joins can sound authoritative while
  // providing no paper-specific finding. Keep them out of the evidence queue.
  if (/(?:\u6b63\u5982.{0,24}(?:\u6307\u51fa|\u5f3a\u8c03)|\u603b\u4e66\u8bb0.{0,24}(?:\u6307\u51fa|\u5f3a\u8c03))/.test(text)) return true;
  if (/(?:\u62a5\u544a|\u4e2d\u592e|\u515a\u7684.{0,12}\u5927).{0,24}(?:\u6307\u51fa|\u5f3a\u8c03)/.test(text)) return true;
  if (/\u7814\u7a76\u7ed3\u679c\u663e\u793a[,，].{0,80}\u7684\u5f71\u54cd\u53ca\u5176\u4f5c\u7528\u673a\u5236[,，]/.test(text)) return true;
  if (/\u519c\u6751\u5c45\u6c11\u6751\u793a\u8303\u53bf/.test(text)) return true;
  if (!/[。！？!?]$/.test(text)) return true;
  if (looksLikeTitleHeader(text, paper)) return true;
  if (looksLikeMetadataNoise(text)) return true;
  if (looksLikeOcrOrLayoutNoise(text)) return true;
  if (looksLikeCitationOrBibliography(text)) return true;
  if (/AI\s*摘要草稿|可读线索|结论状态|尚未在摘要|本研究将收集|已有研究成果|为本研究提供|建议先|待补|未识别/.test(text)) return true;
  if (/^(\d+(\.\d+)?\s*|[一二三四五六七八九十]+[、.．]\s*|[（(][一二三四五六七八九十]+[）)]\s*)/.test(text)) return true;
  if (/^(相关研究表明|已有研究表明|已有文献|现有文献|有学者|例如[:：]?|又如[:：]?)/.test(text)) return true;
  if (/大量.+研究表明|一项.+研究发现|一些.+研究表明|[一-龥]{2,8}[（(]\d{4}[）)]研究(发现|表明)|[一-龥]{2,6}等.+研究(发现|表明)|[一-龥]{2,6}的研究表明/.test(text)) return true;
  if (/\[\s*\d+[\d,\-\s]*\]/.test(text)) return true;
  if (/关键词|摘要[:：]|作者|期刊|基金|参考文献|目录|图\d+|表\d+/.test(text) && !hasEvidenceVerb(text)) return true;
  if (text.length > 95 && !hasEvidenceVerb(text)) return true;
  if (text.length > 120 && /[的和与及在为对以将把了]$/.test(text)) return true;
  return false;
}

function evidenceScore(value, field = "") {
  const text = clean(value);
  let score = 0;
  if (/研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|本文发现|本研究发现/.test(text)) score += 6;
  if (/表明|显示|证明|揭示|指出|提出|认为|说明|影响|促进|抑制|提高|降低|改善|制约|驱动|导致|有助于/.test(text)) score += 4;
  if (/机制|路径|理论|方法|数据|样本|模型|变量|空白|不足|局限|未来|建议/.test(text)) score += 2;
  if (/mainFindings|mainArguments|researchGaps|futureDirections/.test(field)) score += 2;
  if (text.length >= 45 && text.length <= 125) score += 2;
  if (digitRatio(text) > 0.25) score -= 2;
  return score;
}

function chooseBestSentence(text, field, paper) {
  return splitSentences(text)
    .filter((sentence) => !looksBadEvidence(sentence, paper))
    .sort((left, right) => evidenceScore(right, field) - evidenceScore(left, field))[0] || "";
}

function candidateFromSource(source, field, paper) {
  if (!source || typeof source !== "object") return null;
  if (source.reviewStatus === "blocked" || source.suggestionType === "no_safe_suggestion" || source.suggestionType === "topic_mismatch_blocked") return null;

  const rawSourceText = clean(source.sourceText || "");
  if (!rawSourceText) return null;
  const sourceText = rawSourceText.length > 180 ? chooseBestSentence(rawSourceText, field, paper) : rawSourceText;
  if (!sourceText || looksBadEvidence(sourceText, paper)) return null;

  const score = evidenceScore(sourceText, field) + Number(source.evidenceConfidence || source.confidence || 0) * 3;
  if (score < 7) return null;

  return {
    content: sourceText,
    field,
    writingUse: writingUseByField[field] || "文献综述",
    sourceSection: clean(source.sourceSection || "AI候选原文证据", 60),
    note: `AI候选证据：用于支撑“${source.label || field}”。下一步：打开原文核对页码、语境和是否真的支撑该判断，确认后再转入证据链。`,
    score,
  };
}

function candidatesFromReadableText(paper) {
  const source = clean(paper.extractedText || paper.pdfText || "", 9000);
  if (!source) return [];
  return splitSentences(source)
    .filter((sentence) => !looksBadEvidence(sentence, paper))
    .filter((sentence) => /研究发现|研究表明|结果表明|结果显示|结论表明|实证结果|回归结果|本文发现|本研究发现|本文认为|本文指出|本文提出/.test(sentence))
    .map((sentence) => ({
      content: sentence,
      field: "extractedText",
      writingUse: /方法|采用|基于|模型|数据|样本/.test(sentence)
        ? "方法说明"
        : /不足|空白|未来|建议|短板|局限/.test(sentence)
          ? "研究空白"
          : "文献综述",
      sourceSection: "可读正文",
      note: "AI候选证据：系统从可读正文中抽取，适合先作为证据链线索。下一步：核对 PDF 页码和上下文，确认后再采用。",
      score: evidenceScore(sentence, "extractedText"),
    }))
    .filter((candidate) => candidate.score >= 12)
    .sort((left, right) => right.score - left.score)
    .slice(0, 5);
}

function uniqueCandidates(candidates, existingKeys) {
  const seen = new Set(existingKeys);
  return candidates
    .sort((left, right) => right.score - left.score)
    .filter((candidate) => {
      const key = normalize(candidate.content);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      excerpts: { select: { content: true }, take: 30 },
      evidences: { select: { originalText: true }, take: 30 },
      evidenceLinks: { select: { originalText: true }, take: 30 },
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });

  const created = [];
  const skipped = [];
  for (const paper of papers) {
    const confirmedEvidenceCount = paper.excerpts.length + paper.evidences.length + paper.evidenceLinks.length;
    const needed = Math.max(0, target - confirmedEvidenceCount);
    if (!needed) continue;

    const existingKeys = [
      ...paper.excerpts.map((item) => item.content),
      ...paper.evidences.map((item) => item.originalText),
      ...paper.evidenceLinks.map((item) => item.originalText),
    ].map(normalize);

    const payload = parseJson(paper.keyInfoExtractions?.[0]?.resultJson);
    const sourceCandidates = sourcePriority
      .map((field) => candidateFromSource(payload?.sources?.[field], field, paper))
      .filter(Boolean);
    const candidates = uniqueCandidates([...sourceCandidates, ...candidatesFromReadableText(paper)], existingKeys).slice(0, needed);

    if (!candidates.length) {
      skipped.push({
        paperId: paper.id,
        title: paper.title,
        reason: "没有找到可直接转为证据候选的完整句，避免把乱码、题录或半截句写入证据链。",
      });
      continue;
    }

    for (const candidate of candidates) {
      const data = {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        content: candidate.content,
        sourceSection: candidate.sourceSection || "AI候选证据",
        comment: candidate.note,
        note: candidate.note,
        tagText: "AI候选证据;待确认",
        tags: "AI候选证据;待确认",
        writingUse: candidate.writingUse,
        isKeySentence: true,
      };
      if (shouldFix) await prisma.excerpt.create({ data });
      created.push({
        paperId: paper.id,
        title: paper.title,
        writingUse: data.writingUse,
        score: Math.round(candidate.score * 10) / 10,
        content: data.content,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        createdCount: created.length,
        affectedPapers: new Set(created.map((item) => item.paperId)).size,
        skippedCount: skipped.length,
        created: created.slice(0, 60),
        skipped: skipped.slice(0, 20),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
