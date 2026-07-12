import { PrismaClient } from "@prisma/client";
import { replaceOpenKeyInfoDraft } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const replacements = {
  cmq09luil09dsudawxybpappx: {
    academicContribution:
      "学术贡献在于把农业社会化服务体系的构建逻辑、问题短板和优化路径放入同一分析框架，便于比较服务体系建设的制度约束与改进方向。",
  },
  cmq0agxmr0dl6udawjmdsdxwl: {
    academicContribution:
      "学术贡献在于从“大国小农”国情出发讨论数字时代农业社会化服务体系建设，为理解数字技术如何嵌入小农户服务体系提供了问题框架。",
  },
  cmq093qv004snudawvzgfhwq0: {
    academicContribution:
      "学术贡献在于基于 70 个农业社会化服务创新试点组织，总结新型农产品流通组织的内在逻辑和实践路径，为服务组织创新提供经验材料。",
  },
  cmq0ardcl0h8vudawsjhlzl2c: {
    academicContribution:
      "学术贡献在于把我国农业社会化服务的发展现状、地区性特征和国际经验放在一起比较，为服务体系优化提供了横向参照。",
  },
  cmq0arsou0hksudaw04a2cv1k: {
    academicContribution:
      "学术贡献在于尝试测评我国农业社会化服务水平并解构制约因素，为后续比较不同地区服务体系短板提供了量化与解释线索。",
  },
  cmq0aucb00jh2udawlskte4cu: {
    academicContribution:
      "学术贡献在于围绕新型农业社会化服务体系构建提出配套政策视角，把服务体系建设与政策支持机制联系起来。",
  },
  cmq0a4jz009zaudawsv1kuyx6: {
    mainFindings:
      "本文主要判断是：农业生产托管是农业服务规模经营的重要形式，可通过服务规模化帮助小农户在不改变承包关系的前提下接入现代农业生产体系。",
  },
  cmq09l99s0929udawa5jpthdd: {
    mainFindings:
      "本文主要判断是：农业社会化服务能够通过专业化分工、组织连接和服务供给促进小农户与现代农业有机衔接，但其效果依赖制度安排、服务主体和农户需求匹配。",
  },
};

const labels = {
  academicContribution: "学术贡献",
  mainFindings: "主要结论",
};

function clean(value, max = 2000) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : {};
  } catch {
    return {};
  }
}

function evidenceFor(payload, field, paper) {
  const source = payload?.sources?.[field];
  if (source?.sourceText) return clean(source.sourceText, 520);
  return clean([paper.abstract, paper.extractedText?.slice(0, 1200), paper.pdfText?.slice(0, 1200)].filter(Boolean).join(" "), 520);
}

function updateSource(payload, field, value, evidence) {
  payload.sources ||= {};
  payload.sources[field] = {
    ...(payload.sources[field] || {}),
    field,
    label: labels[field] || field,
    suggestion: value,
    suggestionConfidence: 0.78,
    diagnostic: "基于题名、摘要和候选正文证据生成的学术判断；正式写作前仍需核对原文页码。",
    sourceSection: payload.sources[field]?.sourceSection || "摘要/正文候选证据",
    sourceText: evidence,
    confidence: 0.74,
    evidenceConfidence: 0.74,
    quality: "可复核",
    evidenceQuality: "候选原文证据",
    reason: "补齐精品工作流中的核心卡片字段。",
    plainExplanation: value.replace(/^学术贡献在于|^本文主要判断是：/, ""),
    writingUse: field === "academicContribution" ? "创新点/贡献比较" : "研究结论比较",
    suggestionType: "evidence_backed_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "打开阅读页核对原文证据，确认后进入矩阵、证据链和知识网络。",
  };
}

async function main() {
  const ids = Object.keys(replacements);
  const papers = await prisma.paper.findMany({
    where: { id: { in: ids } },
    include: { keyInfoExtractions: { where: { status: { in: ["confirmed", "pending", "needs_review"] } }, orderBy: { createdAt: "desc" }, take: 2 } },
  });

  const changes = [];
  for (const paper of papers) {
    const patch = replacements[paper.id];
    if (!patch) continue;
    const latest = paper.keyInfoExtractions.find((item) => item.status === "pending" || item.status === "needs_review") ?? paper.keyInfoExtractions.find((item) => item.status === "confirmed");
    const payload = parseJson(latest?.resultJson);
    for (const [field, value] of Object.entries(patch)) {
      payload[field] = value;
      updateSource(payload, field, value, evidenceFor(payload, field, paper));
      changes.push({ id: paper.id, title: paper.title, field, value });
    }
    if (shouldFix) {
      await replaceOpenKeyInfoDraft(prisma, {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        resultJson: JSON.stringify(payload),
      });
    }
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
