import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const demoClaims = [
  {
    topic: "数字乡村与农民增收",
    title: "数字化能力提升为乡村振兴和农民增收提供新动能，但需关注数字鸿沟",
    statement: "数字素养、数字经济和数字乡村建设能够通过能力提升、产业链变革和新业态发展促进农民增收与乡村振兴，但数字不平等可能削弱其普惠效果。",
    explanation: "这条证据链由多篇文献共同支撑，适合作为数字乡村、农民增收和乡村振兴交叉综述中的上位观点。正式写作时应进一步比较不同文献的研究对象、方法和政策情境。",
    applicableSection: "文献综述",
    tags: "数字乡村,数字素养,数字经济,农民增收,乡村振兴,数字鸿沟,需核页码",
    evidence: [
      {
        paperContains: "数字素养与农户收入",
        text: "上述发现印证了数字素养提升有助于实现农户收入增长,但也揭示了农村数字经济发展过程中的不平等问题。",
        explanation: "该句说明数字素养与农户收入增长相关，同时提示数字不平等问题，是上位观点中的边界条件证据。",
      },
      {
        paperContains: "数字经济促进农村农民共同富裕",
        text: "数字经济的发展为农村带来了新的增长动力,可以通过变革农村产业链、提高农业生产效率、改善农民生活、促进农村新产业新业态新模式的发展等方式,推动农村农民共同富裕。",
        explanation: "该句提供了数字经济促进农村共同富裕的路径证据，可用于说明产业链变革和效率提升机制。",
      },
      {
        paperContains: "农民数字素养赋能乡村振兴",
        text: "在农民数字素养提升过程中存在数字赋能不足的情况,通过对制约因素进行分析总结,进而探索农民数字素养提升过程中赋能乡村振兴的有效途径。",
        explanation: "该句提示数字素养赋能乡村振兴仍存在制约因素，适合支撑政策路径和研究空白讨论。",
      },
    ],
  },
  {
    topic: "农民增收",
    title: "高铁开通可能通过区域连通性提升农民收入",
    statement: "县域或地市层面的高铁开通能够改善区域要素流动与市场连接，进而对农民收入形成促进作用。",
    explanation: "这条证据链适合放在交通基础设施、要素流动与农民增收关系的文献综述中。它只能作为候选机制，正式写作前仍需核对模型设定、样本范围和页码。",
    applicableSection: "文献综述",
    tags: "农民增收,交通基础设施,要素流动,需核页码",
    evidence: [
      {
        paperContains: "农民从高铁开通中受益了吗",
        text: "从地市角度来看,地市高铁开通( Cithsr )在5%水平上显著为正,说明地级市区域内某个县区开通高铁,能显著提高整个地级市区域内农民收入水平。",
        explanation: "该句提供了高铁开通与农民收入提升之间的实证证据，可用于说明交通基础设施改善区域连通性后可能带来增收效应。",
      },
    ],
  },
  {
    topic: "农业社会化服务",
    title: "农业社会化服务体系有助于小农户衔接现代农业",
    statement: "健全的农业社会化服务体系不仅是现代农业经营体系的重要组成部分，也承担着促进小农户与现代农业有机衔接的功能。",
    explanation: "这条证据链适合用于农业社会化服务的制度功能综述，后续可以继续补充不同地区、不同服务环节和不同主体的差异证据。",
    applicableSection: "理论机制",
    tags: "农业社会化服务,小农户,现代农业,经营体系,需核页码",
    evidence: [
      {
        paperContains: "中国农业社会化服务体系构建",
        text: "根据相关文件精神,健全的农业社会化服务体系成为构建新型农业经营体系的必要条件,并同时承担了促进小农户与现代农业发展有机衔接的重要“使命”。",
        explanation: "该句直接说明农业社会化服务体系的制度定位和小农户衔接功能，适合支撑理论机制部分。",
      },
      {
        paperContains: "新型农业社会化服务体系",
        text: "一些经营不善的服务主体就会自动退出该市场,而另一些服务主体为了提高竞争力,会利用分工机制主动进行专业化、规模化、特色化经营,提高服务效能和效率,从而增进农业服务需求者的福利。",
        explanation: "该句补充了服务主体竞争、专业化分工与服务效率提升之间的机制，可作为农业社会化服务市场化运行的证据。",
      },
    ],
  },
  {
    topic: "数字乡村",
    title: "农民数字素养提升既促进收入增长，也可能暴露数字不平等",
    statement: "数字素养提升有助于农户收入增长，但数字化能力差异也可能形成新的不平等问题。",
    explanation: "这条证据链可用于数字乡村和农民增收综述中的分化视角，提醒后续研究不能只讨论平均促进效应，还要关注数字鸿沟。",
    applicableSection: "文献综述",
    tags: "数字乡村,数字素养,农民增收,数字不平等,需核页码",
    evidence: [
      {
        paperContains: "数字素养与农户收入",
        text: "上述发现印证了数字素养提升有助于实现农户收入增长,但也揭示了农村数字经济发展过程中的不平等问题。",
        explanation: "该句同时包含促进效应和不平等问题，适合支撑数字乡村研究中的异质性或分化讨论。",
      },
    ],
  },
  {
    topic: "数字经济与共同富裕",
    title: "数字经济可通过产业链变革和效率提升促进农村共同富裕",
    statement: "数字经济为农村发展提供新增长动力，其作用路径包括产业链变革、农业生产效率提升、生活改善以及新产业新业态发展。",
    explanation: "这条证据链适合用于数字经济赋能乡村振兴或共同富裕的综述段落，后续应继续补充更严格的因果识别证据。",
    applicableSection: "文献综述",
    tags: "数字经济,共同富裕,产业链,农业效率,需核页码",
    evidence: [
      {
        paperContains: "数字经济促进农村农民共同富裕",
        text: "数字经济的发展为农村带来了新的增长动力,可以通过变革农村产业链、提高农业生产效率、改善农民生活、促进农村新产业新业态新模式的发展等方式,推动农村农民共同富裕。",
        explanation: "该句概括了数字经济促进农村共同富裕的多条机制路径，可作为综述中的路径型证据。",
      },
    ],
  },
  {
    topic: "气候变化与农业绿色全要素生产率",
    title: "气候变化会通过产出、投入和结构效应影响农业绿色全要素生产率",
    statement: "气候变化不仅直接影响农业绿色全要素生产率，还可能通过产出、投入和结构效应形成间接作用路径。",
    explanation: "这条证据链适合用于农业绿色发展、气候风险和生产率研究的理论机制部分，能够为后续变量设计和机制检验提供参考。",
    applicableSection: "理论机制",
    tags: "气候变化,农业绿色全要素生产率,机制检验,需核页码",
    evidence: [
      {
        paperContains: "The impact of climate change on China's agricultural green total factor productivity",
        text: "The mechanism test shows that climate change affects agricultural green total factor productivity through output, input, and structure effects.",
        explanation: "该句明确提出气候变化影响农业绿色全要素生产率的三条机制路径，可用于机制分析和变量设计。",
      },
      {
        paperContains: "The impact of climate change on China's agricultural green total factor productivity",
        text: "The results show that precipitation, temperature, and humidity significantly impact agricultural green total factor productivity.",
        explanation: "该句说明降水、温度、湿度等气候因子对农业绿色全要素生产率具有显著影响，可用于结果讨论。",
      },
    ],
  },
];

async function findPaper(titleContains) {
  return prisma.paper.findFirst({
    where: { title: { contains: titleContains } },
    select: { id: true, title: true },
  });
}

async function main() {
  const user = await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  if (!user) throw new Error("没有找到默认用户。");
  const workspace = await prisma.workspace.findFirst({ where: { ownerId: user.id }, orderBy: { createdAt: "asc" } });
  const createdOrUpdated = [];

  for (const item of demoClaims) {
    const existing = await prisma.claim.findFirst({
      where: { userId: user.id, title: item.title },
      include: { evidenceLinks: true, evidences: true },
    });
    const claim =
      existing ||
      (await prisma.claim.create({
        data: {
          userId: user.id,
          workspaceId: workspace?.id || null,
          topic: item.topic,
          title: item.title,
          statement: item.statement,
          explanation: item.explanation,
          applicableSection: item.applicableSection,
          tags: item.tags,
        },
      }));

    for (const evidence of item.evidence) {
      const paper = await findPaper(evidence.paperContains);
      if (!paper) continue;
      const exists = await prisma.evidenceLink.findFirst({
        where: {
          claimId: claim.id,
          paperId: paper.id,
          originalText: evidence.text,
        },
      });
      if (exists) continue;
      await prisma.evidenceLink.create({
        data: {
          claimId: claim.id,
          paperId: paper.id,
          originalText: evidence.text,
          chineseExplanation: evidence.explanation,
          paperPosition: item.applicableSection,
          relevanceNote: `示范证据链：来自《${paper.title}》。正式写作前请核对原文页码、语境和引用格式。`,
        },
      });
      await prisma.evidence.create({
        data: {
          claimId: claim.id,
          paperId: paper.id,
          userId: user.id,
          workspaceId: workspace?.id || null,
          originalText: evidence.text,
          explanationZh: evidence.explanation,
          writingUse: item.applicableSection,
          credibilityNote: "示范证据链已保留来源文献；正式写作前仍需核对原文页码和上下文。",
          tags: item.tags,
          relationToTopic: item.statement,
        },
      });
    }

    createdOrUpdated.push(item.title);
  }

  await prisma.aiSuggestion.updateMany({
    where: { type: "evidence_claim", status: "pending", content: { contains: "无需核对页码" } },
    data: { status: "dismissed" },
  });

  console.log(JSON.stringify({ claims: createdOrUpdated.length, titles: createdOrUpdated }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
