import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCompactReviewGapPresentation,
  buildEvidenceBoundHypotheses,
  buildReviewCorpusBoundary,
  buildReviewGapTitle,
  classifyReviewCluster,
  ensureReviewGapActionability,
  filterReviewLabelsForCluster,
  findReviewGapMatch,
  harmonizeGapAssessment,
  isGeneratedReviewEvidencePlaceholder,
  isReadableReviewEvidenceText,
  isUsableReviewDataSource,
  isUsableReviewHypothesis,
  normalizeReviewPaperTitle,
  paperTitleFitsReviewGap,
  reviewClusterFitsTopic,
  reviewPaperFitsTopic,
  reviewLabelFitsCluster,
  sanitizeReviewContributionClaim,
  uniqueReviewPaperTitles,
} from "../src/lib/review-quality.mjs";

test("review gaps always leave the user with a question and a verification action", () => {
  const [gap] = ensureReviewGapActionability([{
    title: "数字农业的收入效应边界",
    cluster: "数字农业",
    suggestedQuestion: "进一步讨论数字农业的收入效应边界",
    whyGap: "已有研究发现数字技术可能提高农户收入，但不同类型农户是否同等受益尚未回答。",
    whyTopJournal: "如果忽略受益差异，普惠性政策可能掩盖数字鸿沟。",
    nextEvidence: [],
  }]);

  assert.match(gap.suggestedQuestion, /？$/);
  assert.match(gap.suggestedQuestion, /数字农业/);
  assert.ok(gap.verificationAction.length > 12);
  assert.deepEqual(gap.nextEvidence, [gap.verificationAction]);
});

test("review corpus boundaries report observed title languages instead of inventing coverage claims", () => {
  const boundary = buildReviewCorpusBoundary([
    "数字农业促进农民增收研究",
    "The impact of climate change on agricultural productivity",
    "AI赋能智慧农业研究",
  ]);
  assert.match(boundary, /中文题名 2 篇/);
  assert.match(boundary, /英文题名 1 篇/);
  assert.match(boundary, /不能证明已经穷尽中文或英文研究/);
  assert.doesNotMatch(boundary, /未纳入英文文献/);
});

test("review titles remove filename wrappers and redundant malformed prefixes", () => {
  assert.equal(
    normalizeReviewPaperTitle("农民增收入-要素配置视角下的农民增收问题_倪国华.pdf"),
    "要素配置视角下的农民增收问题",
  );
  assert.equal(
    normalizeReviewPaperTitle("Song 等 - 2022 - The impact of climate change on China's agricultural green total factor productivity.pdf"),
    "The impact of climate change on China's agricultural green total factor productivity",
  );
  assert.equal(normalizeReviewPaperTitle("农民增收-多措并举促进农民持续增收的路径研究.pdf"), "多措并举促进农民持续增收的路径研究");
});

test("unverified first-ever claims are replaced by a bounded contribution statement", () => {
  assert.equal(
    sanitizeReviewContributionClaim("首次系统整合数字农业与社会化服务的作用机制", "把两条文献脉络放入同一比较框架"),
    "把两条文献脉络放入同一比较框架（首创性尚未验证，需通过系统检索确认。）",
  );
  assert.equal(
    sanitizeReviewContributionClaim("比较数字技术在不同农户中的受益边界", "备用表述"),
    "比较数字技术在不同农户中的受益边界",
  );
});

test("review bibliography deduplicates equivalent display titles", () => {
  assert.deepEqual(
    uniqueReviewPaperTitles([
      "居民数字化水平的增收与分配效应",
      "居民数字化水平的增收与分配效应.pdf",
      "数字农业如何影响农户收入",
    ]),
    ["居民数字化水平的增收与分配效应", "数字农业如何影响农户收入"],
  );
});

test("compact gap output states one decision and hides speculative designs at low evidence", () => {
  const result = buildCompactReviewGapPresentation({
    title: "数字农业的受益边界是否清晰",
    cluster: "数字农业与数字乡村",
    whyGap: "系统判断：阅读任务（28/100）。数字农业已有多篇文献，但受益差异尚未被系统比较。CSSCI 闸门：暂不建议写。",
    evidenceSummary: "当前有 3 篇相关文献和 2 条可回溯证据。",
    maturityScore: 28,
    maturityLabel: "阅读任务",
    evidenceLevel: "low",
    formalParagraphReady: false,
    suggestedQuestion: "数字技术对不同类型农户的收益是否存在差异？",
    feasibleDesign: "建议方案（未验证）：使用面板固定效应模型。",
    dataAndMethod: "建议方案（未验证）：使用省级面板数据。",
    cssciReviewGate: { fatalRisks: ["跨文献证据不足"] },
    missingLiterature: ["反例文献"],
    verificationAction: "先补两篇异质性研究并保存结果段原文。",
  });
  assert.match(result.status, /阅读任务 · 28\/100/);
  assert.match(result.judgement, /受益差异尚未被系统比较/);
  assert.equal(result.design, "");
  assert.match(result.unresolved, /跨文献证据不足/);
  assert.doesNotMatch(Object.values(result).join(" "), /CSSCI\s*闸门/);
});

test("compact gap output exposes a clearly unverified design only after the evidence floor", () => {
  const result = buildCompactReviewGapPresentation({
    title: "农业社会化服务的交易成本机制",
    cluster: "农业社会化服务",
    whyGap: "已有研究讨论了服务供给，但组织信任和契约治理的边界仍未被系统比较。",
    evidenceSummary: "当前有 6 篇相关文献和 9 条可回溯证据。",
    maturityScore: 72,
    maturityLabel: "候选方向",
    evidenceLevel: "medium",
    formalParagraphReady: false,
    suggestedQuestion: "组织信任如何改变服务外包效果？",
    feasibleDesign: "建议方案（未验证）：比较不同服务主体。",
    dataAndMethod: "建议方案（未验证）：结合农户调查和固定效应模型。",
    verificationAction: "确认两篇独立文献的原文和页码。",
  });
  assert.match(result.design, /^待验证方案：/);
  assert.match(result.design, /不同服务主体/);
});

test("compact gap output explains the research problem as known, unknown, value and verification", () => {
  const result = buildCompactReviewGapPresentation({
    title: "数字农业受益差异",
    cluster: "数字农业与数字乡村",
    whyGap: "现有研究发现数字技术能够降低信息成本，但不同经营规模农户能否获得同等收益仍不清楚。",
    whyTopJournal: "回答这一问题可以识别数字鸿沟是否扩大农业收益差距，并明确政策覆盖边界。",
    suggestedQuestion: "数字能力如何改变数字农业对不同经营规模农户收入的影响",
    feasibleDesign: "建议方案（未验证）：使用农户面板数据比较不同数字能力与经营规模组。",
    evidenceLevel: "medium",
    maturityScore: 66,
    maturityLabel: "候选方向",
    formalParagraphReady: false,
  });
  assert.match(result.problem, /数字能力如何改变.*收入的影响？/);
  assert.match(result.known, /降低信息成本/);
  assert.match(result.unknown, /不同经营规模农户.*仍不清楚/);
  assert.match(result.significance, /数字鸿沟.*收益差距/);
  assert.match(result.verification, /农户面板数据/);
  assert.equal(result.knownIsEvidenceBased, true);
});

test("a paper count is current material rather than an established academic finding", () => {
  const result = buildCompactReviewGapPresentation({
    title: "农业社会化服务的组织与交易成本边界",
    cluster: "农业社会化服务",
    whyGap: "农业社会化服务已有 22 篇文献进入本地库，但现有材料尚未形成清晰的机制比较。",
    evidenceLevel: "medium",
    maturityScore: 68,
    maturityLabel: "候选方向",
    formalParagraphReady: false,
  });
  assert.equal(result.knownIsEvidenceBased, false);
  assert.match(result.known, /相关文献进入候选池/);
  assert.match(result.known, /尚未形成经用户核验的跨文献共识/);
  assert.doesNotMatch(result.known, /已有 22 篇文献进入本地库/);
});

test("compact gap output replaces a vague title with a concrete question", () => {
  const result = buildCompactReviewGapPresentation({
    title: "机制、证据与边界",
    cluster: "农业社会化服务",
    whyGap: "已有研究讨论服务供给，但组织信任如何影响小农户采用仍未被比较。",
    suggestedQuestion: "组织信任如何影响小农户采用农业社会化服务",
    evidenceLevel: "low",
    maturityScore: 28,
    maturityLabel: "阅读任务",
    formalParagraphReady: false,
  });
  assert.equal(result.problem, "组织信任如何影响小农户采用农业社会化服务？");
  assert.doesNotMatch(result.problem, /^机制、证据与边界/);
});

test("generic research gaps are phrased as verifiable questions rather than numbered claims", () => {
  assert.equal(
    buildReviewGapTitle("农村金融", "农村金融与农户韧性"),
    "待核验：农村金融研究中的机制、识别与边界条件是否充分",
  );
  assert.doesNotMatch(buildReviewGapTitle("农村金融", "农村金融与农户韧性"), /未解释机制\s*\d/);
});

test("the proposal builder never invents directional H1-H3 before the evidence gate", () => {
  const hypotheses = buildEvidenceBoundHypotheses({
    formalParagraphReady: false,
    scope: "数字农业",
    variables: ["数字技术采用", "农户收入"],
  });
  assert.equal(hypotheses.length, 1);
  assert.match(hypotheses[0], /不生成 H1\/H2\/H3/);
  assert.doesNotMatch(hypotheses[0], /显著提高|显著降低|正向影响|负向影响/);
});

test("verified source hypotheses are shown as literature propositions, not user hypotheses", () => {
  const hypotheses = buildEvidenceBoundHypotheses({
    formalParagraphReady: true,
    scope: "农业社会化服务",
    explicitHypotheses: ["服务可得性通过降低交易成本改善经营绩效"],
  });
  assert.match(hypotheses[0], /^文献命题 1（待按你的研究设计重构）/);
});

test("broken hypothesis fragments and model assumptions do not become research hypotheses", () => {
  assert.equal(isUsableReviewHypothesis("围绕‘农民增收’，作者预期2 2 稳健性检验稳健性检验3"), false);
  assert.equal(isUsableReviewHypothesis("由于生产函数通常被假设为柯布-道格拉斯形式，因此投入产出变量均为对数形式"), false);
  assert.equal(isUsableReviewHypothesis("隐含预期是农业服务业通过技术效率路径提高粮食绿色全要素生产率"), true);
});

test("data-source labels require a dataset or collection channel instead of a count or URL fragment", () => {
  assert.equal(isUsableReviewDataSource("648 个样本"), false);
  assert.equal(isUsableReviewDataSource("县域数据"), false);
  assert.equal(isUsableReviewDataSource("数据来源:国家统计局官网, htt p s //data"), false);
  assert.equal(isUsableReviewDataSource("中国家庭追踪调查 CFPS"), true);
  assert.equal(isUsableReviewDataSource("2024 年农户问卷调查数据"), true);
});

test("AI 摘要草稿和未定位提示不能冒充原文证据", () => {
  assert.equal(
    isGeneratedReviewEvidencePlaceholder("AI 摘要草稿：研究主题为数字农业。结论状态：尚未在摘要、结果或结论段落中稳定定位。"),
    true,
  );
  assert.equal(isGeneratedReviewEvidencePlaceholder("系统根据已解析字段生成的候选摘录，请回到原文核对。"), true);
  assert.equal(isGeneratedReviewEvidencePlaceholder("研究结果表明，农业社会化服务显著提高了小农户的生产效率。"), false);
});

test("无标点的 OCR 串行长块不能进入综述证据队列", () => {
  const broken = "健全农业社会化服务体系是实现小农户和现代农业有机衔接的战略选择是推进乡村振兴加快农业农村现代化的重要支撑立足大国小农基本国情本文从政策驱动市场演技术赋能及组织协同四个维度解析了农业社会化服务体系的构建逻辑论证了中国农业社会化服务体系仍面临供需对接不畅服务主体薄弱政策与机制协同不足数字转型缓慢及应急能力不足等问题短板";
  assert.equal(isReadableReviewEvidenceText(broken), false);
  assert.equal(isReadableReviewEvidenceText("研究结果表明，农业社会化服务能够降低服务外包交易成本，并改善小农户获得生产性服务的能力。"), true);
});

test("智慧农业人才培养文献不混入数字农业机制簇", () => {
  assert.equal(
    classifyReviewCluster({
      title: "人工智能背景下高职院校智慧农业人才培养路径",
      topic: "智慧农业",
    }),
    "农业人才培养与教育",
  );
});

test("真正的数字农业文献保留在数字农业簇", () => {
  assert.equal(
    classifyReviewCluster({ title: "数字乡村建设赋能农民收入质量", topic: "数字农业" }),
    "数字农业与数字乡村",
  );
});

test("题名的明确领域信号优先于历史 AI 错误标签", () => {
  assert.equal(
    classifyReviewCluster({
      title: "农业社会化服务如何促进小农户与现代农业有机衔接",
      topic: "农业技术推广体系",
      variables: "推广服务满意度",
    }),
    "农业社会化服务",
  );
});

test("数字农业机制不把教育主题当作理论", () => {
  assert.equal(reviewLabelFitsCluster("产教融合", "数字农业与数乡村", "theory"), false);
  assert.deepEqual(
    filterReviewLabelsForCluster(["产教融合", "跨学科人才培养", "人力资本理论"], "数字农业与数字乡村", "theory"),
    ["人力资本理论"],
  );
});

test("残缺网址不会进入数据来源列表", () => {
  assert.equal(reviewLabelFitsCluster("数据来源:国家统计局官网、htt p s", "农民增收", "data"), false);
});

test("当前农经综述不把人才教育簇写成主空白", () => {
  assert.equal(reviewClusterFitsTopic("农业人才培养与教育", "农业社会化服务、数字农业与农民增收"), false);
  assert.equal(reviewClusterFitsTopic("农业人才培养与教育", "智慧农业人才培养"), true);
});

test("明确研究主题只纳入同领域主题簇", () => {
  const topic = "农业社会化服务、数字农业与农民增收";
  assert.equal(reviewClusterFitsTopic("农业社会化服务", topic), true);
  assert.equal(reviewClusterFitsTopic("数字农业与数字乡村", topic), true);
  assert.equal(reviewClusterFitsTopic("农民增收", topic), true);
  assert.equal(reviewClusterFitsTopic("绿色发展与农业韧性", topic), false);
  assert.equal(reviewClusterFitsTopic("农业生产率与效率", topic), false);
});

test("核心文献候选在聚类前先通过论文级主题门禁", () => {
  const topic = "农业社会化服务、数字农业与农民增收";
  assert.equal(reviewPaperFitsTopic({ title: "数字经济如何促进农户增收", topic: "农村电商" }, topic), true);
  assert.equal(reviewPaperFitsTopic({ title: "数据要素赋能农业高质量发展的作用机制", topic: "农业数据要素" }, topic), true);
  assert.equal(reviewPaperFitsTopic({ title: "Environmental and economic trade-offs of stockpiled manure", topic: "粪肥管理" }, topic), false);
  assert.equal(reviewPaperFitsTopic({ title: "Agricultural nonpoint source pollution governance", topic: "污染治理网络" }, topic), false);
  assert.equal(
    reviewPaperFitsTopic(
      {
        title: "Environmental and economic trade-offs of stockpiled manure",
        topic: "数字农业与智慧农业",
        scopeText: "This study compares greenhouse gas emissions and the economic cost of composted and stockpiled manure.",
      },
      topic,
    ),
    false,
  );
});

test("研究空白的支撑文献必须与本地主题簇同题", () => {
  const gap = { cluster: "农业社会化服务", title: "农业社会化服务如何通过组织与信任机制影响农户行为" };
  assert.equal(paperTitleFitsReviewGap("农业社会化服务对农户增收的影响", gap), true);
  assert.equal(paperTitleFitsReviewGap("AI赋能智慧农业高质量发展研究", gap), false);
});

test("空白卡只暴露一套受最弱闸门约束的分数", () => {
  assert.deepEqual(
    harmonizeGapAssessment({ score: 68, level: "medium" }, { score: 94, level: "candidate" }),
    { score: 68, level: "candidate", label: "候选方向", decision: "可作为候选选题继续补证" },
  );
});

test("跨主题 AI 假设不会借用单一主题簇的文献和证据", () => {
  const localGaps = [
    { cluster: "农民增收", title: "从收入增长转向收入质量", suggestedQuestion: "哪些政策能改善农户收入韧性？" },
    { cluster: "数字农业与数字乡村", title: "数字技术赋能农业的真实约束", suggestedQuestion: "数字鸿沟如何影响技术收益？" },
    { cluster: "农业社会化服务", title: "农业社会化服务的组织机制", suggestedQuestion: "服务供给如何影响农户行为？" },
  ];
  assert.equal(
    findReviewGapMatch(
      { title: "数字农业与社会化服务的协同机制缺失", suggestedQuestion: "数字农业如何与农业社会化服务协同？" },
      localGaps,
    ),
    null,
  );
});

test("同主题 AI 判断仍可匹配对应本地空白", () => {
  const localGaps = [
    { cluster: "农民增收", title: "从收入增长转向收入质量", suggestedQuestion: "哪些政策能改善农户收入韧性？" },
    { cluster: "数字农业与数字乡村", title: "数字技术赋能农业的真实约束", suggestedQuestion: "数字鸿沟如何影响技术收益？" },
  ];
  assert.deepEqual(
    findReviewGapMatch(
      { title: "数字鸿沟对数字农业收益的边界影响", suggestedQuestion: "数字鸿沟如何改变数字农业收益？" },
      localGaps,
    )?.index,
    1,
  );
});
