import { PrismaClient } from "@prisma/client";
import { replaceOpenKeyInfoDraft } from "../src/lib/key-info-lifecycle.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

const fields = [
  "mainArguments",
  "secondaryArguments",
  "mainFindings",
  "academicContribution",
  "innovations",
  "limitations",
  "researchGaps",
  "futureDirections",
];

const templatePatterns = [
  /农机社会化服务能够通过降低交易成本、改善要素配置和增强服务可得性提升农业经营绩效/,
  /农业社会化服务通过专业化服务供给、组织协同和要素配置改善/,
  /文章把农业社会化服务模式放到交易成本治理框架中/,
  /农民增收受产业机会、就业选择、要素配置和公共服务共同影响/,
  /市场结构与政策配套/,
  /组织化服务如何影响小农户服务获得、资源协调和市场参与/,
];

const fieldLabels = {
  mainArguments: "主要观点",
  secondaryArguments: "次要观点",
  mainFindings: "主要结论",
  academicContribution: "学术贡献",
  innovations: "创新点",
  limitations: "局限性",
  researchGaps: "研究空白",
  futureDirections: "发展方向",
};

function clean(value, max = 2000) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function parseJson(value) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function isPolluted(value) {
  const text = clean(value);
  return templatePatterns.some((pattern) => pattern.test(text));
}

function safeReplacement(field) {
  if (field === "mainFindings") {
    return "待确认：尚未从原文中定位可直接写入综述的稳定结论。请在阅读页核对摘要、结果、讨论或结论段后再采用。";
  }
  if (field === "mainArguments" || field === "secondaryArguments") {
    return "待确认：尚未形成可追溯的观点判断。请先保存原文证据句，或重新生成 AI 精读后再采用。";
  }
  if (field === "academicContribution" || field === "innovations") {
    return "待确认：尚未定位到有原文证据支撑的学术贡献或创新点。";
  }
  if (field === "limitations") {
    return "待确认：尚未定位到有原文证据支撑的局限性。";
  }
  if (field === "researchGaps") {
    return "待确认：尚未定位到可支撑研究空白判断的原文证据。";
  }
  if (field === "futureDirections") {
    return "待确认：尚未定位到可支撑未来方向判断的原文证据。";
  }
  return "待确认：该字段需要回到原文核对后再采用。";
}

function sourceReplacement(field, previous) {
  const label = fieldLabels[field] || field;
  return {
    field,
    label,
    suggestion: safeReplacement(field),
    suggestionConfidence: 0.18,
    diagnostic: `检测到模板化判断，已从正式字段降级。原内容可能来自跨文献套用，不再进入矩阵、证据链或综述草稿。`,
    sourceSection: "待复核",
    sourceText: clean(previous, 420),
    confidence: 0.18,
    evidenceConfidence: 0.18,
    quality: "需补证据",
    evidenceQuality: "没有找到足够稳固的原文依据。",
    reason: `需要重新精读原文后再确认“${label}”。`,
    plainExplanation: `这个字段目前不能直接使用。下一步请在阅读页定位原文证据，再让 AI 概括成学术判断。`,
    writingUse: "待定",
    suggestionType: "needs_source_review",
    reviewStatus: "needs_evidence",
    nextAction: "打开阅读页，核对摘要、引言、方法、结果、讨论或结论段；保存原文证据后再采用。",
  };
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      userId: true,
      workspaceId: true,
      title: true,
      keyInfoExtractions: {
        where: { status: { in: ["confirmed", "pending", "needs_review"] } },
        orderBy: { createdAt: "desc" },
        take: 2,
        select: { id: true, resultJson: true, status: true },
      },
      ...Object.fromEntries(fields.map((field) => [field, true])),
    },
  });

  const changes = [];
  for (const paper of papers) {
    const paperUpdates = {};
    const extraction = paper.keyInfoExtractions.find((item) => item.status === "pending" || item.status === "needs_review") ?? paper.keyInfoExtractions.find((item) => item.status === "confirmed");
    const payload = parseJson(extraction?.resultJson);
    let payloadChanged = false;

    for (const field of fields) {
      const current = clean(paper[field]);
      const payloadValue = clean(payload?.[field]);
      const polluted = isPolluted(current) || isPolluted(payloadValue);
      if (!polluted) continue;

      const previous = current || payloadValue;
      const replacement = safeReplacement(field);
      paperUpdates[field] = replacement;
      payload[field] = replacement;
      payload.sources = payload.sources || {};
      payload.sources[field] = sourceReplacement(field, previous);
      payloadChanged = true;
      changes.push({
        paperId: paper.id,
        title: paper.title,
        field,
        previous: previous.slice(0, 180),
        replacement,
      });
    }

    if (shouldFix && payloadChanged) {
      await replaceOpenKeyInfoDraft(prisma, {
        userId: paper.userId,
        workspaceId: paper.workspaceId,
        paperId: paper.id,
        resultJson: JSON.stringify(payload),
        status: "needs_review",
        supersedeConfirmed: true,
        mutate: Object.keys(paperUpdates).length ? (tx) => tx.paper.update({ where: { id: paper.id }, data: paperUpdates }) : undefined,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        changeCount: changes.length,
        papers: new Set(changes.map((item) => item.paperId)).size,
        examples: changes.slice(0, 20),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
