import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function writingUseFor(type, title) {
  if (type === "theory" || /理论|机制/.test(title)) return "理论基础/机制分析";
  if (type === "method" || /模型|DID|方法|分析/.test(title)) return "方法比较/识别策略";
  if (type === "variable" || /变量|指标|指数/.test(title)) return "变量设计/指标体系";
  if (type === "gap" || /空白|不足|方向/.test(title)) return "研究空白/未来方向";
  if (type === "finding" || /结论|效应|影响/.test(title)) return "研究结论比较";
  return "文献综述/引言";
}

function noteFor(node, edgeCount, writingUse) {
  const counts = `该节点已有 ${node.paperCount} 篇支撑文献、${node.evidenceCount} 条原文摘录和 ${edgeCount} 条网络关系`;
  if (node.paperCount >= 8 && node.evidenceCount >= 5 && edgeCount >= 5) {
    return `系统整理状态：${counts}，可作为“${writingUse}”的候选综述单元。正式写作前仍需回到阅读页核对代表性原文语境、页码和引用格式。`;
  }
  if (node.paperCount >= 3 && node.evidenceCount > 0) {
    return `系统整理状态：${counts}，已有跨文献线索和句级证据，但证据厚度尚未达到精品综述单元。下一步补代表性原文、反向证据和边界条件。`;
  }
  if (node.paperCount > 0) {
    return `系统整理状态：${counts}，目前仍是文献线索，不能直接写成领域共识。下一步先补原文摘录，再判断它与理论、方法或变量的关系。`;
  }
  return `系统整理状态：${counts}，尚无文献支撑，暂不进入核心网络。`;
}

async function main() {
  const nodes = await prisma.knowledgeNode.findMany({
    where: { confirmedByUser: true },
    include: { outgoingEdges: true, incomingEdges: true },
  });

  const eligible = nodes
    .map((node) => ({ node, edgeCount: node.outgoingEdges.length + node.incomingEdges.length }))
    .filter(({ node, edgeCount }) => node.paperCount >= 8 && node.evidenceCount >= 5 && edgeCount >= 5)
    .sort((a, b) => b.node.paperCount + b.node.evidenceCount + b.edgeCount - (a.node.paperCount + a.node.evidenceCount + a.edgeCount))
    .slice(0, 12);

  const eligibleIds = new Set(eligible.map(({ node }) => node.id));
  let refreshedSystemNotes = 0;
  for (const node of nodes) {
    const edgeCount = node.outgoingEdges.length + node.incomingEdges.length;
    const isEligible = eligibleIds.has(node.id);
    const writingUse = node.writingUse || writingUseFor(node.type, node.title);
    const refreshSystemNote = !node.userNote || /^系统整理状态：/.test(node.userNote);
    if (!isEligible && !refreshSystemNote) continue;
    await prisma.knowledgeNode.update({
      where: { id: node.id },
      data: {
        status: isEligible ? "completed" : node.status === "completed" ? (node.paperCount >= 3 ? "frequent" : "appeared") : node.status,
        writingUse,
        userNote: refreshSystemNote ? noteFor(node, edgeCount, writingUse) : node.userNote,
        lastLitAt: new Date(),
      },
    });
    if (refreshSystemNote) refreshedSystemNotes += 1;
  }

  console.log(
    JSON.stringify(
      {
        updated: eligible.length,
        refreshedSystemNotes,
        titles: eligible.map(({ node }) => node.title),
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
