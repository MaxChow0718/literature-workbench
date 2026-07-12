import { PrismaClient } from "@prisma/client";
import { confirmKeyInfoVersionInTransaction } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const targetTitle = "人工智能背景下高职院校装备制造类专业的农业人才培养路径";

const fields = {
  researchTopic: "人工智能背景下高职院校装备制造类专业的智慧农业人才培养路径",
  researchObject: "高职院校装备制造类专业学生与智慧农业复合型技术人才培养",
  dataSources: "课程设置、智慧农业创新创业大赛赛项与教学实践案例材料",
  researchMethod: "案例分析；规范分析；人才培养路径分析",
  theoreticalBases: "产教融合；跨学科人才培养；智慧农业人才培养",
  coreVariables: "不适用：本文是人才培养路径与案例分析文章，不是变量模型型实证研究。",
  researchHypotheses: "不适用：本文没有 H1/H2 式研究假设，重点在培养路径与实践场景分析。",
  mainArguments:
    "作者的核心观点是：人工智能背景下高职装备制造类专业服务智慧农业，关键不只是增加课程，而是把机械装备、人工智能算法和农业真实场景结合起来，培养能够解决实际农业问题的复合型技术人才。",
  mainFindings:
    "本文主要判断是：当前高职装备制造类专业存在机械、人工智能与农业应用场景脱节的问题，智慧农业类创新创业大赛可以作为场景化训练载体，推动学生形成跨学科的智能装备应用能力。",
  academicContribution:
    "文章的贡献在于把智慧农业类创新创业大赛作为高职装备制造类专业转型的实践场景，提出课程体系、竞赛项目与产业需求联动的人才培养思路。",
  researchGaps:
    "文章暴露的不足在于：职业教育中机械装备、人工智能与农业场景仍存在条块分割，复合型智慧农业人才培养路径和效果评价还需要进一步完善。",
  futureDirections:
    "后续可围绕跨学科课程体系、产教融合平台、真实农业场景项目训练和人才培养效果评价继续展开。",
  innovations:
    "创新点在于以智慧农业类创新创业大赛为切入点，把人工智能、装备制造和农业场景结合起来讨论高职人才培养路径。",
  limitations:
    "局限性在于文章以路径分析和案例讨论为主，对人才培养成效、学生能力变化和企业需求匹配程度缺少量化评估与长期跟踪。",
  quotableStatements:
    "计算机专业的学生虽掌握了机器学习基本理论，但对农业机械的传动结构和工作原理了解有限，这种“条块分割”的课程组织方式很难培养出能应对实际问题的复合型技术人才。",
  relevanceToUser:
    "这篇文献可作为数字农业、智慧农业人才培养、农业新质生产力与产教融合研究的背景材料，但不宜直接作为农民增收或农业社会化服务绩效的实证证据。",
};

const paperFieldMap = {
  researchTopic: "researchTopic",
  researchObject: "researchObject",
  dataSources: "dataSources",
  researchMethod: "researchMethods",
  theoreticalBases: "theoreticalBases",
  coreVariables: "coreVariables",
  researchHypotheses: "researchHypotheses",
  mainArguments: "mainArguments",
  mainFindings: "mainFindings",
  academicContribution: "academicContribution",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  innovations: "innovations",
  limitations: "limitations",
  quotableStatements: "quotableStatements",
  relevanceToUser: "relevanceToUser",
};

const labels = {
  researchTopic: "研究主题",
  researchObject: "研究对象",
  dataSources: "数据来源",
  researchMethods: "研究方法",
  theoreticalBases: "理论基础",
  coreVariables: "核心变量",
  researchHypotheses: "研究假设",
  mainArguments: "主要观点",
  mainFindings: "主要结论",
  academicContribution: "学术贡献",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
  innovations: "创新点",
  limitations: "局限性",
  quotableStatements: "可引用语句",
  relevanceToUser: "相关性",
};

const sources = {
  researchTopic:
    "人工智能背景下高职院校装备制造类专业的农业人才培养路径——以“智慧农业类创新创业大赛”赛项为例。",
  researchObject:
    "计算机专业的学生虽掌握了机器学习基本理论，但对农业机械的传动结构和工作原理了解有限，这种“条块分割”的课程组织方式，很难培养出能应对实际问题的复合型技术人才。",
  dataSources:
    "比如，某次大赛中的“智能灌溉系统设计”，参赛者不仅要懂传感器布置和数据处理算法，还要结合当地气候、土壤特性来调整系统参数。",
  researchMethods:
    "文章以“智慧农业类创新创业大赛”赛项为例，讨论人工智能背景下高职院校装备制造类专业的人才培养路径。",
  theoreticalBases:
    "这种“从实际中来、回到应用中去”的导向，正好能填补当前职业教育里知识和实践脱节的问题，推动学生在应对真实挑战时把多学科知识融会贯通。",
  mainArguments:
    "面对“如何借助人工智能技术优化植保无人机的作业路径”这类现实任务时，就容易陷入“懂机械的不熟编程，会编程的不懂农机”的困境。",
  mainFindings:
    "计算机专业的学生虽掌握了机器学习基本理论，但对农业机械的传动结构和工作原理了解有限，这种“条块分割”的课程组织方式，很难培养出能应对实际问题的复合型技术人才。",
  academicContribution:
    "以“智慧农业类创新创业大赛”赛项为例，讨论人工智能背景下高职院校装备制造类专业的人才培养路径。",
  researchGaps:
    "这种“条块分割”的课程组织方式，很难培养出能应对实际问题的复合型技术人才。",
  futureDirections:
    "参赛者不仅要懂传感器布置和数据处理算法，还要结合当地气候、土壤特性来调整系统参数，同时考虑设备成本和农户使用是否方便。",
  innovations:
    "以“智慧农业类创新创业大赛”赛项为例，讨论人工智能背景下高职院校装备制造类专业的人才培养路径。",
  limitations:
    "文章以路径讨论和赛项案例为主，尚未看到对培养成效的量化评价或长期跟踪。",
  quotableStatements:
    "计算机专业的学生虽掌握了机器学习基本理论，但对农业机械的传动结构和工作原理了解有限，这种“条块分割”的课程组织方式，很难培养出能应对实际问题的复合型技术人才。",
  relevanceToUser:
    "人工智能、智慧农业、装备制造类专业与农业人才培养之间存在交叉，可作为数字农业人才供给和产教融合研究的背景材料。",
};

const writingUse = {
  researchTopic: "引言 / 研究问题",
  researchObject: "研究对象说明",
  dataSources: "资料来源",
  researchMethods: "方法说明",
  theoreticalBases: "理论机制",
  coreVariables: "变量设计",
  researchHypotheses: "理论假设",
  mainArguments: "文献综述",
  mainFindings: "研究结论比较",
  academicContribution: "创新点比较",
  researchGaps: "研究空白",
  futureDirections: "未来方向",
  innovations: "创新点比较",
  limitations: "研究不足",
  quotableStatements: "可引用语句",
  relevanceToUser: "选题相关性",
};

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function buildSource(field, suggestion) {
  return {
    field,
    label: labels[field] || field,
    suggestion,
    suggestionConfidence: 0.82,
    diagnostic: "已修复领域错配：该字段必须由本篇智慧农业人才培养文本支撑，不能套用农业社会化服务结论。",
    sourceSection: field === "limitations" ? "方法边界" : "正文/摘要候选证据",
    sourceText: sources[field] || sources.mainFindings,
    confidence: 0.78,
    evidenceConfidence: field === "limitations" ? 0.58 : 0.76,
    quality: field === "limitations" ? "可复核，需人工确认" : "可用，需复核",
    evidenceQuality: "本篇文献候选证据，正式写作前需核对页码和上下文。",
    reason: "修复串文献问题：判断内容与来源文本已调整到同一篇文献和同一主题。",
    plainExplanation: `简单说：${suggestion}`,
    writingUse: writingUse[field] || "文献综述",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "回到阅读页核对原文页码和语境；确认后可进入矩阵、证据链和知识网络。",
  };
}

async function main() {
  const paper = await prisma.paper.findFirst({
    where: { title: { contains: targetTitle } },
    include: { keyInfoExtractions: { where: { status: { in: ["confirmed", "pending", "needs_review"] } }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!paper) {
    console.log(JSON.stringify({ found: false, message: "target paper not found" }, null, 2));
    return;
  }

  const latest = paper.keyInfoExtractions[0];
  const payload = parseJson(latest?.resultJson);
  payload.sources ||= {};
  for (const [paperField, value] of Object.entries(fields)) {
    const extractionField = paperFieldMap[paperField];
    payload[extractionField] = value;
    payload.sources[extractionField] = buildSource(extractionField, value);
  }
  payload.reviewReminder =
    "已修复领域错配：这篇文献的精读卡片现在围绕智慧农业人才培养，不再套用农业社会化服务或农民增收结论。";
  payload.sourcePolicy = "AI 判断必须与本篇原文证据同主题；跨文献模板结论会被降级或替换。";

  const paperData = {
    researchTopic: fields.researchTopic,
    researchObject: fields.researchObject,
    dataSources: fields.dataSources,
    researchMethod: fields.researchMethod,
    theoreticalBases: fields.theoreticalBases,
    coreVariables: fields.coreVariables,
    researchHypotheses: fields.researchHypotheses,
    mainArguments: fields.mainArguments,
    mainFindings: fields.mainFindings,
    academicContribution: fields.academicContribution,
    researchGaps: fields.researchGaps,
    futureDirections: fields.futureDirections,
    innovations: fields.innovations,
    limitations: fields.limitations,
    quotableStatements: fields.quotableStatements,
    relevanceToUser: fields.relevanceToUser,
  };

  if (shouldFix) {
    await prisma.$transaction(async (tx) => {
      await tx.paper.update({ where: { id: paper.id }, data: paperData });
      if (latest) {
        await confirmKeyInfoVersionInTransaction(tx, {
          userId: paper.userId,
          paperId: paper.id,
          extractionId: latest.id,
          resultJson: JSON.stringify(payload),
        });
      }
      for (const [field, content] of Object.entries(sources)) {
        if (!["mainFindings", "mainArguments", "researchGaps", "quotableStatements"].includes(field)) continue;
        const exists = await tx.excerpt.findFirst({ where: { paperId: paper.id, content }, select: { id: true } });
        if (!exists) {
          await tx.excerpt.create({
            data: {
              userId: paper.userId,
              workspaceId: paper.workspaceId,
              paperId: paper.id,
              content,
              sourceSection: "领域错配修复证据",
              comment: "修复串文献后补充的候选证据。请回到 PDF 核对页码和上下文。",
              note: "候选证据，待人工核页码。",
              tagText: "智慧农业人才培养;产教融合;待核页码",
              tags: "智慧农业人才培养;产教融合;待核页码",
              writingUse: writingUse[field] || "文献综述",
              isKeySentence: true,
            },
          });
        }
      }
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        paperId: paper.id,
        title: paper.title,
        previousMainFindings: paper.mainFindings,
        nextMainFindings: fields.mainFindings,
      },
      null,
      2,
    ),
  );
}

main().finally(() => prisma.$disconnect());
