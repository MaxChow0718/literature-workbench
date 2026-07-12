import { PrismaClient } from "@prisma/client";

process.env.DATABASE_URL ||= "file:C:/Users/38321/Documents/周世杰/literature-workbench/prisma/dev.db";

const prisma = new PrismaClient();

const patterns = [
  [/农业技术推广体系|农技推广体系|agricultural technology extension system/i, "农业技术推广体系", "topic", "来自文献主题中的农业技术推广体系线索。", 0.86],
  [/农业技术推广|agricultural extension/i, "农业技术推广", "concept", "文献反复出现农业技术推广相关概念。", 0.78],
  [/公共农业推广|public agricultural extension/i, "公共农业推广服务", "concept", "文献涉及公共农业推广服务供给。", 0.8],
  [/包容性公共农业推广|inclusive public agricultural extension/i, "包容性公共农业推广服务", "concept", "文献涉及包容性公共农业推广服务。", 0.84],
  [/农业社会化服务|农业生产社会化服务|农业生产托管/i, "农业社会化服务", "topic", "文献涉及小农户衔接现代农业的服务体系。", 0.86],
  [/数字乡村/i, "数字乡村", "topic", "文献围绕数字乡村发展展开。", 0.84],
  [/农民数字素养|digital literacy/i, "农民数字素养", "variable", "文献出现可作为核心变量的农民数字素养。", 0.84],
  [/农民增收|农民收入|farmer income|farmers.? income/i, "农民增收", "topic", "文献围绕农民收入增长问题展开。", 0.82],
  [/乡村振兴/i, "乡村振兴", "topic", "文献与乡村振兴战略相关。", 0.78],
  [/农业现代化/i, "农业现代化", "topic", "文献涉及农业现代化过程。", 0.78],
  [/高素质农民|新农人/i, "高素质农民培育", "topic", "文献讨论高素质农民或新农人培育。", 0.78],
  [/新质生产力/i, "新质生产力", "concept", "文献涉及新质生产力概念。", 0.74],
  [/高铁开通|high-speed rail/i, "高铁开通", "topic", "文献以高铁开通作为研究情境或政策冲击。", 0.78],
  [/风险偏好|共担风险|risk preference|risk sharing/i, "农民风险偏好", "variable", "文献涉及农民风险偏好或风险共担。", 0.8],
  [/数字经济|digital economy/i, "数字经济", "topic", "文献涉及数字经济对经济社会过程的影响。", 0.82],
  [/知识溢出|knowledge spillover/i, "知识溢出", "concept", "文献涉及知识溢出机制。", 0.84],
  [/知识传播|knowledge diffusion/i, "知识传播机制", "concept", "文献涉及知识传播或扩散机制。", 0.78],
  [/rural innovation|农村创新|乡村创新/i, "农村创新", "topic", "文献涉及农村创新或乡村创新。", 0.78],
  [/人工智能|artificial intelligence/i, "人工智能", "topic", "文献涉及人工智能对生产关系或劳动关系的影响。", 0.78],
  [/劳动关系|labor relations?/i, "劳动关系转型", "topic", "文献讨论劳动关系变化。", 0.78],
  [/交易成本|transaction cost/i, "交易成本理论", "theory", "文献涉及交易成本理论或交易成本解释。", 0.84],
  [/空间溢出|spatial spillover/i, "空间溢出理论", "theory", "文献涉及空间溢出机制。", 0.82],
  [/资源基础|resource[-\s]?based/i, "资源基础理论", "theory", "文献涉及资源基础理论。", 0.78],
  [/创新扩散|innovation diffusion/i, "创新扩散理论", "theory", "文献涉及创新扩散理论。", 0.78],
  [/固定效应|fixed effects?/i, "固定效应模型", "method", "文献使用或讨论固定效应模型。", 0.76],
  [/双重差分|\bDID\b|difference[-\s]?in[-\s]?differences/i, "双重差分 DID", "method", "文献使用或讨论双重差分方法。", 0.78],
  [/面板数据|panel data/i, "面板数据分析", "method", "文献使用面板数据。", 0.74],
  [/结构方程|SEM|structural equation/i, "结构方程模型", "method", "文献使用结构方程模型。", 0.76],
  [/\bDEA\b|数据包络|data envelopment/i, "DEA 效率分析", "method", "文献使用 DEA 效率分析。", 0.76],
];

const badPatterns = [
  /大学|学院|研究所|研究中心|实验室|作者简介|基金项目/,
  /学报|电子政务|经济纵横|Study\s*&\s*Exploration|Global Food Security|Journal\s+homepage|ScienceDirect/i,
  /第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.?\s*\d+|No\.?\s*\d+|ISSN|CN\s*\d+/i,
  /摘要|关键词|中图分类号|文献标识码|文章编号|参考文献|References|Abstract|Keywords/i,
  /指标分组|指标体系|变量与数据|未识别|待识别|文本质量不足/,
  /^(指标|变量|方法|理论|研究主题)$/i,
  /Sample Literature Workbench Paper|Digital Economy and Knowledge Spillover in Rural Innovation/i,
];

function normalize(value = "") {
  return String(value)
    .replace(/\s+/g, " ")
    .replace(/^[\d\s.,;:：()[\]【】]+/, "")
    .replace(/[\s.,;:：()[\]【】]+$/, "")
    .trim();
}

function isBadTitle(value) {
  const title = normalize(value);
  if (!title || title.length < 2 || title.length > 60) return true;
  if (badPatterns.some((pattern) => pattern.test(title))) return true;
  if (/(?:[A-Za-z]\s+){3,}[A-Za-z]/.test(title)) return true;
  const compact = title.replace(/\s/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return digits / Math.max(compact.length, 1) > 0.24 || letters < 2;
}

function candidatesForPaper(paper) {
  const text = [
    paper.title,
    paper.keywords,
    paper.abstract,
    paper.researchTopic,
    paper.researchMethod,
    paper.theoreticalBases,
    paper.coreVariables,
    paper.pdfText,
    paper.extractedText,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 12000);
  const map = new Map();
  for (const [pattern, title, type, reason, confidence] of patterns) {
    if (pattern.test(text) && !isBadTitle(title)) map.set(`${type}:${title}`, { title, type, reason, confidence });
  }
  return [...map.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 8);
}

async function main() {
  const allNodes = await prisma.knowledgeNode.findMany({
    select: { id: true, title: true, type: true, aiSuggested: true, confirmedByUser: true },
  });
  const junk = allNodes.filter((node) => node.aiSuggested && !node.confirmedByUser && isBadTitle(node.title));
  for (const node of junk) await prisma.knowledgeNode.delete({ where: { id: node.id } });

  await prisma.knowledgeNode.updateMany({
    where: { title: "数字经济" },
    data: { type: "topic", description: "文献涉及数字经济对经济社会过程的影响。" },
  });
  await prisma.knowledgeNode.updateMany({
    where: { title: "知识溢出理论" },
    data: { title: "知识溢出", type: "concept", description: "文献涉及知识溢出机制。" },
  });
  await prisma.knowledgeNode.updateMany({
    where: { title: "空间溢出" },
    data: { title: "空间溢出理论", type: "theory", description: "文献涉及空间溢出机制。" },
  });

  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      userId: true,
      workspaceId: true,
      title: true,
      keywords: true,
      abstract: true,
      researchTopic: true,
      researchMethod: true,
      theoreticalBases: true,
      coreVariables: true,
      pdfText: true,
      extractedText: true,
    },
  });

  const touched = new Set();
  let created = 0;
  let linked = 0;
  for (const paper of papers) {
    for (const candidate of candidatesForPaper(paper)) {
      let node = await prisma.knowledgeNode.findFirst({
        where: { userId: paper.userId, type: candidate.type, title: candidate.title },
      });
      if (!node) {
        node = await prisma.knowledgeNode.create({
          data: {
            userId: paper.userId,
            workspaceId: paper.workspaceId,
            title: candidate.title,
            type: candidate.type,
            description: candidate.reason,
            status: "suggested",
            aiSuggested: true,
            confirmedByUser: false,
            lastLitAt: new Date(),
          },
        });
        created += 1;
      } else if (!node.description) {
        await prisma.knowledgeNode.update({ where: { id: node.id }, data: { description: candidate.reason } });
      }

      await prisma.paperKnowledgeNode.upsert({
        where: { paperId_nodeId: { paperId: paper.id, nodeId: node.id } },
        update: { relationType: "supports", note: candidate.reason },
        create: { paperId: paper.id, nodeId: node.id, relationType: "supports", note: candidate.reason },
      });
      linked += 1;
      touched.add(node.id);
    }
  }

  for (const id of touched) {
    const [paperCount, evidenceCount] = await Promise.all([
      prisma.paperKnowledgeNode.count({ where: { nodeId: id } }),
      prisma.excerptKnowledgeNode.count({ where: { nodeId: id } }),
    ]);
    await prisma.knowledgeNode.update({
      where: { id },
      data: {
        paperCount,
        evidenceCount,
        status: paperCount >= 3 ? "frequent" : paperCount >= 1 ? "appeared" : "draft",
        lastLitAt: new Date(),
      },
    });
  }

  console.log(JSON.stringify({ deletedJunk: junk.length, created, linked, touched: touched.size }, null, 2));
}

main().finally(() => prisma.$disconnect());
