import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const fixes = [
  {
    match: (paper) => /农业职业经理人|职业经理人|农业经营质量/.test([paper.title, paper.abstract, paper.keywords].filter(Boolean).join(" ")),
    data: {
      researchTopic: "农业职业经理人制度与农业经营质量",
      researchObject: "农业职业经理人制度；新型农业经营主体",
      researchMethod: "文献研究；案例分析；规范分析",
      coreVariables: "不适用：这篇文章以制度、路径和案例分析为主，不以变量模型为核心。",
      mainArguments: "作者的核心观点是：农业职业经理人制度有助于提升农业经营质量，但制度有效运行依赖人才培养、信任关系、利益分配和监管机制的同步完善。",
      mainFindings: "本文主要结论是：农业职业经理人制度在提升生产效率、优化农产品质量安全和促进产业融合发展方面具有积极作用，但仍受人才匮乏、信任与利益分配难题、制度监管缺陷等因素制约。",
      researchGaps: "研究空白在于：不同地区、不同经营主体中农业职业经理人制度实施效果的比较证据仍不足，尤其缺少对人才培养、激励约束和监管机制如何影响经营质量的连续跟踪。",
      futureDirections: "后续可围绕农业职业经理人培养体系、利益分配机制、监管制度和经营质量绩效评估开展案例比较或实证检验。",
      relevanceToUser: "这篇文献可作为研究农业现代化经营主体、农业经营管理人才供给和乡村振兴治理机制的制度背景材料。",
    },
  },
];

const sourceTextByField = {
  mainArguments:
    "我国农业向现代化转型过程中,新型农业经营主体面临经营管理人才短缺难题。本研究深入剖析农业职业经理人制度对农业经营质量的影响。",
  mainFindings:
    "该制度在提升生产效率、优化农产品质量安全、促进产业融合发展等方面展现出显著成效,然而,仍面临人才匮乏、信任与利益分配难题、制度监管缺陷等问题。",
  researchTopic:
    "本研究深入剖析农业职业经理人制度对农业经营质量的影响,采用文献研究和案例分析等研究方法。",
  researchMethods:
    "本研究深入剖析农业职业经理人制度对农业经营质量的影响,采用文献研究和案例分析等研究方法。",
  researchGaps:
    "然而,仍面临人才匮乏、信任与利益分配难题、制度监管缺陷等问题。",
  futureDirections:
    "为此,建议加强人才培养引进、完善信任与利益分配机制、健全制度并强化监管,以推动农业高质量发展,赋能乡村全面振兴。",
};

const candidateExcerpts = [
  {
    content:
      "该制度在提升生产效率、优化农产品质量安全、促进产业融合发展等方面展现出显著成效,然而,仍面临人才匮乏、信任与利益分配难题、制度监管缺陷等问题。",
    writingUse: "研究结论比较",
    sourceSection: "摘要",
  },
  {
    content:
      "为此,建议加强人才培养引进、完善信任与利益分配机制、健全制度并强化监管,以推动农业高质量发展,赋能乡村全面振兴。",
    writingUse: "未来方向",
    sourceSection: "摘要/建议",
  },
];

const labelByField = {
  researchTopic: "研究方向",
  researchObject: "研究对象",
  researchMethods: "研究方法",
  coreVariables: "核心变量",
  mainArguments: "主要观点",
  mainFindings: "主要结论",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
  relevanceToUser: "相关性",
};

const extractionFieldByPaperField = {
  researchTopic: "researchTopic",
  researchObject: "researchObject",
  researchMethod: "researchMethods",
  coreVariables: "coreVariables",
  mainArguments: "mainArguments",
  mainFindings: "mainFindings",
  researchGaps: "researchGaps",
  futureDirections: "futureDirections",
  relevanceToUser: "relevanceToUser",
};

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function buildSource(field, suggestion) {
  const sourceText = sourceTextByField[field] || sourceTextByField.mainArguments;
  return {
    field,
    label: labelByField[field] || field,
    suggestion,
    suggestionConfidence: 0.78,
    sourceText,
    sourceSection: "摘要/研究目的",
    confidence: 0.78,
    evidenceConfidence: 0.72,
    quality: "可复核，需人工确认",
    evidenceQuality: "基于摘要和研究目的的候选证据，正式写作前需核对页码。",
    reason: "修复领域错配：该文主题是农业职业经理人制度，不应套用数字农业模板。",
    plainExplanation: `简单说：${suggestion}`,
    writingUse: field === "mainFindings" ? "研究结论比较" : field === "researchGaps" ? "研究空白" : "文献综述",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "回到 PDF 摘要或结论段核对语境和页码；确认后可进入矩阵、证据链和知识网络。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: {
      keyInfoExtractions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });

  const changes = [];
  for (const paper of papers) {
    const fix = fixes.find((item) => item.match(paper));
    if (!fix) continue;

    const latest = paper.keyInfoExtractions[0];
    const payload = parseJson(latest?.resultJson);
    payload.sources ||= {};

    for (const [paperField, value] of Object.entries(fix.data)) {
      const extractionField = extractionFieldByPaperField[paperField];
      if (!extractionField) continue;
      payload[extractionField] = value;
      payload.sources[extractionField] = buildSource(extractionField, value);
    }

    if (shouldFix) {
      await prisma.$transaction(async (tx) => {
        await tx.paper.update({ where: { id: paper.id }, data: fix.data });
        if (latest) {
          await tx.keyInfoExtraction.update({
            where: { id: latest.id },
            data: { resultJson: JSON.stringify(payload) },
          });
        }
        for (const excerpt of candidateExcerpts) {
          const exists = await tx.excerpt.findFirst({
            where: {
              paperId: paper.id,
              content: excerpt.content,
            },
            select: { id: true },
          });
          if (!exists) {
            await tx.excerpt.create({
              data: {
                userId: paper.userId,
                workspaceId: paper.workspaceId,
                paperId: paper.id,
                content: excerpt.content,
                sourceSection: excerpt.sourceSection,
                comment: "领域错配修复后补充的候选证据。请回到 PDF 摘要或正文核对页码后再转入正式证据链。",
                note: "候选证据，待人工确认页码和语境。",
                tagText: "AI候选证据;待确认;领域修复",
                tags: "AI候选证据;待确认;领域修复",
                writingUse: excerpt.writingUse,
                isKeySentence: true,
              },
            });
          }
        }
      });
    }

    changes.push({
      id: paper.id,
      title: paper.title,
      fields: Object.keys(fix.data),
      mainArguments: fix.data.mainArguments,
      mainFindings: fix.data.mainFindings,
    });
  }

  console.log(JSON.stringify({ mode: shouldFix ? "fix" : "dry-run", changeCount: changes.length, changes }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
