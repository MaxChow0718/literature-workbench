import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const cliArgs = new Set(process.argv.slice(2));
const shouldFix = cliArgs.has("--fix");

const fields = [
  "researchTopic",
  "researchObject",
  "dataSources",
  "researchMethod",
  "researchRegion",
  "theoreticalBases",
  "coreVariables",
  "researchHypotheses",
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "researchGaps",
  "futureDirections",
  "innovations",
  "limitations",
  "quotableStatements",
  "relevanceToUser",
];

const interpretiveFields = new Set([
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
    name: "agriManager",
    value: /\u519c\u4e1a\u804c\u4e1a\u7ecf\u7406\u4eba|\u804c\u4e1a\u7ecf\u7406\u4eba|\u7ecf\u8425\u7ba1\u7406\u4eba\u624d|\u65b0\u578b\u519c\u4e1a\u7ecf\u8425\u4e3b\u4f53/i,
    source: /\u519c\u4e1a\u804c\u4e1a\u7ecf\u7406\u4eba|\u804c\u4e1a\u7ecf\u7406\u4eba|\u7ecf\u8425\u7ba1\u7406\u4eba\u624d|\u65b0\u578b\u519c\u4e1a\u7ecf\u8425\u4e3b\u4f53/i,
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
    value: /\u519c\u4e1a\u793e\u4f1a\u5316\u670d\u52a1|\u519c\u673a\u793e\u4f1a\u5316\u670d\u52a1|\u519c\u673a\u670d\u52a1|\u751f\u4ea7\u6258\u7ba1|\u6258\u7ba1\u670d\u52a1|socialized service/i,
    source: /\u519c\u4e1a\u793e\u4f1a\u5316\u670d\u52a1|\u519c\u673a\u793e\u4f1a\u5316\u670d\u52a1|\u519c\u673a\u670d\u52a1|\u751f\u4ea7\u6258\u7ba1|\u6258\u7ba1\u670d\u52a1|socialized service/i,
  },
  {
    name: "transactionCostTemplate",
    value: /\u4ea4\u6613\u6210\u672c|\u8981\u7d20\u914d\u7f6e|\u670d\u52a1\u53ef\u5f97\u6027|\u519c\u4e1a\u7ecf\u8425\u7ee9\u6548|\u5e02\u573a\u7ed3\u6784\u4e0e\u653f\u7b56\u914d\u5957/i,
    source: /\u4ea4\u6613\u6210\u672c|\u8981\u7d20\u914d\u7f6e|\u670d\u52a1\u53ef\u5f97\u6027|\u519c\u4e1a\u7ecf\u8425\u7ee9\u6548|\u5e02\u573a\u7ed3\u6784\u4e0e\u653f\u7b56\u914d\u5957|transaction cost|factor allocation/i,
  },
  {
    name: "vocationalTalentTraining",
    value: /\u9ad8\u804c|\u804c\u4e1a\u9662\u6821|\u88c5\u5907\u5236\u9020|\u667a\u6167\u519c\u4e1a\u7c7b\u521b\u65b0\u521b\u4e1a\u5927\u8d5b|\u4ea7\u6559\u878d\u5408|\u590d\u5408\u578b\u6280\u672f\u4eba\u624d/i,
    source: /\u9ad8\u804c|\u804c\u4e1a\u9662\u6821|\u88c5\u5907\u5236\u9020|\u667a\u6167\u519c\u4e1a\u7c7b\u521b\u65b0\u521b\u4e1a\u5927\u8d5b|\u4ea7\u6559\u878d\u5408|\u590d\u5408\u578b\u6280\u672f\u4eba\u624d|\u4eba\u624d\u57f9\u517b|vocational|talent training/i,
  },
];

function clean(value, max = 100000) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseJson(value) {
  if (!value) return {};
  if (typeof value === "object") return value;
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
      paper.extractedText,
      paper.pdfText,
    ]
      .filter(Boolean)
      .join("\n"),
    120000,
  );
}

function compactCompare(value) {
  return clean(value)
    .replace(/[，。；：、“”‘’"'()\[\]\s]/g, "")
    .slice(0, 120);
}

function isCopiedAsJudgment(value, sourceText) {
  const a = compactCompare(value);
  const b = compactCompare(sourceText);
  if (a.length < 42 || b.length < 42) return false;
  return b.includes(a.slice(0, 42)) || a.includes(b.slice(0, Math.min(56, b.length)));
}

function isAwkwardJudgment(value) {
  const text = clean(value, 500);
  if (!text) return false;
  if (/[\ufffd]{2,}|\?\?\?/.test(text)) return true;
  if (/^\d{3,}|^[,.;:，。；：)\]）]+/.test(text)) return true;
  if (text.length > 80 && /[\u7684\u548c\u4e0e\u53ca\u5728\u4e3a\u5bf9\u4ee5\u5c06\u628a]$/.test(text)) return true;
  if (/感谢.{0,80}(支持|帮助|贡献)|致谢|Acknowledg(e)?ments?/i.test(text)) return true;
  if (/Section\s+["']?\s*Literature review|concludes the paper|outlines potential directions/i.test(text)) return true;
  return false;
}

function hasTopicMismatch(field, value, source) {
  if (field === "relevanceToUser") return null;
  if (!interpretiveFields.has(field) && !["theoreticalBases", "coreVariables"].includes(field)) return null;
  if (isBoundaryOrNegativeReference(value)) return null;
  for (const rule of domainRules) {
    if (rule.value.test(value) && !rule.source.test(source)) return rule.name;
  }
  return null;
}

function isBoundaryOrNegativeReference(value) {
  return /(不宜|不应|不能|不适合|不直接|并非|不是|区别于|不同于|不能作为|不作为).{0,40}(证据|实证|结论|绩效|研究|依据)/.test(clean(value, 500));
}

function sourceFor(payload, field) {
  return payload?.sources?.[field] || payload?.sourceMap?.[field] || {};
}

async function main() {
  const examples = Number(process.argv.find((arg) => arg.startsWith("--examples="))?.split("=")[1] || 12);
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
      extractedText: true,
      pdfText: true,
      keyInfoExtractions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, status: true, resultJson: true },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const issues = [];
  const repaired = [];
  for (const paper of papers) {
    const payload = parseJson(paper.keyInfoExtractions?.[0]?.resultJson);
    const source = paperSource(paper);
    for (const field of fields) {
      const value = clean(paper[field]);
      if (!value) continue;
      const src = sourceFor(payload, field);
      const sourceText = clean(src?.sourceText || "");
      const mismatch = hasTopicMismatch(field, value, source);
      if (mismatch) {
        issues.push({ type: "topic_mismatch", paperId: paper.id, title: paper.title, field, rule: mismatch, value: value.slice(0, 220) });
      }
      if (interpretiveFields.has(field) && sourceText && isCopiedAsJudgment(value, sourceText)) {
        issues.push({ type: "copied_source", paperId: paper.id, title: paper.title, field, value: value.slice(0, 220), sourceText: sourceText.slice(0, 220) });
        if (shouldFix) {
          await prisma.paper.update({ where: { id: paper.id }, data: { [field]: null } });
          repaired.push({ paperId: paper.id, title: paper.title, field, action: "撤回贴原文式正式字段，保留待确认 AI 草稿" });
        }
      }
      if (interpretiveFields.has(field) && isAwkwardJudgment(value)) {
        issues.push({ type: "awkward_judgment", paperId: paper.id, title: paper.title, field, value: value.slice(0, 220) });
      }
      if (src?.reviewStatus === "adopted" && Number(src?.confidence || 0) < 0.45) {
        issues.push({ type: "low_confidence_adopted", paperId: paper.id, title: paper.title, field, confidence: src.confidence, value: value.slice(0, 220) });
      }
    }
  }

  const counts = issues.reduce((acc, issue) => {
    acc[issue.type] = (acc[issue.type] || 0) + 1;
    return acc;
  }, {});

  const summary = {
    mode: shouldFix ? "fixed" : "audit_only",
    papers: papers.length,
    issueCount: issues.length,
    counts,
    examples: issues.slice(0, examples),
    repairedCount: repaired.length,
    repaired: repaired.slice(0, examples),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (issues.length && cliArgs.has("--strict") && !shouldFix) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
