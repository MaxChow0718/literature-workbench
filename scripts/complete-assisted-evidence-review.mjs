import { PrismaClient } from "@prisma/client";
import { assessClaimEvidenceSupport } from "../src/lib/claim-evidence-semantics.mjs";
import {
  assessAdoptedEvidenceConfirmation,
  isBadEvidenceSource,
} from "../src/lib/evidence-confirmation.mjs";
import { isGenericEvidenceClaimTitle } from "../src/lib/evidence-suggestion-policy.mjs";
import {
  buildGroundingCorpus,
  isSourceTextGrounded,
} from "../src/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

function clean(value) {
  return String(value ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
}

function parseJson(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function corruptText(value) {
  const text = clean(value);
  return /[�锟]|(?:\?\s*){4,}|(?:\(cid:\d+\)){2,}/i.test(text);
}

function assessSuggestion(suggestion) {
  const payload = parseJson(suggestion.content);
  const title = clean(payload.title);
  const topic = clean(payload.topic);
  const originalText = clean(payload.originalText || suggestion.sourceText);
  const explanation = clean(payload.explanationZh);
  const paper = suggestion.paper;
  const primaryPages = primaryArticlePageTexts(paper?.pageTexts || [], paper?.title || "");
  const extractedText = trimPrimaryArticleBackMatter(paper?.extractedText, { minCutIndex: 420 }).content;
  const pdfText = trimPrimaryArticleBackMatter(paper?.pdfText, { minCutIndex: 420 }).content;
  const corpus = buildGroundingCorpus(
    paper?.title,
    paper?.abstract,
    paper?.keywords,
    extractedText,
    pdfText,
    primaryPages.map((page) => page.content),
  );
  const reasons = [];

  if (!paper) reasons.push("来源文献已不存在");
  if (!title || !topic || !originalText || !explanation) reasons.push("候选观点、主题、原文或解释不完整");
  if (corruptText(`${title} ${topic} ${originalText} ${explanation}`)) reasons.push("候选内容含乱码或异常占位符");
  if (isGenericEvidenceClaimTitle(title) || /(?:的核心观点|候选观点|待确认观点)$/.test(title)) reasons.push("观点标题仍是泛化模板");
  if (isBadEvidenceSource(originalText)) reasons.push("原文证据质量不足");
  if (paper && !isSourceTextGrounded(originalText, corpus)) reasons.push("原文证据无法在本文正文中重新定位");

  const confirmation = assessAdoptedEvidenceConfirmation({
    title,
    statement: title,
    originalText,
    explanation,
  });
  if (!confirmation.ok) reasons.push(...confirmation.reasons);

  const semantic = assessClaimEvidenceSupport({ claimTitle: title, originalText, topic });
  if (!semantic.ok) reasons.push(semantic.reason);

  return {
    ok: reasons.length === 0,
    payload,
    title,
    topic,
    originalText,
    explanation,
    semanticScore: semantic.score,
    reasons: Array.from(new Set(reasons.filter(Boolean))),
  };
}

async function main() {
  const suggestions = await prisma.aiSuggestion.findMany({
    where: { type: "evidence_claim", status: "pending" },
    include: {
      paper: {
        select: {
          id: true,
          title: true,
          abstract: true,
          keywords: true,
          extractedText: true,
          pdfText: true,
          pageTexts: { orderBy: { pageNumber: "asc" } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const report = {
    mode: shouldFix ? "fixed" : "audit_only",
    pendingCount: suggestions.length,
    reviewedCandidateCount: 0,
    dismissedCount: 0,
    processingFailureCount: 0,
    reasons: {},
    reviewedExamples: [],
    dismissedExamples: [],
  };

  for (const suggestion of suggestions) {
    const assessment = assessSuggestion(suggestion);
    const status = assessment.ok ? "reviewed" : "dismissed";
    const reason = assessment.ok
      ? `辅助人工审核通过：原文可定位、观点与原文语义一致（支撑分 ${Math.round(assessment.semanticScore * 100)}%）。为避免证据链膨胀，保留为已审核候选，不自动新建重复观点。`
      : `辅助人工审核未通过：${assessment.reasons.join("；")}。该候选不会进入正式证据链。`;

    if (assessment.ok) {
      report.reviewedCandidateCount += 1;
      if (report.reviewedExamples.length < 12) {
        report.reviewedExamples.push({ id: suggestion.id, paper: suggestion.paper?.title, title: assessment.title });
      }
    } else {
      report.dismissedCount += 1;
      for (const item of assessment.reasons) report.reasons[item] = (report.reasons[item] || 0) + 1;
      if (report.dismissedExamples.length < 12) {
        report.dismissedExamples.push({ id: suggestion.id, paper: suggestion.paper?.title, title: assessment.title, reasons: assessment.reasons });
      }
    }

    if (shouldFix) {
      await prisma.aiSuggestion.update({
        where: { id: suggestion.id },
        data: { status, reason },
      });
    }
  }

  const processingFailures = await prisma.aiSuggestion.findMany({
    where: { type: "ai_processing_failed", status: "pending" },
    select: { id: true },
  });
  report.processingFailureCount = processingFailures.length;
  if (shouldFix && processingFailures.length) {
    await prisma.aiSuggestion.updateMany({
      where: { id: { in: processingFailures.map((item) => item.id) } },
      data: {
        status: "dismissed",
        reason: "辅助人工审核已关闭旧处理失败记录；若当前文献仍缺少结果，请从文献详情页重新运行精读。",
      },
    });
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
