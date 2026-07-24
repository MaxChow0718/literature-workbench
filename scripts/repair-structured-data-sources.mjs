import { PrismaClient } from "@prisma/client";
import {
  inferGroundedDataSources,
  keyInfoTextQualityIssue,
  looksLikeNarrativeDataSource,
} from "../src/lib/key-info-grounding.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const enrichGeneric = process.argv.includes("--enrich");

const NAMED_DATASETS = [
  "第三次全国农业普查",
  "中国家庭追踪调查 CFPS",
  "中国家庭金融调查 CHFS",
  "中国劳动力动态调查 CLDS",
  "中国健康与养老追踪调查 CHARLS",
  "中国综合社会调查 CGSS",
  "中国乡村振兴调查 CRRS",
  "中国收入分配研究 CHIP",
  "阿里研究院农村电商发展数据",
];

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function isCountFragment(value) {
  const text = clean(value);
  return /^\d+\s*(?:个|份|户|家|名)?$/.test(text)
    || /^(?:(?:19|20)\d{2}\s*[—–－~～至-]\s*(?:19|20)\d{2}\s*年?\s*)\d+\s*(?:个|份|户|家|名)?$/.test(text);
}

function isGenericSource(value) {
  return /^(?:面板数据|问卷\/调查数据|统计资料\/数据库)$/.test(clean(value));
}

function safeStructuredSource(inferred) {
  const value = clean(inferred?.dataSource);
  const sourceText = clean(inferred?.sourceText);
  if (!value || !sourceText || Number(inferred?.confidence || 0) < 0.82) return false;
  if (value.length < 7 || value.length > 180 || looksLikeNarrativeDataSource(value)) return false;
  if (keyInfoTextQualityIssue(value, { allowStatistics: true })) return false;
  if (/^(?:年|户|个|份|家|名)|年\s+年|\b0\s*个/.test(value)) return false;
  return /数据|样本|问卷|调查|普查|访谈|案例|统计|年鉴|面板|数据库|文献|期刊|试点|CFPS|CHFS|CLDS|CHARLS|CGSS|CRRS|CHIP/i.test(value);
}

function namedDatasetMismatch(current, candidate) {
  const currentNames = NAMED_DATASETS.filter((name) => clean(current).includes(name));
  const candidateNames = NAMED_DATASETS.filter((name) => clean(candidate).includes(name));
  return currentNames.length > 0 && candidateNames.length > 0 && currentNames.every((name) => !candidateNames.includes(name));
}

function repairReason(current, candidate) {
  if (isCountFragment(current)) return "数量碎片缺少样本或数据库含义";
  if (namedDatasetMismatch(current, candidate)) return "正式字段与本文自述的数据集不一致";
  if (enrichGeneric && isGenericSource(current) && clean(candidate).length >= clean(current).length + 6) return "可由原文补全年份、数据集或样本范围";
  return "";
}

function repairedSourceRecord(existing, inferred, reason) {
  const confidence = Math.max(Number(inferred.confidence || 0), 0.82);
  return {
    ...existing,
    field: "dataSources",
    label: "数据来源",
    suggestion: clean(inferred.dataSource),
    suggestionConfidence: confidence,
    sourceText: clean(inferred.sourceText),
    sourceSection: inferred.sourceSection || "PDF 提取文本",
    confidence,
    evidenceConfidence: confidence,
    quality: "可复核",
    evidenceQuality: "已定位",
    reason: `系统修复历史数据来源：${reason}。`,
    plainExplanation: `本文使用的数据或材料是：${clean(inferred.dataSource)}。`,
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "核对题名、摘要或方法段中的数据库、年份和样本范围后确认。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      abstract: true,
      extractedText: true,
      dataSources: true,
      keyInfoExtractions: {
        where: { status: { notIn: ["superseded", "rejected"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, resultJson: true },
      },
    },
  });

  const repairs = [];
  for (const paper of papers) {
    const extraction = paper.keyInfoExtractions[0];
    let parsed = {};
    try {
      parsed = extraction?.resultJson ? JSON.parse(extraction.resultJson) : {};
    } catch {
      parsed = {};
    }
    const latestSource = parsed?.sources?.dataSources?.sourceText || "";
    const inferred = inferGroundedDataSources({
      title: paper.title,
      abstract: paper.abstract,
      sourceText: [latestSource, paper.extractedText].filter(Boolean).join("\n"),
    });
    if (!safeStructuredSource(inferred)) continue;
    const reason = repairReason(paper.dataSources, inferred.dataSource);
    if (!reason || clean(paper.dataSources) === clean(inferred.dataSource)) continue;

    repairs.push({
      paperId: paper.id,
      title: paper.title,
      reason,
      before: clean(paper.dataSources),
      after: clean(inferred.dataSource),
      confidence: inferred.confidence,
    });

    if (!shouldFix) continue;
    await prisma.$transaction(async (tx) => {
      await tx.paper.update({ where: { id: paper.id }, data: { dataSources: clean(inferred.dataSource) } });
      if (extraction) {
        parsed.dataSources = clean(inferred.dataSource);
        parsed.sources ||= {};
        parsed.sources.dataSources = repairedSourceRecord(parsed.sources.dataSources || {}, inferred, reason);
        await tx.keyInfoExtraction.update({
          where: { id: extraction.id },
          data: { resultJson: JSON.stringify(parsed) },
        });
      }
    });
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "preview", count: repairs.length, repairs }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
