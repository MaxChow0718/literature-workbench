import { PrismaClient } from "@prisma/client";
import { buildGroundingCorpus, isSourceTextGrounded } from "../src/lib/key-info-grounding.mjs";
import { primaryArticlePageTexts, trimPrimaryArticleBackMatter } from "../src/lib/primary-article-text.mjs";
import { assessTranslationPair, chooseBestTranslation, translationSourceKey } from "../src/lib/translation-review.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

async function main() {
  const translations = await prisma.translation.findMany({
    include: {
      excerpt: { select: { content: true } },
      paper: {
        select: {
          id: true,
          title: true,
          abstract: true,
          keywords: true,
          pdfText: true,
          extractedText: true,
          pageTexts: { orderBy: { pageNumber: "asc" }, select: { pageNumber: true, content: true } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const byPaper = new Map();
  for (const item of translations) {
    const list = byPaper.get(item.paperId) || [];
    list.push(item);
    byPaper.set(item.paperId, list);
  }

  const report = {
    mode: shouldFix ? "fixed" : "audit_only",
    total: translations.length,
    reviewed: 0,
    removed: 0,
    duplicateRemoved: 0,
    ungroundedRemoved: 0,
    qualityRemoved: 0,
    reasons: {},
    removedExamples: [],
  };

  for (const items of byPaper.values()) {
    const paper = items[0].paper;
    const pages = primaryArticlePageTexts(paper.pageTexts, paper.title);
    const corpus = buildGroundingCorpus(
      paper.title,
      paper.abstract,
      paper.keywords,
      trimPrimaryArticleBackMatter(paper.pdfText, { minCutIndex: 420 }).content,
      trimPrimaryArticleBackMatter(paper.extractedText, { minCutIndex: 420 }).content,
      pages.map((page) => page.content),
    );
    const groups = new Map();
    for (const item of items) {
      const key = `${item.targetLang}\u0000${translationSourceKey(item.sourceText)}`;
      const group = groups.get(key) || [];
      group.push(item);
      groups.set(key, group);
    }

    for (const group of groups.values()) {
      const assessments = group.map((item) => ({ item, quality: assessTranslationPair(item) }));
      const eligible = assessments.filter(({ item, quality }) => {
        if (!quality.ok) return false;
        const excerptGrounded = item.excerpt?.content && translationSourceKey(item.excerpt.content).includes(translationSourceKey(item.sourceText));
        return Boolean(excerptGrounded) || isSourceTextGrounded(item.sourceText, corpus);
      });
      const keep = chooseBestTranslation(eligible.map(({ item }) => item));

      for (const { item, quality } of assessments) {
        const grounded = Boolean(item.excerpt?.content && translationSourceKey(item.excerpt.content).includes(translationSourceKey(item.sourceText))) || isSourceTextGrounded(item.sourceText, corpus);
        const isKept = keep?.id === item.id;
        if (isKept) {
          report.reviewed += 1;
          if (shouldFix && !item.humanReviewed) {
            await prisma.translation.update({ where: { id: item.id }, data: { humanReviewed: true } });
          }
          continue;
        }

        const reasons = [];
        if (!quality.ok) reasons.push(...quality.reasons);
        if (quality.ok && !grounded) reasons.push("原句无法在当前文献中重新定位");
        if (keep && group.length > 1 && quality.ok && grounded) reasons.push("同一原句存在重复助译，已保留质量更高的一条");
        if (!reasons.length) reasons.push("没有通过助译质量门");
        report.removed += 1;
        if (reasons.some((reason) => reason.includes("重复"))) report.duplicateRemoved += 1;
        else if (reasons.some((reason) => reason.includes("无法在当前文献"))) report.ungroundedRemoved += 1;
        else report.qualityRemoved += 1;
        for (const reason of reasons) report.reasons[reason] = (report.reasons[reason] || 0) + 1;
        if (report.removedExamples.length < 16) {
          report.removedExamples.push({ id: item.id, paper: paper.title, source: item.sourceText.slice(0, 120), reasons });
        }
        if (shouldFix) await prisma.translation.delete({ where: { id: item.id } });
      }
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
