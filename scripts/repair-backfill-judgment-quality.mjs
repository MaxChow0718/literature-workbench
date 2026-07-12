import { PrismaClient } from "@prisma/client";
import { replaceOpenKeyInfoDraft } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const replacements = {
  cmpv0t4ne016fud5kt8yw0a4z: {
    mainFindings:
      "本文主要判断是：在共担风险情境下，农民风险厌恶程度整体下降，且性别、社会资本和财富水平会影响风险共担偏好。",
  },
  cmpv0tsz601tcud5k5dmapr6v: {
    mainFindings:
      "本文主要判断是：城乡之间、农业与非农部门之间的要素错配会抑制农民增收，破除劳动力流动障碍、降低土地重配成本和畅通要素流入渠道是增收的关键。",
  },
  cmpv0ul8302giud5kbp2x7zna: {
    mainFindings:
      "本文主要判断是：党的十八大以来农民收入持续增长，但新时期增收仍面临结构性压力，需要通过产业、就业、财产性收入和政策支持等多路径协同推进。",
  },
  cmq08iq0r010vudawnwm65vpx: {
    mainArguments:
      "作者的核心观点可概括为：社会化服务创新是完善现代农业经营体系的重要抓手，需要围绕小农户服务、组织协同和制度供给提升农业经营体系效率。",
  },
  cmq08j5lu01c2udawvo6ztxki: {
    mainArguments:
      "作者的核心观点可概括为：农机作业服务市场的转型不是单纯技术替代，而是由外包交易成本、补贴政策和市场竞争共同推动的供需结构重组。",
    mainFindings:
      "本文主要判断是：外包交易成本、农机购置补贴和服务市场竞争共同推动农机作业服务需求与供给结构调整，是市场转型的重要机制。",
  },
  cmq096rgu06suudaw8s7jgpc8: {
    mainFindings:
      "本文主要判断是：农户对种苗供给和农产品销售等服务需求最迫切，而对农产品加工、农机和农业基础设施服务的优先度相对较低。",
  },
  cmq09ite307caudawfmo5c91q: {
    mainFindings:
      "本文主要判断是：农机社会化服务生态系统需要通过制度环境与制度安排协同降低交易成本、推动资源共享和价值共创。",
  },
  cmq09m6ne09lnudawc60ciz2r: {
    mainArguments:
      "作者的核心观点可概括为：农业社会化服务业是现代农业发展的重要支撑，需要通过组织化、专业化和市场化服务提升农业生产经营效率。",
  },
  cmq0a4lg70a5sudaw8amydxk4: {
    mainArguments:
      "作者的核心观点可概括为：农业生产托管可以通过不同组织模式实现服务规模经营，关键在于匹配地方资源禀赋、主体能力和农户需求。",
    mainFindings:
      "本文主要判断是：兰西县农业生产托管存在多种模式，不同模式在组织方式、运行问题和完善路径上存在差异，为生产托管推广提供了案例启示。",
  },
  cmq0a52bf0alcudaw2g0cv8jd: {
    mainFindings:
      "本文主要判断是：农机社会化服务要真正服务好小农户，需要围绕小农户需求优化服务供给方式，并把小农户更稳定地连接到现代农业体系中。",
  },
  cmq0a68at0bh7udaw6niyd163: {
    mainFindings:
      "本文主要判断是：不同农业生产托管服务主体在组织能力、资源整合和运行约束上存在差异，比较这些差异有助于提炼托管服务发展的经验启示。",
  },
  cmq0ag4ug0ddbudawzmxojiwf: {
    mainFindings:
      "本文主要判断是：数字农业运营管理需要从关键问题识别、理论方法构建和示范工程应用三个层面推进，以提升农业数字化治理和运营效率。",
  },
  cmq0ardcl0h8vudawsjhlzl2c: {
    mainFindings:
      "本文主要判断是：我国农业社会化服务发展具有阶段性和地区差异，国际经验可为服务主体培育、政策支持和服务体系完善提供镜鉴。",
  },
  cmq0aszsa0iixudaw54322bk9: {
    mainFindings:
      "本文主要判断是：智慧农业体现为信息感知数字化、管理决策科学化、装备控制智能化、要素投入精准化和信息服务个性化，需要配套路径和政策推动落地。",
  },
  cmq0av6om0k3kudawr1ungsmi: {
    mainArguments:
      "作者的核心观点可概括为：植保无人机社会化服务是智慧农业落地的重要场景，其发展需要解决服务组织、技术适配、监管和商业模式问题。",
  },
  cmq0axbwt0lesudaw5qftdosg: {
    mainFindings:
      "本文主要判断是：中国农业社会化服务体系是在小农户长期存在与现代农业转型并行背景下逐步形成的，后续趋势是从政策推动走向体系化和协同化发展。",
  },
  cmq0bjzc20tqwudawvvkysz6m: {
    mainFindings:
      "本文主要判断是：农村低收入户仍存在数字技术接入差距，但数字鸿沟相较传统资源差距更小，并且在年轻群体中呈现收缩趋势。",
  },
  cmq0bl0gj0ufaudawgyo3yghq: {
    mainArguments:
      "作者的核心观点可概括为：数字技术为农业农村发展提供新机遇，但也带来基础设施、数字能力和治理适配挑战，需要形成系统推进思路。",
  },
};

const fieldLabels = {
  mainArguments: "主要观点",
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
    label: fieldLabels[field] || field,
    suggestion: value,
    suggestionConfidence: 0.82,
    diagnostic: "已将原文句子压缩为学术判断：正式字段是概括，原文证据单独保留，避免把截图式原文当作 AI 总结。",
    sourceSection: payload.sources[field]?.sourceSection || "摘要/正文候选证据",
    sourceText: evidence,
    confidence: 0.78,
    evidenceConfidence: 0.78,
    quality: "可复核",
    evidenceQuality: "候选原文证据，正式写作前需核对页码和语境。",
    reason: "修复直接贴原文或跨主题回填的问题。",
    plainExplanation: value.replace(/^作者的核心观点可概括为：|^本文主要判断是：|^本文主要结论是：/, ""),
    writingUse: field === "mainArguments" ? "文献综述" : "研究结论比较",
    suggestionType: "evidence_backed_judgment",
    reviewStatus: "ready_for_review",
    nextAction: "打开阅读页核对原文证据，确认后写入矩阵、证据链或知识网络。",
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
