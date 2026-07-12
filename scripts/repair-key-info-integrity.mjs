import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const examples = Number(process.argv.find((arg) => arg.startsWith("--examples="))?.split("=")[1] || 30);

const fieldSpecs = [
  ["researchTopic", "researchTopic"],
  ["researchObject", "researchObject"],
  ["dataSources", "dataSources"],
  ["researchMethod", "researchMethods"],
  ["researchRegion", "researchRegion"],
  ["theoreticalBases", "theoreticalBases"],
  ["coreVariables", "coreVariables"],
  ["researchHypotheses", "researchHypotheses"],
  ["mainArguments", "mainArguments"],
  ["secondaryArguments", "secondaryArguments"],
  ["mainFindings", "mainFindings"],
  ["academicContribution", "academicContribution"],
  ["researchGaps", "researchGaps"],
  ["futureDirections", "futureDirections"],
  ["innovations", "innovations"],
  ["limitations", "limitations"],
  ["quotableStatements", "quotableStatements"],
  ["relevanceToUser", "relevanceToUser"],
];

const interpretivePaperFields = new Set([
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "relevanceToUser",
]);

const domainRules = [
  {
    name: "digitalTemplate",
    value: /\u6570\u5b57\u6280\u672f|\u6570\u5b57\u519c\u4e1a|\u667a\u6167\u519c\u4e1a|\u4eba\u5de5\u667a\u80fd|AI\s*\u6280\u672f|\u6570\u636e\u91c7\u96c6|\u667a\u80fd\u51b3\u7b56|\u4ea7\u4e1a\u94fe\u534f\u540c|\u6280\u672f\u9002\u914d|\u6570\u5b57\u7d20\u517b|\u6570\u5b57\u4e61\u6751|\u6570\u5b57\u7ecf\u6d4e/i,
    source: /\u6570\u5b57\u65f6\u4ee3|\u6570\u5b57\u5316|\u6570\u5b57\u6280\u672f|\u6570\u5b57\u519c\u4e1a|\u667a\u6167\u519c\u4e1a|\u4eba\u5de5\u667a\u80fd|AI|\u6570\u636e\u91c7\u96c6|\u667a\u80fd\u51b3\u7b56|\u4ea7\u4e1a\u94fe\u534f\u540c|\u6280\u672f\u9002\u914d|\u6570\u5b57\u7d20\u517b|\u6570\u5b57\u4e61\u6751|\u6570\u5b57\u7ecf\u6d4e|digital|artificial intelligence/i,
  },
  {
    name: "farmerRisk",
    value: /\u98ce\u9669\u504f\u597d|\u5171\u62c5\u98ce\u9669|\u98ce\u9669\u5171\u62c5|risk preference|risk sharing/i,
    source: /\u98ce\u9669\u504f\u597d|\u5171\u62c5\u98ce\u9669|\u98ce\u9669\u5171\u62c5|risk preference|risk sharing/i,
  },
  {
    name: "climate",
    value: /\u6c14\u5019\u53d8\u5316|\u7eff\u8272\u5168\u8981\u7d20\u751f\u4ea7\u7387|\u519c\u4e1a\u7eff\u8272\u751f\u4ea7\u7387|climate change|AGTFP|green total factor/i,
    source: /\u6c14\u5019\u53d8\u5316|\u7eff\u8272\u5168\u8981\u7d20\u751f\u4ea7\u7387|\u519c\u4e1a\u7eff\u8272\u751f\u4ea7\u7387|climate change|AGTFP|green total factor/i,
  },
  {
    name: "socializedService",
    value: /\u519c\u4e1a\u793e\u4f1a\u5316\u670d\u52a1|\u751f\u4ea7\u6258\u7ba1|\u6258\u7ba1\u670d\u52a1|socialized service/i,
    source: /\u519c\u4e1a\u793e\u4f1a\u5316\u670d\u52a1|\u751f\u4ea7\u6258\u7ba1|\u6258\u7ba1\u670d\u52a1|socialized service/i,
  },
];

function clean(value, max = 100000) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function paperSource(paper) {
  return clean(
    [
      paper.title,
      paper.abstract,
      paper.keywords,
      paper.researchTopic,
      paper.researchObject,
      paper.researchMethod,
      paper.researchRegion,
      paper.theoreticalBases,
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

function compactCompare(value) {
  return clean(value)
    .replace(/[，。；：、“”‘’"'()\[\]\s]/g, "")
    .slice(0, 120);
}

function copiedAsJudgment(value, sourceText) {
  const a = compactCompare(value);
  const b = compactCompare(sourceText);
  if (a.length < 42 || b.length < 42) return false;
  return b.includes(a.slice(0, 42)) || a.includes(b.slice(0, Math.min(56, b.length)));
}

function awkward(value) {
  const text = clean(value, 500);
  if (!text) return false;
  if (/[\ufffd]{2,}|\?\?\?/.test(text)) return true;
  if (/^\d{3,}|^[,.;:，。；：)\]）]+/.test(text)) return true;
  if (text.length > 80 && /[\u7684\u548c\u4e0e\u53ca\u5728\u4e3a\u5bf9\u4ee5\u5c06\u628a]$/.test(text)) return true;
  if (/\u611f\u8c22.{0,80}(\u652f\u6301|\u5e2e\u52a9|\u8d21\u732e)|\u81f4\u8c22|Acknowledg(e)?ments?/i.test(text)) return true;
  if (/Section\s+["']?\s*Literature review|concludes the paper|outlines potential directions/i.test(text)) return true;
  if (/\u4f5c\u8005\u9884\u671f[\u7d2f,，]|\u9884\u671f\u7d2f[,\uff0c]/.test(text)) return true;
  return false;
}

function badSourceText(value) {
  const text = clean(value, 1200);
  if (!text) return false;
  if (/^\*?\s*本文系.{0,120}(基金|项目|课题|阶段性成果)/.test(text)) return true;
  if (/(国家自然科学基金|社科基金|项目号|编号[:：]?\s*[A-Z]?\d{2,}|阶段性成果|作者简介|通讯作者|收稿日期|修回日期|中图分类号|文献标识码)/i.test(text)) return true;
  if (/^(参考文献|References|Bibliography|致谢|感谢|Acknowledg(e)?ments?)/i.test(text)) return true;
  if (/^《[^》]{4,80}》[,，]《[^》]{2,40}》\d{4}年第\d+期/.test(text)) return true;
  if (/《[^》]{4,80}》.{0,30}(19|20)\d{2}年第\d+期/.test(text) && !/(本文|本研究|作者|结果|发现|表明|认为|提出|采用|基于)/.test(text)) return true;
  if (/^\[\d+\]|^\(\d+\)|^[A-Z][A-Za-z-]+,\s*[A-Z]/.test(text) && /\b(19|20)\d{2}\b/.test(text)) return true;
  return false;
}

function topicMismatch(paperField, value, source) {
  if (!interpretivePaperFields.has(paperField) && !["coreVariables", "theoreticalBases"].includes(paperField)) return "";
  for (const rule of domainRules) {
    if (rule.value.test(value) && !rule.source.test(source)) return rule.name;
  }
  return "";
}

function sourceFor(payload, sourceKey) {
  return payload?.sources?.[sourceKey] || payload?.sourceMap?.[sourceKey] || {};
}

function markSourceNeedsEvidence(payload, sourceKey, reason) {
  payload.sources ||= {};
  const previous = payload.sources[sourceKey] || {};
  payload.sources[sourceKey] = {
    ...previous,
    diagnostic: reason,
    sourceSection: "\u5f85\u8865\u8bc1\u636e",
    sourceText: "",
    confidence: Math.min(Number(previous.confidence ?? 0.32), 0.32),
    evidenceConfidence: Math.min(Number(previous.evidenceConfidence ?? previous.confidence ?? 0.32), 0.32),
    quality: "\u9700\u8865\u8bc1\u636e",
    evidenceQuality: "\u539f\u6765\u7684\u6765\u6e90\u4e0d\u53ef\u7528",
    reason,
    plainExplanation: previous.suggestion
      ? "\u5224\u65ad\u53ef\u4ee5\u4f5c\u4e3a\u5019\u9009\uff0c\u4f46\u539f\u6765\u7684\u6765\u6e90\u50cf\u57fa\u91d1\u3001\u53c2\u8003\u6587\u732e\u6216\u5143\u6570\u636e\uff0c\u9700\u56de\u5230\u9605\u8bfb\u9875\u91cd\u65b0\u4fdd\u5b58\u539f\u6587\u8bc1\u636e\u3002"
      : "",
    provisionalReason: reason,
    provisionalAction: "\u5230\u9605\u8bfb\u9875\u6838\u5bf9\u6458\u8981\u3001\u65b9\u6cd5\u3001\u7ed3\u679c\u6216\u7ed3\u8bba\u6bb5\uff0c\u9009\u4e2d\u80fd\u652f\u6491\u8be5\u5b57\u6bb5\u7684\u539f\u6587\u53e5\u5e76\u4fdd\u5b58\u4e3a\u8bc1\u636e\u3002",
    reviewStatus: previous.reviewStatus === "adopted" ? "adopted_needs_evidence" : "needs_evidence",
    nextAction: "\u4e0b\u4e00\u6b65\uff1a\u53bb\u9605\u8bfb\u9875\u8865\u5145\u53ef\u76f4\u63a5\u5b9a\u4f4d\u7684\u539f\u6587\u8bc1\u636e\u3002",
  };
}

function candidateFromPayload(payload, paperField, sourceKey, source) {
  const src = sourceFor(payload, sourceKey);
  const suggestion = clean(src?.suggestion || payload?.[sourceKey] || payload?.[paperField] || "", 900);
  const sourceText = clean(src?.sourceText || "");
  const evidenceConfidence = Number(src?.evidenceConfidence ?? src?.confidence ?? 0);
  const suggestionConfidence = Number(src?.suggestionConfidence ?? 0);
  if (!suggestion) return "";
  if (src?.reviewStatus === "blocked" || src?.suggestionType === "no_safe_suggestion") return "";
  if (topicMismatch(paperField, suggestion, source)) return "";
  if (awkward(suggestion)) return "";
  if (interpretivePaperFields.has(paperField)) {
    if (sourceText.length < 16) return "";
    if (copiedAsJudgment(suggestion, sourceText)) return "";
    if (evidenceConfidence < 0.56 && suggestionConfidence < 0.68) return "";
  }
  return suggestion;
}

function markBlocked(payload, sourceKey, reason, value) {
  const previousValue = clean(value, 220);
  payload.sources ||= {};
  payload.sources[sourceKey] = {
    ...(payload.sources[sourceKey] || {}),
    suggestion: "",
    suggestionConfidence: 0,
    diagnostic: reason,
    sourceSection: "\u5f85\u8865\u8bc1\u636e",
    sourceText: "",
    confidence: 0.28,
    evidenceConfidence: 0.28,
    quality: "\u65e0\u7a33\u5b9a\u5efa\u8bae",
    evidenceQuality: "\u9700\u91cd\u65b0\u5b9a\u4f4d\u539f\u6587\u8bc1\u636e",
    plainExplanation: "",
    provisionalSuggestion: "",
    provisionalReason: reason,
    previousValue,
    provisionalAction: "\u8bf7\u70b9\u201c\u91cd\u65b0\u751f\u6210\u201d\u6216\u5230\u9605\u8bfb\u9875\u9009\u4e2d\u80fd\u652f\u6491\u8be5\u5b57\u6bb5\u7684\u539f\u6587\u53e5\u5e76\u4fdd\u5b58\u4e3a\u8bc1\u636e\u3002",
    suggestionType: "topic_mismatch_blocked",
    reviewStatus: "blocked",
    nextAction: "\u4e0b\u4e00\u6b65\uff1a\u91cd\u65b0\u751f\u6210 AI \u7cbe\u8bfb\uff0c\u6216\u5728\u9605\u8bfb\u9875\u4fdd\u5b58\u539f\u6587\u8bc1\u636e\u540e\u518d\u91c7\u7528\u3002",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      abstract: true,
      keywords: true,
      researchTopic: true,
      researchObject: true,
      dataSources: true,
      researchMethod: true,
      researchRegion: true,
      theoreticalBases: true,
      coreVariables: true,
      researchHypotheses: true,
      mainArguments: true,
      secondaryArguments: true,
      mainFindings: true,
      academicContribution: true,
      researchGaps: true,
      futureDirections: true,
      innovations: true,
      limitations: true,
      quotableStatements: true,
      relevanceToUser: true,
      keyInfoExtractions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, resultJson: true },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const changes = [];
  const sourceChanges = [];
  for (const paper of papers) {
    const latest = paper.keyInfoExtractions?.[0];
    const payload = parseJson(latest?.resultJson);
    const source = paperSource(paper);
    const data = {};
    let payloadChanged = false;

    for (const [paperField, sourceKey] of fieldSpecs) {
      const src = sourceFor(payload, sourceKey);
      if (badSourceText(src?.sourceText)) {
        markSourceNeedsEvidence(payload, sourceKey, "\u6765\u6e90\u53e5\u50cf\u57fa\u91d1\u3001\u53c2\u8003\u6587\u732e\u3001\u4f5c\u8005\u4fe1\u606f\u6216\u5143\u6570\u636e\uff0c\u4e0d\u80fd\u4f5c\u4e3a\u8be5\u7cbe\u8bfb\u5b57\u6bb5\u7684\u539f\u6587\u8bc1\u636e\u3002");
        payloadChanged = true;
        sourceChanges.push({
          paperId: paper.id,
          title: paper.title,
          field: paperField,
          action: "downgrade_bad_source",
          reason: "\u6765\u6e90\u50cf\u57fa\u91d1\u3001\u53c2\u8003\u6587\u732e\u3001\u4f5c\u8005\u4fe1\u606f\u6216\u5143\u6570\u636e",
          sourceText: clean(src?.sourceText, 180),
        });
      }
      const blockedHasText =
        (src?.reviewStatus === "blocked" || src?.suggestionType === "no_safe_suggestion" || src?.suggestionType === "topic_mismatch_blocked") &&
        Boolean(clean(src?.suggestion || src?.provisionalSuggestion || ""));
      if (blockedHasText) {
        markBlocked(payload, sourceKey, "\u5df2\u6e05\u7406\u88ab\u62e6\u622a\u7684\u65e7\u5019\u9009\u6587\u672c\uff0c\u907f\u514d\u8bef\u5bfc\u7528\u6237\u91c7\u7528\u9519\u9886\u57df\u6216\u4f4e\u8bc1\u636e\u5185\u5bb9\u3002", "");
        payload[sourceKey] = "";
        payloadChanged = true;
      }
      const value = clean(paper[paperField]);
      if (!value) continue;
      const updatedSrc = sourceFor(payload, sourceKey);
      const sourceText = clean(updatedSrc?.sourceText || "");
      const mismatch = topicMismatch(paperField, value, source);
      const reasons = [];
      if (mismatch) reasons.push(`\u4e3b\u9898\u9519\u914d\uff1a${mismatch}`);
      if (interpretivePaperFields.has(paperField) && sourceText && copiedAsJudgment(value, sourceText)) reasons.push("\u50cf\u662f\u76f4\u63a5\u590d\u5236\u539f\u6587\uff0c\u6ca1\u6709\u5f62\u6210\u6982\u62ec");
      if (interpretivePaperFields.has(paperField) && awkward(value)) reasons.push("\u8868\u8fbe\u4e0d\u901a\u987a\u6216\u5c5e\u4e8e\u975e\u7814\u7a76\u5185\u5bb9");
      if (updatedSrc?.reviewStatus === "adopted" && Number(updatedSrc?.confidence || 0) < 0.45) reasons.push("\u4f4e\u8bc1\u636e\u7f6e\u4fe1\u5ea6\u5374\u88ab\u91c7\u7528");
      if (!reasons.length) continue;

      const replacement = candidateFromPayload(payload, paperField, sourceKey, source);
      data[paperField] = replacement || null;
      markBlocked(payload, sourceKey, reasons.join("\uff1b"), value);
      payload[sourceKey] = replacement || "";
      payloadChanged = true;
      changes.push({
        paperId: paper.id,
        title: paper.title,
        field: paperField,
        action: replacement ? "replace_from_checked_suggestion" : "clear_to_review",
        reasons,
        previous: value.slice(0, 180),
        next: replacement.slice(0, 180),
      });
    }

    if (shouldFix && (Object.keys(data).length || payloadChanged)) {
      await prisma.$transaction(async (tx) => {
        if (Object.keys(data).length) await tx.paper.update({ where: { id: paper.id }, data });
        if (latest && payloadChanged) {
          await tx.keyInfoExtraction.update({
            where: { id: latest.id },
            data: { resultJson: JSON.stringify(payload) },
          });
        }
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        changeCount: changes.length,
        sourceChangeCount: sourceChanges.length,
        affectedPapers: new Set(changes.map((item) => item.paperId)).size,
        affectedSourcePapers: new Set(sourceChanges.map((item) => item.paperId)).size,
        examples: changes.slice(0, examples),
        sourceExamples: sourceChanges.slice(0, examples),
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
