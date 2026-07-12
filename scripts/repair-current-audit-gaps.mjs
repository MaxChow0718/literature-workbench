import { PrismaClient } from "@prisma/client";
import { confirmKeyInfoVersionInTransaction } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const DIGITAL_ECONOMY_PAPER_ID = "cmq092dl2040yudawom4wzvic";

const digitalEconomyPatch = {
  abstract:
    "电子商务发展不仅可能提升电商经营户的收入，也可能对非电商经营户产生溢出效应，进而提升总体收入水平。文章基于 2017 年中国家庭金融调查数据和阿里研究院农村电商发展数据，发现农村电商发展能够显著提升农户收入；机制上，电商发展通过促进创业、增加非农就业和提高土地流转概率影响收入结构；异质性分析表明，不同人力资本、物质资本和社会关系农户的增收效应不存在显著差异，说明农村电商发展具有较强包容性。",
  mainFindings:
    "本文主要结论是：农村电商发展显著提高农户家庭总收入，并通过创业、非农就业和土地流转三条机制改变农户收入来源；同时，电商发展的增收效应在不同人力资本、物质资本和社会关系群体之间没有显著差异，说明村域电商发展具有包容性和外溢性。",
  academicContribution:
    "学术贡献在于把数字经济影响农户收入的问题落实到村域农村电商发展的微观证据上，利用中国家庭金融调查数据与阿里研究院电商数据相结合，识别电商发展对非电商经营户的溢出效应，并从创业、非农就业和土地流转三个机制解释农户增收路径，补充了数字经济、农村电商和收入分配研究之间的经验证据。",
  innovations:
    "创新点在于：第一，将农村电商发展作为数字经济进入乡村的具体载体，而不是停留在宽泛的互联网使用变量；第二，把农户收入效应拆解为创业、非农就业和土地流转等可检验机制；第三，进一步检验不同人力资本、物质资本和社会关系群体的异质性，回应数字经济是否会扩大农村内部收入差距的问题。",
  researchGaps:
    "文章自身留下的研究空白是：电商交易数据只能覆盖数字经济的一部分，尚未充分纳入平台经济、共享经济、数字服务等其他数字商业模式；同时，不同平台企业数据口径可能影响对数字经济水平的测度。后续还需要更细的数据检验农村电商对村内非电商经营户、周边村庄和不同产业链环节的溢出效应。",
  futureDirections:
    "后续研究可以从三个方向推进：一是综合阿里、百度、腾讯等多源平台数据重新刻画农村数字经济；二是区分直接参与电商、受雇于电商产业链和非电商农户的不同收益机制；三是结合空间溢出或村庄网络数据，检验农村电商发展对周边村庄和区域收入差距的影响。",
  limitations:
    "局限性在于数字经济测度主要依赖农村电商交易数据，难以完全覆盖 ICT、平台经济、共享经济和数字服务等更宽的数字经济形态；同时，电商平台业务推广力度可能与地区发展条件相关，后续仍需更丰富的平台数据和空间溢出识别来增强解释力。",
  relevanceToUser:
    "这篇文献适合放入“数字农业/数字经济如何促进农民增收”的核心证据组，可用于比较数字技术通过创业、非农就业、土地流转和包容性增长影响农户收入的机制。",
};

const sourceEvidence = {
  mainFindings:
    "基于2017年中国家庭金融调查数据，本文发现农村电商发展能够显著提升农户收入。对相关机制的分析表明，电商发展能够提升创业水平、增加非农就业以及提高土地流转的概率。此外，对于不同人力资本、物质资本和社会关系的农户，电商发展的作用并不存在显著差异，这意味着电商发展具有较好的包容性。",
  academicContribution:
    "电子商务发展不仅可能提升电商经营户的收入，也可能对非电商经营户产生溢出效应，进而提升总体收入水平。基于2017年中国家庭金融调查数据，本文发现农村电商发展能够显著提升农户收入。",
  innovations:
    "本文围绕创业、非农就业和土地流转三个角度，探讨农村电商发展促进农户增收的可能解释。",
  researchGaps:
    "首先，采用电商交易数据衡量数字经济存在一定缺陷。一方面，除了电子商务，数字经济还包含因信息通信技术(ICT)产生的商业模式，如平台经济、共享经济、数字服务等。另一方面，不同地区的农村淘宝(天猫)电商交易数据有可能反映了阿里业务推广程度。",
  futureDirections:
    "农村电商的发展是否会加大农村内部农户之间的收入差距？电商发展对本村非电商经营户以及周围村庄的溢出效应有多大？这需要基于更翔实的数据进行研究。",
};

const fieldLabel = {
  abstract: "摘要",
  mainFindings: "研究结果",
  academicContribution: "学术贡献",
  innovations: "学术创新",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
  limitations: "局限性",
  relevanceToUser: "相关性",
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
    label: fieldLabel[field] || field,
    suggestion,
    suggestionConfidence: 0.86,
    diagnostic: "基于原文摘要、机制分析和结论段重新生成的学术判断，不再使用碎片句替代总结。",
    sourceSection: field === "researchGaps" || field === "futureDirections" ? "结论/局限性" : "摘要/机制分析",
    sourceText: sourceEvidence[field] || sourceEvidence.mainFindings,
    confidence: 0.82,
    evidenceConfidence: 0.8,
    quality: "可复核",
    evidenceQuality: "来自本文原文，可在阅读页继续核对页码和上下文。",
    plainExplanation: suggestion,
    writingUse: field === "academicContribution" || field === "innovations" ? "创新点/贡献比较" : field === "researchGaps" ? "研究空白" : "文献综述",
    suggestionType: "evidence_backed_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "保存并检查后，可进入综述素材、知识网络和证据链继续使用。",
  };
}

async function upsertEvidenceExcerpt(tx, paper, content, writingUse) {
  const exists = await tx.excerpt.findFirst({ where: { paperId: paper.id, content }, select: { id: true } });
  if (exists) return;
  await tx.excerpt.create({
    data: {
      userId: paper.userId,
      workspaceId: paper.workspaceId,
      paperId: paper.id,
      content,
      sourceSection: "摘要/结论",
      comment: "用于支撑 AI 精读卡片的候选原文证据，正式写作前仍需核对页码。",
      note: "候选证据，待人工核对页码。",
      tagText: "数字经济;农村电商;农户增收;待核页码",
      tags: "数字经济;农村电商;农户增收;待核页码",
      writingUse,
      isKeySentence: true,
    },
  });
}

async function main() {
  const paper = await prisma.paper.findUnique({
    where: { id: DIGITAL_ECONOMY_PAPER_ID },
    include: { keyInfoExtractions: { where: { status: { in: ["confirmed", "pending", "needs_review"] } }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!paper) {
    console.log(JSON.stringify({ found: false, id: DIGITAL_ECONOMY_PAPER_ID }, null, 2));
    return;
  }

  const latest = paper.keyInfoExtractions[0];
  const payload = parseJson(latest?.resultJson);
  payload.sources ||= {};
  for (const [field, value] of Object.entries(digitalEconomyPatch)) {
    payload[field] = value;
    payload.sources[field] = buildSource(field, value);
  }

  const changes = {
    id: paper.id,
    title: paper.title,
    fields: Object.keys(digitalEconomyPatch),
  };

  if (shouldFix) {
    await prisma.$transaction(async (tx) => {
      await tx.paper.update({ where: { id: paper.id }, data: digitalEconomyPatch });
      if (latest) {
        await confirmKeyInfoVersionInTransaction(tx, {
          userId: paper.userId,
          paperId: paper.id,
          extractionId: latest.id,
          resultJson: JSON.stringify(payload),
        });
      }
      await upsertEvidenceExcerpt(tx, paper, sourceEvidence.mainFindings, "研究结论比较");
      await upsertEvidenceExcerpt(tx, paper, sourceEvidence.academicContribution, "创新点/贡献比较");
      await upsertEvidenceExcerpt(tx, paper, sourceEvidence.researchGaps, "研究空白");
    });
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "dry-run", changes }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
