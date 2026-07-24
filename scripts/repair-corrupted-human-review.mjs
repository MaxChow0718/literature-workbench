import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const PAPER_ID = "cmq0aqics0glnudaw2hangp2n";

const reviewedFields = {
  researchTopic: "交易成本视角下规模农户参与农业社会化服务的双重组织化路径与绩效提升机制",
  researchObject: "兼具服务需求者与服务供给者双重身份的规模农户，重点包括家庭农场和专业大户",
  researchRegion: "江苏省泰州市姜堰区",
  dataSources: "江苏省泰州市姜堰区家庭农场服务联盟典型案例",
  researchMethod: "理论分析与典型案例分析",
  theoreticalBases: "交易成本理论与组织化治理框架",
  coreVariables: null,
  researchHypotheses: null,
  mainArguments: "文章的核心主张是：需求端与供给端双重组织化的服务联合体能够通过资源整合、分工协作、协同响应和利益联结降低交易成本，从而同时改善规模农户的服务获取与服务供给绩效。",
  secondaryArguments: "资源整合、分工协作、协同效应和利益联结，是保障双重组织化服务联合体运行的关键机制。",
  mainFindings: "文章发现，高交易成本使规模农户的多元化服务需求难以充分满足，也限制其服务供给功能发挥；建立需求端和供给端双重组织化的服务联合体后，可降低服务获取价格、提高需求实现程度并提升服务供给效率。",
  academicContribution: "本文将规模农户的服务需求与服务供给双重身份纳入统一分析框架，并提出供需两端“双重组织化”的服务联合体路径，从交易成本节约角度解释其绩效提升机制。",
  researchGaps: "既有研究主要关注规模农户的服务需求与外包行为，对其服务供给功能研究较少，更缺少把需求行为和供给行为纳入统一框架并构建双向绩效提升路径的研究。",
  futureDirections: null,
  innovations: "本文的创新点在于：以规模农户“需求者—供给者”双重身份为起点，构建需求端与供给端双重组织化框架，并用家庭农场服务联盟案例呈现资源整合、分工协作、协同响应和利益联结的运行机制。",
  limitations: null,
  quotableStatements: "通过建设需求端和供给端双重组织化的服务联合体，可以有效节约交易成本，促进规模农户服务获取价格降低、服务需求实现和服务供给效率提升。",
  relevanceToUser: "该文可作为农业社会化服务研究中的组织机制证据，用于解释规模农户为何同时产生服务需求与供给，以及交易成本和组织化治理如何影响服务绩效。",
};

const notApplicable = new Set(["coreVariables", "researchHypotheses", "futureDirections", "limitations"]);

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function sourceRecord(field, value, located, previous = {}) {
  if (notApplicable.has(field)) {
    return {
      ...previous,
      field,
      suggestion: "",
      suggestionConfidence: 0,
      sourceText: "",
      sourceSection: "研究设计判断",
      confidence: 0.94,
      evidenceConfidence: 0.94,
      quality: "不适用",
      evidenceQuality: "人工类型判断",
      evidenceOrigin: "human_review",
      suggestionType: "not_applicable",
      reviewStatus: "not_applicable",
      reason: field === "coreVariables"
        ? "本文属于理论分析与案例佐证研究，没有可按实证模型口径确认的核心变量。"
        : "人工通读后没有找到作者明确提出的对应内容，不强行补写。",
      plainExplanation: "该字段经人工通读确认不适用或作者未明确提出。",
      nextAction: "无需补写；若后续在原文中定位到明确表述，可重新生成并核对。",
    };
  }

  return {
    ...previous,
    field,
    suggestion: value,
    suggestionConfidence: 0.94,
    sourceText: located.sourceText,
    sourceSection: located.sourceSection,
    pageNumber: located.pageNumber,
    confidence: 0.94,
    evidenceConfidence: 0.94,
    quality: "人工核验",
    evidenceQuality: "已定位并人工核对",
    evidenceOrigin: "human_review",
    suggestionType: "evidence_backed_judgment",
    reviewStatus: "confirmed",
    reason: "人工通读题名、摘要、问题提出与案例分析后形成，并与当前 PDF 原文逐项核对。",
    plainExplanation: value,
    nextAction: "已人工确认，可进入矩阵、证据链和知识网络；正式引用时仍应核对原文页码。",
  };
}

function locateSource(pageTexts, marker, options = {}) {
  const page = pageTexts.find((item) => item.content.includes(marker));
  if (!page) throw new Error(`Evidence marker was not found: ${marker}`);
  const index = page.content.indexOf(marker);
  const before = options.before ?? 180;
  const after = options.after ?? 620;
  return {
    pageNumber: page.pageNumber,
    sourceSection: options.sourceSection || `PDF 第 ${page.pageNumber} 页`,
    sourceText: page.content.slice(Math.max(0, index - before), Math.min(page.content.length, index + after)).trim(),
  };
}

function buildEvidenceMap(pageTexts) {
  const abstract = locateSource(pageTexts, "研究表明,当前规模农户的服务需求", { before: 70, after: 500, sourceSection: "摘要" });
  const positioning = locateSource(pageTexts, "鲜有研究将规模农户服务需求", { before: 90, after: 520, sourceSection: "问题的提出" });
  const caseProfile = locateSource(pageTexts, "江苏省泰州市姜堰区", { before: 0, after: 360, sourceSection: "案例基本情况" });
  const object = locateSource(pageTexts, "规模农户既是服务需求者也是供给者", { before: 20, after: 300, sourceSection: "摘要" });
  const theory = locateSource(pageTexts, "借鉴交易成本理论", { before: 30, after: 300, sourceSection: "问题的提出" });
  const mechanism = locateSource(pageTexts, "在此过程中,资源整合", { before: 20, after: 180, sourceSection: "摘要" });
  return {
    researchTopic: abstract,
    researchObject: object,
    researchRegion: caseProfile,
    dataSources: caseProfile,
    researchMethods: theory,
    theoreticalBases: theory,
    mainArguments: abstract,
    secondaryArguments: mechanism,
    mainFindings: abstract,
    academicContribution: positioning,
    researchGaps: positioning,
    innovations: positioning,
    quotableStatements: abstract,
    relevanceToUser: abstract,
  };
}

function hasQuestionMarkCorruption(value) {
  const text = String(value || "");
  return /\?{3,}/.test(text) || ((text.match(/\?/g) || []).length >= 3 && !/[\u4e00-\u9fffA-Za-z]/.test(text));
}

async function main() {
  const paper = await prisma.paper.findUnique({
    where: { id: PAPER_ID },
    include: {
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
      pageTexts: { orderBy: { pageNumber: "asc" } },
    },
  });
  if (!paper) throw new Error(`Paper not found: ${PAPER_ID}`);

  const corruptedFields = Object.keys(reviewedFields).filter((field) => hasQuestionMarkCorruption(paper[field]));
  const latest = paper.keyInfoExtractions[0] || null;
  const evidence = buildEvidenceMap(paper.pageTexts);
  const report = {
    mode: shouldFix ? "fix" : "dry-run",
    paperId: paper.id,
    title: paper.title,
    corruptedFields,
    latestExtractionId: latest?.id || null,
    reviewedFields: Object.keys(reviewedFields),
  };

  if (!shouldFix) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.paper.update({ where: { id: paper.id }, data: reviewedFields });

    if (latest) {
      const payload = parseJson(latest.resultJson);
      payload.sources ||= {};
      payload.studyType = "theoretical";
      delete payload.researchMethod;
      delete payload.sources.researchMethod;
      for (const [field, value] of Object.entries(reviewedFields)) {
        const extractionField = field === "researchMethod" ? "researchMethods" : field;
        payload[extractionField] = value || "";
        payload.sources[extractionField] = sourceRecord(
          extractionField,
          value || "",
          evidence[extractionField] || evidence.mainArguments,
          payload.sources[extractionField],
        );
      }
      payload.groundingReview ||= {};
      payload.groundingReview.notApplicableFields = [...new Set([
        ...(payload.groundingReview.notApplicableFields || []),
        ...notApplicable,
      ])];
      payload.groundingReview.humanReviewedFields = Object.keys(reviewedFields);
      await tx.keyInfoExtraction.update({
        where: { id: latest.id },
        data: { resultJson: JSON.stringify(payload), status: "confirmed", confirmedAt: latest.confirmedAt || new Date() },
      });
    }

    await tx.excerpt.deleteMany({
      where: { paperId: paper.id, comment: { startsWith: "人工审核用于支撑" } },
    });
    for (const field of ["mainArguments", "researchGaps", "innovations"]) {
      const item = evidence[field];
      const exists = await tx.excerpt.findFirst({
        where: { paperId: paper.id, content: item.sourceText },
        select: { id: true },
      });
      if (exists) continue;
      await tx.excerpt.create({
        data: {
          userId: paper.userId,
          workspaceId: paper.workspaceId,
          paperId: paper.id,
          content: item.sourceText,
          pageNumber: item.pageNumber,
          sourceSection: item.sourceSection,
          comment: `人工审核用于支撑${field === "researchGaps" ? "研究空白" : field === "innovations" ? "创新点" : "核心观点"}判断。`,
          note: "人工核验来源；正式引用时请再次核对 PDF 版面与页码。",
          tagText: "人工核验;原文证据;农业社会化服务",
          tags: "人工核验;原文证据;农业社会化服务",
          writingUse: field === "researchGaps" ? "研究空白" : field === "innovations" ? "学术创新" : "文献综述",
          isKeySentence: true,
        },
      });
    }
  });

  const repaired = await prisma.paper.findUnique({ where: { id: paper.id } });
  const remainingCorruption = Object.keys(reviewedFields).filter((field) => hasQuestionMarkCorruption(repaired?.[field]));
  console.log(JSON.stringify({ ...report, remainingCorruption, repaired: remainingCorruption.length === 0 }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
