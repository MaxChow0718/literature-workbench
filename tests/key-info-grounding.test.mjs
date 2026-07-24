import assert from "node:assert/strict";
import test from "node:test";
import {
  academicJudgmentFluencyIssue,
  keyInfoFieldSuggestionIssue,
  classifyPaperEvidenceMode,
  findUnsupportedOfficialTechniqueTerms,
  inferGroundedDataSources,
  inferGroundedCoreVariables,
  inferGroundedResearchRegion,
  inferGroundedResearchObject,
  inferGroundedResearchMethods,
  inferGroundedResearchHypothesis,
  isExplicitResearchHypothesisEvidence,
  inferGroundedTheoreticalBases,
  inferOptimizationStudyProfile,
  doesEvidenceSupportField,
  genericTemplateHasSpecificEvidence,
  assessEvidenceAuthenticity,
  academicJudgmentSpecificityIssue,
  isAuthenticSourceEvidence,
  isGenericDomainTemplate,
  isSourceTextGrounded,
  normalizeKeyInfoSourceEvidenceQuality,
  normalizeKeyInfoSourceLifecycle,
  looksLikeNarrativeDataSource,
  sanitizeKeyInfoPayloadGrounding,
  synthesizeGroundedAcademicJudgment,
} from "../src/lib/key-info-grounding.mjs";

test("generic data-source combinations remain blocked even when prefixed by a year", () => {
  assert.match(keyInfoFieldSuggestionIssue("dataSources", "2019 年 宏观统计数据、问卷/调查数据"), /笼统类型/);
  assert.match(keyInfoFieldSuggestionIssue("dataSources", "面板数据、统计年鉴/公开统计数据"), /笼统类型/);
  assert.equal(
    keyInfoFieldSuggestionIssue("dataSources", "2008—2020 年中国 30 个省（自治区、直辖市）面板数据"),
    "",
  );
  assert.equal(keyInfoFieldSuggestionIssue("dataSources", "2022 年中国家庭追踪调查 CFPS"), "");
});

test("笼统数据类型和 OCR 公式碎片不能写入正式字段", () => {
  assert.match(keyInfoFieldSuggestionIssue("dataSources", "问卷/调查数据"), /笼统类型/);
  assert.match(
    keyInfoFieldSuggestionIssue("dataSources", "数据来源本文研究的企业层面数据来源于国泰安数据库，并借助行业分类筛选样本"),
    /说明性原文/,
  );
  assert.match(
    keyInfoFieldSuggestionIssue(
      "coreVariables",
      "被解释变量：下模型:其中 Humit 表示 i 城市 t 年的人力资本水平；核心解释变量：下模型:其中 Humit 表示 i 城市 t 年的人力资本水平；固定效应继续控制",
    ),
    /OCR 长片段/,
  );
  assert.equal(keyInfoFieldSuggestionIssue("dataSources", "2017 年江苏两县 1047 户农户问卷调查数据"), "");
});

test("国泰安涉农上市企业数据会整理成结构化来源", () => {
  const result = inferGroundedDataSources({
    title: "数字技术创新能否提升农业供应链韧性——来自涉农上市企业的经验证据",
    abstract: "本文基于资源基础观理论，以2010-2023年的涉农上市企业为研究样本。",
    sourceText: "数据来源：本文研究的企业层面数据来源于国泰安数据库，并筛选中国A股涉农上市企业样本。",
  });
  assert.equal(result?.dataSource, "2010—2023 年 中国 A 股涉农上市企业样本；国泰安 CSMAR 数据库");
  assert.match(result?.sourceText ?? "", /国泰安数据库/);
});

test("资源基础观会规范为资源基础理论", () => {
  const result = inferGroundedTheoreticalBases({
    abstract: "本文基于资源基础观理论，以涉农上市企业为样本，研究数字技术创新对农业供应链韧性的影响。",
  });
  assert.equal(result?.theoreticalBases, "资源基础理论");
  assert.match(result?.sourceText ?? "", /资源基础观理论/);
});

test("宽泛主题词不能把无关的旧核心变量留在正式卡片", () => {
  const source = "随着人工智能技术的快速发展，其在农业领域的应用日益广泛，对农民收入增长的影响亟待实证检验。";
  assert.equal(doesEvidenceSupportField("coreVariables", "农民数字素养", source), false);
  assert.equal(
    doesEvidenceSupportField(
      "coreVariables",
      "人工智能发展；农民收入",
      "变量定义：核心解释变量为人工智能发展，被解释变量为农民收入。",
    ),
    true,
  );
});

test("占位尾句和错接连接词不能成为学术判断", () => {
  assert.match(
    academicJudgmentFluencyIssue("文章认为数字技术是重要因素，其作用机制与适用边界需要结合原文进一步理解。"),
    /占位语/,
  );
  assert.match(
    academicJudgmentFluencyIssue("农村居民可会通过线上经营获得增长，与有利于缩小城乡差距，与但也扩大行业差距。"),
    /连接词/,
  );
});

test("中文研究假说与完整变量关系可被识别为显式假设", () => {
  const source = "研究假说 H1：数字乡村建设能够显著促进城乡融合发展。";
  assert.equal(isExplicitResearchHypothesisEvidence("作者提出 H1：数字乡村建设促进城乡融合发展。", source), true);
});

const theoreticalAbstract =
  "本文从农户耕地抛荒、规模经营与绿色生产行为三个方面进行文献梳理，并构建农业社会化服务促进小农户与现代农业有机衔接的理论分析框架。";

test("领域通用模板不能冒充某一篇文献的学术结论", () => {
  const template = "本文的可靠结论可概括为：合作社等组织化载体能够降低小农户获取服务、协调资源和参与市场的交易成本，但其绩效仍取决于治理结构、信任关系和服务供需匹配。";
  const source = "本文梳理农机作业服务市场从跨区作业向本地化服务转型的历史演进。";
  assert.equal(isGenericDomainTemplate(template), true);
  assert.equal(genericTemplateHasSpecificEvidence(template, source), false);
  assert.equal(doesEvidenceSupportField("mainFindings", template, source), false);
  assert.equal(isGenericDomainTemplate("农村电商发展显著提高农户工资性收入。"), false);
});

test("只有真实存在于当前文献的句子才能标记为原文证据", () => {
  assert.equal(isSourceTextGrounded(theoreticalAbstract, `题名\n${theoreticalAbstract}`), true);
  assert.equal(
    isSourceTextGrounded("本文主要结论是：农机社会化服务能够通过降低交易成本提升农业经营绩效。", theoreticalAbstract),
    false,
  );
  const multiSentence = "本文基于县域面板数据进行分析。 本文进一步采用双重差分模型识别政策效应。";
  assert.equal(isSourceTextGrounded(multiSentence, `方法：${multiSentence}`), true);
});

test("AI 摘要草稿即使混入提取全文也不能冒充论文原文", () => {
  const synthetic = "AI 摘要草稿：本文发现农业社会化服务显著提高农户收入。";
  const corpus = `论文正文\n${synthetic}\n研究讨论了服务组织方式。`;
  assert.equal(isSourceTextGrounded(synthetic, corpus), false);
  assert.equal(isAuthenticSourceEvidence(synthetic, corpus), false);
  assert.equal(doesEvidenceSupportField("mainFindings", "农业社会化服务显著提高农户收入。", synthetic), false);
  assert.deepEqual(assessEvidenceAuthenticity(synthetic, corpus), {
    authentic: false,
    grounded: false,
    score: 0,
    tier: "synthetic",
    reason: "来源属于 AI 草稿、自动摘要或系统候选，不是论文原文",
  });
});

test("历史卡片引用 AI 摘要草稿时必须降级并清空正式字段", () => {
  const synthetic = "AI 摘要草稿：交易成本理论解释了农户服务采纳。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      theoreticalBases: "交易成本理论",
      sources: {
        theoreticalBases: {
          suggestion: "交易成本理论",
          sourceText: synthetic,
          evidenceConfidence: 0.92,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "农业服务组织研究", sourceText: synthetic },
  );
  assert.equal(review.payload.theoreticalBases, "");
  assert.equal(review.payload.sources.theoreticalBases.sourceText, "");
  assert.equal(review.payload.sources.theoreticalBases.reviewStatus, "blocked");
  assert.equal(review.payload.sources.theoreticalBases.evidenceConfidence, 0.32);
});

test("存在的句子也必须真正支持对应字段", () => {
  assert.equal(doesEvidenceSupportField("researchMethods", "问卷/调查研究;理论分析", theoreticalAbstract), false);
  assert.equal(doesEvidenceSupportField("researchMethods", "文献梳理;理论分析", theoreticalAbstract), true);
  assert.equal(doesEvidenceSupportField("coreVariables", "交易成本;服务供给;组织治理;农户参与", "现有研究提到交易成本过高。"), false);
  assert.equal(doesEvidenceSupportField("theoreticalBases", "社会资本理论;风险偏好理论", "本文讨论农民的风险偏好特征。"), false);
});

test("英文原文可以支撑中文学术判断，但必须共享实质概念且方向一致", () => {
  const englishFinding = "The results show that precipitation, temperature, and humidity significantly impact agricultural green total factor productivity.";
  assert.equal(
    doesEvidenceSupportField("mainFindings", "降水、温度和湿度显著影响农业绿色全要素生产率。", englishFinding),
    true,
  );
  assert.equal(
    doesEvidenceSupportField("mainFindings", "数字技术显著促进农民增收。", englishFinding),
    false,
  );
  assert.equal(
    doesEvidenceSupportField("mainFindings", "气候变化显著提高农业绿色全要素生产率。", "Climate change significantly decreases agricultural green total factor productivity."),
    false,
  );
});

test("英文推广制度论述可以支撑中文治理判断，但不会只靠通用研究词通过", () => {
  const frameworkEvidence =
    "This article provides a framework outlining farmers' demand for information, the public goods character of extension services, and the organizational and political attributes affecting the performance of extension systems.";
  const efficiencyEvidence =
    "The analysis highlights the efficiency gains that can come from locally decentralized delivery systems with incentive structures based on largely private provision, although in most poorer countries extension services will remain publicly funded.";
  assert.equal(
    genericTemplateHasSpecificEvidence(
      "农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配，而不只是技术本身是否可用。",
      frameworkEvidence,
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainArguments",
      "农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配，而不只是技术本身是否可用。",
      frameworkEvidence,
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "地方分权的服务体系与私人供给激励能够带来效率增益，但贫困国家的推广服务仍主要依赖公共资助。",
      efficiencyEvidence,
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField("mainFindings", "数字农业显著促进农民增收。", frameworkEvidence),
    false,
  );
});

test("人工智能赋能农业农村现代化判断需要原文中的同主题制度或转型依据", () => {
  const evidence =
    "人工智能是推进农业农村现代化的重要驱动力，其核心逻辑在于重塑农业生产、乡村治理与农民生活方式，并需要制度创新、人才支撑和技术成果转化协同推进。";
  assert.equal(
    doesEvidenceSupportField(
      "mainArguments",
      "人工智能只有与制度创新、人才支撑和成果转化协同，才能转化为农业农村现代化的持续动力。",
      evidence,
    ),
    true,
  );
  assert.equal(doesEvidenceSupportField("mainArguments", "高铁开通可以促进农民增收。", evidence), false);
});

test("正式方法中的强识别术语必须能在当前文献中找到", () => {
  const riskPaper = "本文在四个省开展风险游戏及实地调查，并使用 Probit 模型分析农民的共担风险偏好。";
  assert.deepEqual(findUnsupportedOfficialTechniqueTerms("面板数据分析;问卷调查", riskPaper), ["panel_data"]);
  assert.deepEqual(findUnsupportedOfficialTechniqueTerms("风险游戏实验;问卷调查;Probit 模型", riskPaper), []);
});

test("理论或综述文章自动隐藏实证数据和核心变量", () => {
  assert.equal(
    classifyPaperEvidenceMode({ title: "农业社会化服务如何促进小农户与现代农业有机衔接——一个理论分析框架", abstract: theoreticalAbstract }),
    "theoretical",
  );
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      dataSources: "问卷/调查数据",
      coreVariables: "交易成本;服务供给",
      researchMethods: "",
      sources: {
        dataSources: { suggestion: "问卷/调查数据", sourceText: "", evidenceConfidence: 0.66 },
        coreVariables: { suggestion: "交易成本;服务供给", sourceText: "", evidenceConfidence: 0.75 },
        researchMethods: { suggestion: "问卷/调查研究", sourceText: theoreticalAbstract, evidenceConfidence: 0.8 },
      },
    },
    {
      title: "农业社会化服务如何促进小农户与现代农业有机衔接——一个理论分析框架",
      abstract: theoreticalAbstract,
      sourceText: theoreticalAbstract,
    },
  );
  assert.equal(review.payload.dataSources, "");
  assert.equal(review.payload.coreVariables, "");
  assert.equal(review.payload.sources.coreVariables.suggestionType, "not_applicable");
  assert.equal(review.payload.researchMethods, "文献梳理;理论分析");
  assert.match(review.payload.sources.researchMethods.sourceText, /进行文献梳理/);
  assert.match(review.payload.sources.researchMethods.sourceText, /理论分析框架/);
});

test("无法重新定位的历史模板句会降级为不可采用候选", () => {
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: "本文主要判断是：农业社会化服务有助于小农户衔接现代农业。",
      sources: {
        mainFindings: {
          suggestion: "本文主要判断是：农业社会化服务有助于小农户衔接现代农业。",
          sourceText: "本文主要结论是：与本文无关的跨文献模板判断。",
          evidenceConfidence: 0.74,
        },
      },
    },
    { title: "农业社会化服务的制度逻辑", abstract: "本文仅讨论农业社会化服务的一般性制度逻辑，没有给出该结论。" },
  );
  assert.equal(review.payload.sources.mainFindings.sourceText, "");
  assert.equal(review.payload.sources.mainFindings.suggestionType, "provisional_ai_judgment");
  assert.equal(review.payload.sources.mainFindings.evidenceConfidence, 0.32);
});

test("即使正文或参考文献偶然出现一个词，跨主题模板也不能成为本文结论", () => {
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: "本文主要结论是：农业社会化服务能够促进小农户衔接现代农业。",
      sources: {
        mainFindings: {
          suggestion: "本文主要结论是：农业社会化服务能够促进小农户衔接现代农业。",
          sourceText: "参考文献讨论了农业社会化服务能够促进小农户衔接现代农业。",
          evidenceConfidence: 0.74,
        },
      },
    },
    {
      title: "数字技术促进农业农村发展：机遇、挑战和推进思路",
      abstract: "本文分析数字技术在农业农村发展中的应用机遇、现实挑战和政策路径。",
      sourceText: "参考文献讨论了农业社会化服务能够促进小农户衔接现代农业。",
    },
  );
  assert.equal(review.payload.sources.mainFindings.sourceText, "");
  assert.equal(review.payload.sources.mainFindings.suggestion, "");
  assert.equal(review.payload.sources.mainFindings.suggestionType, "no_safe_suggestion");
  assert.match(review.payload.sources.mainFindings.diagnostic, /研究主题不一致/);
});

test("同属数字领域的通用模板也不能替代本篇共同富裕结论", () => {
  const abstract = "数字经济可通过变革农村产业链、提高农业生产效率、培育新产业新业态并改善公共服务，推动农村农民共同富裕。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: "本文主要结论是：数字技术只有嵌入农业生产、经营、治理和人才体系，才能转化为农业高质量发展能力；单纯技术引入并不足以解决应用碎片化问题。",
      sources: {
        mainFindings: {
          suggestion: "本文主要结论是：数字技术只有嵌入农业生产、经营、治理和人才体系，才能转化为农业高质量发展能力；单纯技术引入并不足以解决应用碎片化问题。",
          sourceText: abstract,
          evidenceConfidence: 0.82,
        },
      },
    },
    { title: "数字经济促进农村农民共同富裕研究", abstract, sourceText: abstract },
  );
  assert.equal(review.payload.mainFindings, "");
  assert.equal(review.payload.sources.mainFindings.suggestion, "");
  assert.match(review.payload.sources.mainFindings.diagnostic, /研究主题不一致/);
});

test("基于试点、案例或地方经验的文章不得误判为纯理论文章", () => {
  assert.equal(
    classifyPaperEvidenceMode({
      title: "发展新型农产品流通组织的内在逻辑和实践探索——基于我国70个农业社会化服务创新试点组织的证据",
      abstract: "本文讨论理论机制，并对试点组织进行比较。",
    }),
    "empirical",
  );
  assert.equal(
    classifyPaperEvidenceMode({ title: "农业社会化服务模式的交易成本解释——以山东舜耕合作社为例", abstract: "本文采用案例分析讨论交易成本机制。" }),
    "empirical",
  );
});

test("病句和把方法步骤误写成机制的建议必须被中央质量门撤销", () => {
  const sourceText = "基于2011—2023年全国30个省的面板数据，通过构建中介效应模型和空间杜宾模型，实证检验数字乡村建设对农民收入质量的影响。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      secondaryArguments: "可作为次要观点或机制线索的是：样本并非直接产生效果，而是经由构建中介效应模型作用于、影响机制。。",
      sources: {
        secondaryArguments: {
          suggestion: "可作为次要观点或机制线索的是：样本并非直接产生效果，而是经由构建中介效应模型作用于、影响机制。。",
          sourceText,
          evidenceConfidence: 0.9,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "数字乡村建设赋能农民收入质量", abstract: sourceText, sourceText },
  );
  assert.equal(review.payload.secondaryArguments, "");
  assert.equal(review.payload.sources.secondaryArguments.suggestion, "");
  assert.equal(review.payload.sources.secondaryArguments.reviewStatus, "blocked");
});

test("历史修复产生的重复情态词和残缺并列句不能回写正式卡片", () => {
  const sourceText = "理论上讲，农业社会化服务利用外包机制，可以通过获取规模经济、补充生产要素投入，提高生产效率与收入。";
  for (const suggestion of [
    "农业社会化服务可以会通过获取规模经济提高收入。",
    "降低交易成本的衡量指标与可能达到降低交易成本的目的。",
  ]) {
    const review = sanitizeKeyInfoPayloadGrounding(
      {
        secondaryArguments: suggestion,
        sources: {
          secondaryArguments: {
            suggestion,
            sourceText,
            confidence: 0.82,
            evidenceConfidence: 0.82,
            suggestionType: "reviewable_evidence_judgment",
            reviewStatus: "needs_human_review",
          },
        },
      },
      { title: "农业社会化服务研究", sourceText },
    );
    assert.equal(review.payload.secondaryArguments, "");
    assert.notEqual(review.payload.sources.secondaryArguments.suggestionType, "reviewable_evidence_judgment");
  }
});

test("直接给原文加字段前缀时改为真正的机制概括", () => {
  const sourceText = "机制分析表明，数字乡村建设通过扩大产业规模和优化要素配置促进产业振兴，从而带动农户收入增长。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      secondaryArguments: `可作为次要观点或机制线索的是：${sourceText}`,
      sources: {
        secondaryArguments: {
          suggestion: `可作为次要观点或机制线索的是：${sourceText}`,
          sourceText,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    { title: "数字乡村建设与农户增收", abstract: sourceText, sourceText },
  );
  assert.equal(
    review.payload.sources.secondaryArguments.suggestion,
    "文章进一步指出，数字乡村建设会通过要素配置优化、乡村产业发展促进产业振兴。",
  );
  assert.equal(review.payload.sources.secondaryArguments.suggestionType, "reviewable_evidence_judgment");
});

test("OCR 丢字并跨段拼接的可引用语句必须被撤销", () => {
  const brokenQuote = "农业生产经营务提供的稳固性与持续性,进而减少交易成本,具活动的行为方式根植于农户所处的社会环境,例如体实现路径见图3,得到如下研究结论。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      quotableStatements: brokenQuote,
      sources: {
        quotableStatements: {
          suggestion: brokenQuote,
          sourceText: brokenQuote,
          evidenceConfidence: 0.82,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "农业社会化服务生态系统研究", abstract: brokenQuote, sourceText: brokenQuote },
  );
  assert.equal(review.payload.quotableStatements, "");
  assert.equal(review.payload.sources.quotableStatements.suggestion, "");
  assert.match(review.payload.sources.quotableStatements.diagnostic, /OCR 丢字或跨段拼接/);
});

test("可引用语句不得加入原文不存在的统计量", () => {
  const sourceText = "研究结果表明，农民在共担风险时的风险厌恶程度比在一般风险时低，女性和社会资本较高的农民差异更明显。";
  const invented = "农民在共担风险时的风险厌恶程度更低（均值3.70比3.44，p<0.1%）。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      quotableStatements: invented,
      sources: {
        quotableStatements: {
          suggestion: invented,
          sourceText,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    { title: "农民的风险和共担风险偏好研究", abstract: sourceText, sourceText },
  );
  assert.equal(review.payload.quotableStatements, "");
  assert.equal(review.payload.sources.quotableStatements.suggestion, "");
  assert.match(review.payload.sources.quotableStatements.diagnostic, /无法在本篇原文逐字定位/);
});

test("政策文本、描述统计、地区案例和国际比较文章能够形成可核对的方法建议", () => {
  const abstract =
    "本文基于统计数据与政策文件，系统呈现我国农业社会化服务发展现状，并以河南省社会化服务情况为分析对象，比较美国与日本的服务体系经验。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { researchMethods: "", sources: { researchMethods: { suggestion: "", sourceText: "" } } },
    {
      title: "我国农业社会化服务发展现状、地区性特征及国际经验镜鉴",
      abstract,
      sourceText: abstract,
    },
  );
  assert.equal(classifyPaperEvidenceMode({ title: "地区性特征及国际经验镜鉴", abstract }), "empirical");
  assert.match(review.payload.researchMethods, /政策文本分析/);
  assert.match(review.payload.researchMethods, /描述性统计分析/);
  assert.match(review.payload.researchMethods, /典型案例分析/);
  assert.match(review.payload.researchMethods, /国际比较分析/);
  assert.equal(review.payload.sources.researchMethods.reviewStatus, "needs_human_review");
  assert.match(review.payload.sources.researchMethods.sourceText, /统计数据与政策文件/);
});

test("显式写入正文的方法术语可以补回空白方法卡", () => {
  const sourceText =
    "本文基于 CiteSpace 知识图谱分析梳理研究热点。另一项稳健性检验通过工具变量回归克服内生性问题。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { researchMethods: "", sources: { researchMethods: { suggestion: "", sourceText: "" } } },
    { title: "研究热点与生产率检验", abstract: sourceText, sourceText },
  );
  assert.match(review.payload.researchMethods, /CiteSpace 知识图谱分析/);
  assert.match(review.payload.researchMethods, /工具变量法/);
  assert.equal(review.payload.sources.researchMethods.reviewStatus, "needs_human_review");
});

test("内在逻辑、问题与路径类文章按规范分析处理", () => {
  const sourceText = "本文分析新质生产力赋能农业高质量发展的内在逻辑、现实问题与推进路径。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { researchMethods: "", dataSources: "", coreVariables: "", sources: {} },
    { title: "新质生产力赋能农业高质量发展的内在逻辑、问题与路径", abstract: sourceText, sourceText },
  );
  assert.equal(classifyPaperEvidenceMode({ title: "内在逻辑、问题与路径", abstract: sourceText }), "theoretical");
  assert.match(review.payload.researchMethods, /规范分析/);
  assert.equal(review.payload.sources.coreVariables.suggestionType, "not_applicable");
});

test("摘要中的明确增收关系可以生成可核对的中心主张", () => {
  const abstract = "文章基于家庭调查数据，发现农村电商发展能够显著提升农户收入；机制上，电商发展通过创业和非农就业影响收入结构。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { mainArguments: "", sources: { mainArguments: { suggestion: "", sourceText: "" } } },
    { title: "数字经济如何促进农户增收", abstract, sourceText: abstract },
  );
  assert.match(review.payload.mainArguments, /农村电商发展/);
  assert.match(review.payload.mainArguments, /提高农户收入/);
  assert.doesNotMatch(review.payload.mainArguments, /文章基于家庭调查数据/);
  assert.equal(review.payload.sources.mainArguments.reviewStatus, "needs_human_review");
});

test("问题路径型摘要可以生成不复制原文的中心主张", () => {
  const abstract = "人工智能深度渗透正在改变农业生产模式，同时引发劳动关系管理的新困境。本文旨在深入剖析这些新困境，并探索相应的调适路径。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { mainArguments: "", sources: { mainArguments: { suggestion: "", sourceText: "" } } },
    { title: "农业人工智能引发的劳动关系管理新困境及调适路径", abstract, sourceText: abstract },
  );
  assert.match(review.payload.mainArguments, /人工智能深度渗透/);
  assert.match(review.payload.mainArguments, /劳动关系管理/);
  assert.doesNotMatch(review.payload.mainArguments, /^本文旨在/);
});

test("只有候选文本而没有正式建议时必须明确标记为待补证据", () => {
  const sourceText = "机制分析表明，数字乡村建设通过扩大产业规模和优化要素配置促进产业振兴，从而带动农户收入增长。";
  const candidate = "可先理解为：数字乡村建设通过产业扩张和要素优化间接促进农户增收。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      secondaryArguments: candidate,
      sources: {
        secondaryArguments: {
          suggestion: "",
          provisionalSuggestion: candidate,
          sourceText,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "数字乡村建设与农户增收", abstract: sourceText, sourceText },
  );
  assert.equal(review.payload.secondaryArguments, "");
  assert.equal(review.payload.sources.secondaryArguments.suggestion, "");
  assert.equal(review.payload.sources.secondaryArguments.suggestionType, "provisional_ai_judgment");
  assert.equal(review.payload.sources.secondaryArguments.reviewStatus, "needs_human_review");
  assert.match(review.payload.sources.secondaryArguments.nextAction, /打开原文定位/);
});

test("OCR 乱序候选和来源不能继续作为可核对建议展示", () => {
  const brokenSource = "本对之处视数字乡建存在的实区试图此做极响失等不足却缺乏审并纠正设过程中践误文出积的应按照‘历史—理论—实践—策政’。";
  const brokenCandidate = "可能的研究空白线索：不足设滞后农民技能指出当中数建设存在层设和政策人队伍建数字缺, 村";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      researchGaps: brokenCandidate,
      sources: {
        researchGaps: {
          suggestion: "",
          provisionalSuggestion: brokenCandidate,
          sourceText: brokenSource,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "数字乡村建设：底层逻辑、实践误区与优化路径", sourceText: brokenSource },
  );
  assert.equal(review.payload.researchGaps, "");
  assert.equal(review.payload.sources.researchGaps.provisionalSuggestion, "");
  assert.equal(review.payload.sources.researchGaps.suggestionType, "no_safe_suggestion");
  assert.equal(review.payload.sources.researchGaps.reviewStatus, "blocked");
});

test("历史降级建议只能进入候选区，不能继续显示一键采用", () => {
  const source = normalizeKeyInfoSourceLifecycle("mainArguments", {
    suggestion: "可先理解为：数字乡村建设可能通过就业渠道促进农户增收。",
    provisionalSuggestion: "",
    suggestionType: "provisional_ai_judgment",
    reviewStatus: "needs_human_review",
    sourceText: "",
  });
  assert.equal(source.changed, true);
  assert.equal(source.clearField, true);
  assert.equal(source.source.suggestion, "");
  assert.match(source.source.provisionalSuggestion, /就业渠道/);
  assert.equal(source.source.suggestionType, "provisional_ai_judgment");
});

test("残缺标点可以安全修复，OCR 乱序来源必须降级", () => {
  const repaired = normalizeKeyInfoSourceEvidenceQuality("researchHypotheses", {
    suggestion: "数字素养通过信息获取促进家庭风险金融资产配置。",
    sourceText: ". 数字素养能够通过影响信息获取从而促进家庭风险金融资产配置。",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
  });
  assert.equal(repaired.clearField, false);
  assert.match(repaired.source.sourceText, /^数字素养/);

  const downgraded = normalizeKeyInfoSourceEvidenceQuality("mainFindings", {
    suggestion: "数字素养能够促进农户增收。",
    sourceText: "结论素养提升够进农收入增进分析现字素著,,长。",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
  });
  assert.equal(downgraded.clearField, true);
  assert.equal(downgraded.source.suggestion, "");
  assert.equal(downgraded.source.suggestionType, "provisional_ai_judgment");
});

test("明确结果句会被提炼为学术判断而不是直接贴回原文", () => {
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainFindings",
      "研究发现，数字乡村建设能有效提升农户收入水平，每提升1个标准差，农户收入增加19.8%。",
    ),
    "本文发现，数字乡村建设显著提高农户收入水平。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainFindings",
      "结果表明，数字素养通过信息获取赋能效应和就业配置效应提高居民家庭收入流动性。",
    ),
    "本文发现，数字素养主要经由信息获取赋能效应和就业配置效应，进而提高居民家庭收入流动性。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainFindings",
      "发现,数字乡村建设能有效提升农户收入水平,数字乡村建设水平每提升1个标准差,农户家庭人均收入可增加19.8%。",
    ),
    "本文发现，数字乡村建设显著提高农户收入水平。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainFindings",
      "研究发现:农民合作社数智化转型深度嵌入制度环境与社会网络之中,网络嵌入通过主体协同、资源获取和利益重构等机制提供关键赋能。",
    ),
    "本文发现，农民合作社的数智化转型依赖制度环境与社会网络的共同嵌入。",
  );
});

test("供需结构调整型机制句会生成论文自己的因果链判断", () => {
  const source = "研究发现，外包交易成本、农机购置补贴与农机服务市场竞争，诱发农机作业服务需求结构与供给结构的同步调整，是推动市场转型的深层逻辑。";
  const argument = synthesizeGroundedAcademicJudgment("mainArguments", source);
  const finding = synthesizeGroundedAcademicJudgment("mainFindings", source);

  assert.match(argument, /市场转型并非由单一因素驱动/);
  assert.match(argument, /交易成本/);
  assert.match(argument, /供给结构的同步调整所推动/);
  assert.match(finding, /供给结构的同步调整/);
  assert.equal(argument.includes(source), false);
  assert.equal(doesEvidenceSupportField("mainArguments", argument, source), true);
  assert.equal(doesEvidenceSupportField("mainFindings", finding, source), true);
});

test("真实批处理里出现的病句必须在进入正式卡片前被拦截", () => {
  const broken = [
    "农业社会化服务供需双方通过选择紧密程度较高的垂直协作模式，是降低服务外包交易成本并提高土地生产率的的重要条件，应从现实阻点和推进路径理解。",
    "文章主张，第一，数字乡村示范政策是提升农民收入的重要条件。",
    "数字乡村建设存在正向空间溢出效应和区域异质性与能，进而促进城乡融合。",
    "组建联合体会通过联合体的方式与服务供给主体对接与可以进一步降低交易成本。",
    "农业社会化服务供需双方通过选择紧密程度较高的垂直协作模式，是降低服务外包交易成本并提高土地生产率的重要条件。",
    "围绕农业社会化服务形成判断，理解这一关系还需要考察其传导机制和适用边界。",
  ];
  for (const value of broken) assert.notEqual(academicJudgmentFluencyIssue(value), "");
  assert.equal(
    academicJudgmentFluencyIssue("文章的核心主张是：数字乡村建设能够推动城乡融合，这一作用主要通过缩小城乡数字鸿沟实现。"),
    "",
  );
});

test("作用、机制与异质性并列的摘要会提炼为三张不同卡片", () => {
  const source = "研究发现，第一，数字乡村建设对城乡融合发展具有显著促进作用，数字乡村建设通过缩小城乡数字鸿沟推动城乡融合发展；第二，数字乡村建设存在正向空间溢出效应和区域异质性。";
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainFindings", source),
    "本文发现，数字乡村建设显著促进城乡融合发展。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainArguments", source),
    "文章的核心主张是：数字乡村建设能够推动城乡融合发展，这一作用主要通过缩小城乡数字鸿沟实现。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment("secondaryArguments", source),
    "文章进一步指出，数字乡村建设会通过缩小城乡数字鸿沟推动城乡融合发展。",
  );
});

test("经济合理性与双重组织化路径会形成可读的交易成本判断", () => {
  const rationale = "研究表明，山东供销社农业社会化服务模式的经济合理性在于降低了农业生产经营主体服务外包的交易成本，提高了耕地的经营效益。";
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainArguments", rationale),
    "文章的核心主张是：山东供销社农业社会化服务模式的经济合理性来自降低农业生产经营主体服务外包的交易成本，并由此提高耕地的经营效益。",
  );

  const organization = "研究表明，当前规模农户面临较高交易成本；而通过建设需求端和供给端双重组织化的服务联合体，可以有效节约交易成本，促进规模农户服务获取价格降低、服务需求实现和服务供给效率提升。";
  const argument = synthesizeGroundedAcademicJudgment("mainArguments", organization);
  assert.match(argument, /双重组织化的服务联合体通过节约交易成本/);
  assert.match(argument, /降低规模农户的服务获取价格/);
  assert.doesNotMatch(argument, /与可以|的的重要/);
});

test("代理变量分组检验不能被改写成作用机制", () => {
  const broken = "数字乡村示范政策通过破除行政壁垒和文化壁垒来促进农民增收，其中行政壁垒和文化壁垒作为代理变量进行了分组检验。";
  assert.match(academicJudgmentFluencyIssue(broken), /代理变量分组检验/);
});

test("摘要第二条中的真实机制会成为次要观点而不是检验步骤", () => {
  const source = "研究发现：第一，数字乡村示范政策能显著提升农民收入；第二，数字乡村建设以技术为核心驱动力，发挥连接效应和规模效应，通过破除区域信息壁垒、拓宽农民收入渠道助力农民增产增收。";
  assert.equal(
    synthesizeGroundedAcademicJudgment("secondaryArguments", source),
    "文章进一步指出，数字乡村建设会通过破除区域信息壁垒、拓宽农民收入渠道推动农民增产增收。",
  );
});

test("证据定位必须保留否定词，不能把未发现替代关系改写成正向关系", () => {
  const source = "实证分析并未发现农业生产与外出务工之间存在替代关系，而是通过增加潜在闲赋劳动力参与农业生产实现了就业机会的提升。";
  const finding = synthesizeGroundedAcademicJudgment("mainFindings", source, {
    title: "乡村数字化转型、就业机会选择与农民增收",
  });
  assert.match(finding, /不存在显著替代关系/);
  assert.match(finding, /潜在闲赋劳动力参与农业生产/);
  assert.doesNotMatch(finding, /显著提高潜在闲赋劳动力/);
});

test("冗长机制句会压缩为可读渠道而不照抄整段原文", () => {
  const source = "结果表明，数字素养通过促进家庭人力资本和社会资本积累的赋能效应以及助推家庭参与非农就业和金融市场投资的配置效应两条路径提高居民家庭收入流动性。";
  const finding = synthesizeGroundedAcademicJudgment("mainFindings", source);
  assert.equal(
    finding,
    "本文发现，数字素养主要经由人力资本积累、社会资本积累、非农就业、金融投资参与，进而提高居民家庭收入流动性。",
  );
});

test("机制提示语不会重复进入学术结论，中心主张不会保留完成体病句", () => {
  const source = "机制分析结果表明，数字素养主要通过人力资本积累、社会资本积累、非农就业和金融投资参与提高居民家庭收入流动性。";
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainFindings", source),
    "本文发现，数字素养主要经由人力资本积累、社会资本积累、非农就业、金融投资参与，进而提高居民家庭收入流动性。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainArguments", "研究发现，数字素养提高了居民家庭收入流动性。"),
    "文章的核心主张是：数字素养是提高居民家庭收入流动性的重要影响因素。",
  );
});

test("同一框架类原文会生成论文自己的中心主张", () => {
  const source = "本文以县级行政区域为基本单元，将乡村数字化与农村居民的就业选择以及农民收入纳入一个框架，这是对现阶段农村发展研究的一个有益尝试，能够更完整地理解数字经济作用于农村发展、农民收入的途径和机制。";
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainArguments", source),
    "文章的核心主张是：应把乡村数字化、农村居民的就业选择与农民收入置于同一分析框架，识别数字经济作用于农村发展、农民收入的具体途径和机制。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainArguments",
      "本文的创新性体现在研究视角上，将乡村数字化发展和个体就业机会选择、农户增收纳入一个框架内讨论。",
    ),
    "文章的核心主张是：应把乡村数字化发展、个体就业机会选择与农户增收置于同一分析框架，梳理三者之间的关联及其作用机制。",
  );
});

test("文献综述中他人研究的发现不能冒充本文中心观点", () => {
  const sourceText = "例如，田某和张某基于双重差分法发现数字经济能够显著促进非农就业；本文以县级行政区域为基本单元，将乡村数字化与农村居民的就业选择以及农民收入纳入一个框架，能够更完整地理解数字经济作用于农村发展、农民收入的途径和机制。";
  const oldSuggestion = "作者的核心观点可概括为：数字化作用需要从技术能力、产业组织、治理体系和农民主体能力几个方面理解。";
  const review = sanitizeKeyInfoPayloadGrounding(
    { mainArguments: oldSuggestion, sources: { mainArguments: { suggestion: oldSuggestion, sourceText, suggestionType: "reviewable_evidence_judgment", reviewStatus: "needs_human_review" } } },
    { title: "乡村数字化转型、就业机会选择与农民增收", sourceText },
  );
  assert.match(review.payload.mainArguments, /乡村数字化.*就业选择.*农民收入/);
  assert.doesNotMatch(review.payload.mainArguments, /促进非农就业的重要条件/);
  assert.doesNotMatch(review.payload.sources.mainArguments.sourceText, /田某和张某/);
});

test("通用框架引入原文没有的维度时必须降级", () => {
  const sourceText = "本文将乡村数字化、农村居民就业选择和农民收入纳入同一框架，分析数字经济影响农村发展的途径。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainArguments: "作者的核心观点可概括为：文章主张，数字化对乡村发展的作用需要同时从技术能力、产业组织、治理体系和农民主体能力几个方面理解。",
      sources: {
        mainArguments: {
          suggestion: "作者的核心观点可概括为：文章主张，数字化对乡村发展的作用需要同时从技术能力、产业组织、治理体系和农民主体能力几个方面理解。",
          sourceText,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    { title: "乡村数字化转型、就业机会选择与农民增收", abstract: sourceText, sourceText },
  );
  assert.equal(
    review.payload.mainArguments,
    "文章的核心主张是：应把乡村数字化、农村居民就业选择与农民收入置于同一分析框架，梳理三者之间的关联及其作用机制。",
  );
  assert.equal(review.payload.sources.mainArguments.reviewStatus, "needs_human_review");
  assert.equal(review.payload.sources.mainArguments.sourceSection, "摘要");
});

test("强结果证据可以形成与结论区分开的中心主张", () => {
  const suggestion = synthesizeGroundedAcademicJudgment(
    "mainArguments",
    "研究发现，数字乡村建设能有效提升农户收入水平。",
  );
  assert.match(suggestion, /核心主张/);
  assert.match(suggestion, /数字乡村建设/);
  assert.match(suggestion, /农户收入水平/);
  assert.doesNotMatch(suggestion, /^研究发现/);
});

test("英文结果句只在可准确翻译时形成中文判断", () => {
  assert.equal(
    synthesizeGroundedAcademicJudgment(
      "mainFindings",
      "The results show that precipitation, temperature, and humidity significantly impact agricultural green total factor productivity.",
    ),
    "本文发现，降水、温度和湿度会显著影响农业绿色全要素生产率。",
  );
  assert.equal(
    synthesizeGroundedAcademicJudgment("mainFindings", "The paper discusses several important issues in modern agriculture."),
    "",
  );
});

test("英文机制句会形成有信息增量的次要观点", () => {
  const source = "The mechanism test shows that climate change affects agricultural green total factor productivity through output, input, and structure effects.";
  const suggestion = synthesizeGroundedAcademicJudgment("secondaryArguments", source);
  assert.equal(
    suggestion,
    "文章进一步指出，气候变化会通过产出效应、投入效应和生产结构效应影响农业绿色全要素生产率。",
  );
  assert.equal(doesEvidenceSupportField("secondaryArguments", suggestion, source), true);
});

test("只重复题名的次要观点会被语义门拦截并由机制判断替换", () => {
  const source = "The mechanism test shows that climate change affects agricultural green total factor productivity through output, input, and structure effects.";
  const weakSuggestion = "围绕‘气候变化与农业绿色全要素生产率’，文章还提示关注气候变化对农业绿色全要素生产率的影响。";
  assert.match(academicJudgmentSpecificityIssue("secondaryArguments", weakSuggestion, source), /重复研究主题|关键机制维度/);
  assert.equal(doesEvidenceSupportField("secondaryArguments", weakSuggestion, source), false);

  const review = sanitizeKeyInfoPayloadGrounding(
    {
      secondaryArguments: weakSuggestion,
      sources: {
        secondaryArguments: {
          suggestion: weakSuggestion,
          sourceText: source,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    {
      title: "The impact of climate change on China's agricultural green total factor productivity",
      abstract: source,
      sourceText: source,
    },
  );
  assert.match(review.payload.secondaryArguments, /产出效应、投入效应和生产结构效应/);
  assert.equal(review.payload.sources.secondaryArguments.evidenceConfidence, 0.78);
});

test("研究方法只从本文自述句提取，不把他人研究中的 DID 当成本研究方法", () => {
  const inferred = inferGroundedResearchMethods({
    sourceText: "已有研究采用双重差分模型评估政策效果。本文使用问卷调查数据，并通过 Probit 模型分析农户选择。",
  });
  assert.ok(inferred);
  assert.match(inferred.method, /问卷调查/);
  assert.match(inferred.method, /Probit 模型/);
  assert.doesNotMatch(inferred.method, /双重差分/);
  assert.doesNotMatch(inferred.sourceText, /已有研究/);
});

test("摘要明确写出的数据和模型可以形成可核对方法建议", () => {
  const inferred = inferGroundedResearchMethods({
    abstract: "本文基于2011—2023年省级面板数据，采用双重差分模型和固定效应模型识别数字乡村试点的收入效应。",
  });
  assert.ok(inferred);
  assert.match(inferred.method, /面板数据分析/);
  assert.match(inferred.method, /双重差分 DID/);
  assert.match(inferred.method, /固定效应模型/);
  assert.equal(inferred.sourceSection, "摘要");
});

test("题名明确写出 CiteSpace 时不吸收参考文献标题里的 DID 和面板模型", () => {
  const inferred = inferGroundedResearchMethods({
    title: "国内农民增收研究的热点与趋势——基于CiteSpace的知识图谱分析",
    sourceText: "示范政策促进农民增收吗——基于多时点 DID 的实证检验。财政依赖、数字普惠金融与农民增收——基于县域面板数据的实证分析。",
  });
  assert.ok(inferred);
  assert.equal(inferred.method, "CiteSpace 知识图谱分析");
  assert.equal(inferred.sourceSection, "题名");
});

test("CiteSpace 文献的数据来源会整理为数据库年份和最终文献数，而不是复制解释句", () => {
  const title = "国内农民增收研究的热点与趋势——基于CiteSpace的知识图谱分析";
  const abstract = "本文基于 CiteSpace 知识图谱分析，对 2002—2023 年中国知网核心数据库中农民增收相关文献进行梳理。";
  const sourceText = `${abstract} 检索来源类别限定为中文核心和 CSSCI。初步检索得到 3668 篇论文，筛选后最终纳入 782 篇有效文献。`;
  const inferred = inferGroundedDataSources({ title, abstract, sourceText });
  assert.ok(inferred);
  assert.equal(inferred.dataSource, "2002—2023 年中国知网中文核心/CSSCI期刊中的 782 篇农民增收研究文献");
  assert.match(inferred.sourceText, /中国知网/);
  assert.match(inferred.sourceText, /782 篇有效文献/);
  assert.equal(looksLikeNarrativeDataSource(inferred.dataSource), false);
});

test("多数据集实证文献会保留年份和数据集名称，不退化成数量碎片", () => {
  const inferred = inferGroundedDataSources({
    title: "数字经济如何促进农户增收？——来自农村电商发展的证据",
    sourceText: "文章基于 2017 年中国家庭金融调查数据和阿里研究院农村电商发展数据，发现农村电商发展能够显著提升农户收入。",
  });
  assert.ok(inferred);
  assert.equal(inferred.dataSource, "2017 年 中国家庭金融调查 CHFS、阿里研究院农村电商发展数据");
});

test("题名中的试点组织数量会组成完整案例来源", () => {
  const inferred = inferGroundedDataSources({
    title: "发展新型农产品流通组织的内在逻辑和实践探索——基于我国70个农业社会化服务创新试点组织的证据",
  });
  assert.ok(inferred);
  assert.equal(inferred.dataSource, "70 个农业社会化服务创新试点组织案例材料");
});

test("双栏 OCR 打乱括号时仍能识别省级面板数据", () => {
  const result = inferGroundedDataSources({
    title: "乡村数字基础设施发展赋能农民增收研究",
    abstract: "本文探讨乡村数字基础设施发展赋能农民增收问题。",
    sourceText: "(三)数据来源 本文拟选取 2011-2022 年中国 30 个省 (自治着经济社会的发展,邮电历史数据难以影响近几年区、直辖市)的面板数据。各省相关指标来自统计年鉴。",
  });
  assert.equal(result?.dataSource, "2011—2022 年中国 30 个省（自治区、直辖市）面板数据");
  assert.equal(result?.sourceSection, "PDF 提取文本");
});

test("从试点池选取案例时记录实际考察案例，而不是候选池数量", () => {
  const inferred = inferGroundedDataSources({
    title: "我国农民数字素养的培育路径与优化策略——基于四个首批国家数字乡村试点的考察",
    sourceText: "为覆盖不同数字素养发展水平的区域，本研究从已经完成终期评估的首批国家级数字乡村117个试点中选择调研对象，分别选取贵州省息烽县、云南省楚雄市和浙江省德清县、上海市浦东新区作为考察案例，于2023年6-7月进行实地调研。",
  });
  assert.ok(inferred);
  assert.equal(inferred.dataSource, "4 个数字乡村试点案例的实地调研材料（2023 年 6—7 月）");
});

test("解释布拉德福定律的长句不能被当成结构化数据来源", () => {
  assert.equal(
    looksLikeNarrativeDataSource("数据来源与处理根据布拉德福文献离散定律，大部分专业文献尤其是重点文献往往集中刊载于核心期刊，能集中反映学科发展情况"),
    true,
  );
});

test("未来研究建议、参考文献和致谢中的调查不能冒充本文数据来源", () => {
  assert.equal(
    inferGroundedDataSources({
      title: "农民合作社数智化转型的多重困境及其优化路径",
      sourceText: "未来研究可进一步通过跨区域案例比较和大规模问卷调查，系统分析不同地区的关键因素。",
    }),
    null,
  );
  assert.equal(
    inferGroundedDataSources({
      title: "农业社会化服务政策演化",
      sourceText: "张三（2019）基于河南省3863户农户调查数据开展研究。感谢课题组参与案例调查。",
    }),
    null,
  );
});

test("本文明确自述的调查或面板数据仍能形成结构化来源", () => {
  const survey = inferGroundedDataSources({
    abstract: "本文以中国农民为研究对象，在四个省开展风险游戏及实地调查。",
  });
  assert.ok(survey);
  assert.match(survey.dataSource, /问卷\/调查数据/);
  const panel = inferGroundedDataSources({
    title: "农民从高铁开通中受益了吗——基于县域面板数据的实证",
  });
  assert.ok(panel);
  assert.match(panel.dataSource, /县域面板数据/);
});

test("六省肉鸡调研不会丢掉 251 户样本数量", () => {
  const sourceText = "摘要：本文基于山东、河南、河北、安徽、广西以及云南6省（区）共251个肉鸡养殖场户的微观调研数据，对肉鸡粪便资源化利用进行分析。";
  const result = inferGroundedDataSources({ sourceText });
  assert.ok(result);
  assert.match(result.dataSource, /251 户肉鸡养殖场户微观调研数据/);
  assert.match(result.dataSource, /山东、河南、河北、安徽、广西、云南/);
});

test("正文抽样步骤不能覆盖摘要明确给出的 540 份养殖户数据", () => {
  const abstract = "为了回答这些问题，本文基于交易成本理论构建分析框架，利用四川省540份生猪规模养殖户数据，实证检验外包处理行为。";
  const sourceText = `${abstract} 最终选取若干地区，并在每个县随机选取4-5个乡镇，每个乡镇抽取20-25户养殖户开展问卷调查。`;
  const result = inferGroundedDataSources({ abstract, sourceText });
  assert.ok(result);
  assert.equal(result.dataSource, "四川省 540 份生猪规模养殖户数据");
});

test("未写地区的明确问卷数量不会让批量识别崩溃", () => {
  const abstract = "本研究利用540份农户问卷数据检验服务采纳行为。";
  const result = inferGroundedDataSources({ abstract });
  assert.ok(result);
  assert.equal(result.dataSource, "540 份农户问卷数据");
});

test("题名明示的十五省调查数据不会被清空", () => {
  const inferred = inferGroundedDataSources({
    title: "农户对农业社会化服务的需求优先序研究——基于15省微观调查数据的分析",
  });
  assert.ok(inferred);
  assert.equal(inferred.dataSource, "15 省微观调查数据");
  assert.equal(inferred.sourceSection, "题名");
});

test("岗位招聘信息不能因计量单位为份而被写成问卷", () => {
  const inferred = inferGroundedDataSources({
    abstract: "本文基于2014—2022年企业招聘数据，共获得12189份岗位招聘信息，并分析智慧农业政策的人才需求效应。",
  });
  assert.ok(inferred);
  assert.match(inferred.dataSource, /12189 份招聘信息样本/);
  assert.doesNotMatch(inferred.dataSource, /问卷/);
});

test("历史 CiteSpace 卡片中的面板数据会被明确文献样本来源替换", () => {
  const title = "国内农民增收研究的热点与趋势——基于CiteSpace的知识图谱分析";
  const abstract = "本文基于 CiteSpace 知识图谱分析，对 2002—2023 年中国知网核心数据库中农民增收相关文献进行梳理。";
  const sourceText = `${abstract} 文献类型限定为中文核心与 CSSCI，筛选后最终纳入 782 篇有效文献。`;
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      dataSources: "面板数据",
      sources: { dataSources: { suggestion: "面板数据", sourceText: "根据布拉德福定律筛选核心期刊。", evidenceConfidence: 0.68 } },
    },
    { title, abstract, sourceText },
  );
  assert.equal(review.payload.dataSources, "2002—2023 年中国知网中文核心/CSSCI期刊中的 782 篇农民增收研究文献");
  assert.match(review.payload.sources.dataSources.sourceText, /782 篇有效文献/);
  assert.ok(review.relocatedFields.includes("dataSources"));
});

test("已定位来源但没有 AI 判断时必须降级，不能留下空白可采纳状态", () => {
  const normalized = normalizeKeyInfoSourceLifecycle("mainFindings", {
    suggestion: "",
    provisionalSuggestion: "",
    sourceText: "结果表明，数字乡村建设显著提高了农户收入。",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
  });
  assert.equal(normalized.changed, true);
  assert.equal(normalized.clearField, true);
  assert.equal(normalized.source.suggestionType, "no_safe_suggestion");
  assert.equal(normalized.source.reviewStatus, "blocked");
  assert.match(normalized.source.diagnostic, /没有形成可供用户核对/);
});

test("an exact English evidence sentence can retain a separate Chinese AI judgment", () => {
  const evidence = "Results indicated that adoption of manure treatment technologies remained limited on the surveyed farms.";
  const suggestion = "本文的可靠结论可概括为：受访养殖场对粪肥处理技术的实际采纳程度仍然较低。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: suggestion,
      sources: {
        mainFindings: {
          suggestion,
          sourceText: evidence,
          evidenceOrigin: "ai_exact_quote",
          aiEvidencePair: true,
          evidenceConfidence: 0.9,
          suggestionType: "reviewable_evidence_judgment",
          reviewStatus: "needs_human_review",
        },
      },
    },
    {
      title: "Barriers to manure treatment technology adoption",
      abstract: evidence,
      sourceText: evidence,
    },
  );
  assert.equal(review.payload.mainFindings, suggestion);
  assert.equal(review.payload.sources.mainFindings.sourceText, evidence);
  assert.notEqual(review.payload.sources.mainFindings.reviewStatus, "blocked");
});

test("a quantitative English finding can support a Chinese judgment without a Results-show prefix", () => {
  const evidence = "A large number of farmers (50 % of all farms) in Denmark collaborate to cope with mandatory environmental regulations that have been in place for over a decade.";
  const suggestion = "丹麦约一半农场通过合作处理粪肥，以适应持续收紧的环境规制。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: suggestion,
      sources: {
        mainFindings: {
          suggestion,
          sourceText: evidence,
          evidenceOrigin: "ai_exact_quote",
          aiEvidencePair: true,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    {
      title: "Understanding collaborative partnerships between farmers in Denmark",
      abstract: evidence,
      sourceText: evidence,
    },
  );
  assert.equal(review.payload.mainFindings, suggestion);
  assert.equal(review.payload.sources.mainFindings.sourceText, evidence);
  assert.notEqual(review.payload.sources.mainFindings.reviewStatus, "blocked");
});

test("an explicit supplement-to-models statement can support a Chinese contribution judgment", () => {
  const evidence = "These findings supplement the understanding based on existing spatial-economic models which only take into account economic criteria for decision-making concerning resource use.";
  const suggestion = "本文把社会关系和合作安排纳入解释，补充了仅依据经济标准配置资源的空间经济模型。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      academicContribution: suggestion,
      sources: {
        academicContribution: {
          suggestion,
          sourceText: evidence,
          evidenceOrigin: "ai_exact_quote",
          aiEvidencePair: true,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    {
      title: "Understanding collaborative partnerships between farmers in Denmark",
      abstract: evidence,
      sourceText: evidence,
    },
  );
  assert.equal(review.payload.academicContribution, suggestion);
  assert.equal(review.payload.sources.academicContribution.sourceText, evidence);
  assert.notEqual(review.payload.sources.academicContribution.reviewStatus, "blocked");
});

test("a cited finding from another study cannot become this paper's quotable statement", () => {
  const citedSentence = "Similar results from both conventional and organic farming systems were found in Sweden (Andersson et al. 2005).";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      quotableStatements: citedSentence,
      sources: {
        quotableStatements: {
          suggestion: citedSentence,
          sourceText: citedSentence,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    {
      title: "Understanding collaborative partnerships between farmers in Denmark",
      sourceText: citedSentence,
    },
  );
  assert.equal(review.payload.quotableStatements, "");
  assert.equal(review.payload.sources.quotableStatements.reviewStatus, "blocked");
  assert.match(review.payload.sources.quotableStatements.diagnostic, /他人研究|引文|参考文献/);
});

test("English thesis abstracts expose registry, survey, respondent, and multivariate method evidence", () => {
  const abstract = [
    "The extent of collaborative arrangements was explored at national scale using registry data.",
    "Based on this analysis, a sample of 1,500 manure exporters was selected for a survey.",
    "Multivariate analysis (multiple correspondence analysis and cluster analysis) of 644 respondents was used to identify specific types of arrangements.",
  ].join(" ");
  const data = inferGroundedDataSources({ abstract });
  assert.ok(data);
  assert.match(data.dataSource, /登记数据/);
  assert.match(data.dataSource, /1,500 个调查抽样单位/);
  assert.match(data.dataSource, /644 名有效受访者问卷数据/);
  assert.match(data.sourceText, /^The extent of collaborative arrangements/);
  assert.equal(doesEvidenceSupportField("dataSources", data.dataSource, data.sourceText), true);

  const methods = inferGroundedResearchMethods({ abstract });
  assert.ok(methods);
  assert.match(methods.method, /登记数据分析/);
  assert.match(methods.method, /问卷调查/);
  assert.match(methods.method, /多元对应分析/);
  assert.match(methods.method, /聚类分析/);

  const longAbstract = `${"Background context without method claims. ".repeat(18)} ${abstract}`;
  const methodsAfterLongLead = inferGroundedResearchMethods({ abstract: longAbstract });
  assert.ok(methodsAfterLongLead);
  assert.match(methodsAfterLongLead.method, /登记数据分析/);
  assert.match(methodsAfterLongLead.method, /多元对应分析/);
  assert.match(methodsAfterLongLead.method, /聚类分析/);
});

test("a contribution sentence is not misclassified as this paper's main finding", () => {
  const evidence = "These findings supplement the understanding based on existing spatial-economic models which only take into account economic criteria.";
  assert.equal(
    doesEvidenceSupportField("mainFindings", "本文发现，社会关系会影响农户合作安排。", evidence),
    false,
  );
});

test("a third-person cited finding cannot become this paper's secondary argument", () => {
  const evidence = "They found that organic farmers were more likely to collaborate with neighbours.";
  const suggestion = "有机农户更倾向于与邻居开展合作。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      secondaryArguments: suggestion,
      sources: {
        secondaryArguments: {
          suggestion,
          sourceText: evidence,
          evidenceOrigin: "ai_exact_quote",
          aiEvidencePair: true,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    { title: "Understanding collaborative partnerships between farmers", sourceText: evidence },
  );
  assert.equal(review.payload.secondaryArguments, "");
  assert.equal(review.payload.sources.secondaryArguments.reviewStatus, "blocked");
  assert.match(review.payload.sources.secondaryArguments.diagnostic, /他人研究|转述/);
});

test("a cited contribution cannot become this paper's own argument or innovation", () => {
  const evidence = "Nonaka et al. (1995) found that organizational knowledge creation depends on tacit and explicit knowledge conversion.";
  assert.equal(
    doesEvidenceSupportField(
      "mainArguments",
      "组织知识创造依赖隐性知识与显性知识之间的转换。",
      evidence,
    ),
    false,
  );
  assert.equal(
    doesEvidenceSupportField(
      "innovations",
      "本文揭示了隐性知识与显性知识转换的知识创造机制。",
      evidence,
    ),
    false,
  );
});

test("a Chinese literature-review attribution cannot become this paper's main argument", () => {
  const evidence = "日本学者野中郁次郎揭示了显性知识与隐性知识的 4 种转换关系：群化、外化、融合和内化（Nonaka and Takeuchi, 1995）。";
  assert.equal(
    doesEvidenceSupportField(
      "mainArguments",
      "作者的核心观点可概括为：显性知识与隐性知识存在群化、外化、融合和内化四种转换关系。",
      evidence,
    ),
    false,
  );
});

test("an academic-field summary cannot become this paper's secondary argument", () => {
  const evidence = "在路径研究中，学界强调通过完善政策制度、加大科技投入与促进数字化转型来培育农业新质生产力（贺娜等，2025）。";
  assert.equal(
    doesEvidenceSupportField(
      "secondaryArguments",
      "文章进一步指出，应通过政策制度、科技投入和数字化转型培育农业新质生产力。",
      evidence,
    ),
    false,
  );
});

test("research region is inferred from a traceable English abstract before title fallback", () => {
  const abstract = "A national survey in Denmark examined collaborative arrangements among 644 farm respondents.";
  const result = inferGroundedResearchRegion({
    title: "Understanding collaborative partnerships between farmers in Denmark",
    abstract,
  });
  assert.ok(result);
  assert.equal(result.region, "丹麦");
  assert.equal(result.sourceSection, "摘要");
  assert.equal(result.sourceText, abstract);
});

test("English face-to-face interviews expose owned sample data and interview method", () => {
  const abstract = "We conducted face-to-face interviews with 338 intensive livestock farmers in China.";
  const data = inferGroundedDataSources({ abstract });
  assert.ok(data);
  assert.match(data.dataSource, /338 名集约化畜禽养殖户面对面访谈数据/);
  assert.equal(data.sourceText, abstract);
  assert.equal(doesEvidenceSupportField("dataSources", data.dataSource, data.sourceText), true);

  const methods = inferGroundedResearchMethods({ abstract });
  assert.ok(methods);
  assert.match(methods.method, /访谈研究/);
  assert.equal(methods.sourceText, abstract);
});

test("English interview participants become a bounded research object rather than a stale region template", () => {
  const abstract = "We conducted face-to-face interviews with 338 intensive livestock farmers in China.";
  const object = inferGroundedResearchObject({ abstract });
  assert.ok(object);
  assert.equal(object.researchObject, "中国集约化畜禽养殖户");
  assert.equal(object.sourceText, abstract);
  assert.equal(doesEvidenceSupportField("researchObject", object.researchObject, object.sourceText), true);
});

test("funding and references cannot masquerade as this paper's research method", () => {
  const polluted = "Funding: This work was supported by the foundation. Supplementary information is available. References Aguirre et al. used survey data to study adoption.";
  assert.equal(inferGroundedResearchMethods({ sourceText: polluted }), null);
});

test("specific Chinese sample provinces outrank a broad China region", () => {
  const abstract = [
    "We conducted face-to-face interviews with 338 intensive livestock farmers in China.",
    "We selected dairy, pig, and poultry farms from two livestock-dense provinces (Hebei and Shandong) using stratified random sampling.",
  ].join(" ");
  const result = inferGroundedResearchRegion({ abstract });
  assert.ok(result);
  assert.equal(result.region, "中国河北省和山东省");
  assert.match(result.sourceText, /Hebei and Shandong/);
});

test("specific provinces in the methods section outrank broad China wording in the abstract", () => {
  const abstract = "We conducted face-to-face interviews with 338 intensive livestock farmers in China.";
  const sourceText = "To test these hypotheses, we selected dairy, pig, and poultry farms from two livestock-dense provinces (Hebei and Shandong) by using a stratified random sampling approach.";
  const result = inferGroundedResearchRegion({ abstract, sourceText });
  assert.ok(result);
  assert.equal(result.region, "中国河北省和山东省");
  assert.equal(result.sourceText, sourceText);
  assert.equal(doesEvidenceSupportField("researchRegion", result.region, result.sourceText), true);
});

test("extended TPB theory keeps the extended-framework sentence as its own evidence", () => {
  const sourceText = [
    "The general objective of our study was to apply the theory of planned behaviour (TPB) to understand farmers' perceptions.",
    "The extended TPB framework proved applicable and useful in identifying drivers and barriers.",
  ].join(" ");
  const result = inferGroundedTheoreticalBases({ sourceText });
  assert.ok(result);
  assert.equal(result.theoreticalBases, "拓展计划行为理论（TPB）");
  assert.equal(result.sourceText, "The extended TPB framework proved applicable and useful in identifying drivers and barriers.");
});

test("an owned extended TPB framework is extracted while a cited TPB reference is ignored", () => {
  const owned = "The questionnaires were designed based on the TPB, and the extended TPB framework proved applicable and useful for explaining adoption barriers.";
  const result = inferGroundedTheoreticalBases({ abstract: owned });
  assert.ok(result);
  assert.equal(result.theoreticalBases, "拓展计划行为理论（TPB）");
  assert.equal(result.sourceText, owned);
  assert.equal(doesEvidenceSupportField("theoreticalBases", result.theoreticalBases, result.sourceText), true);

  const cited = "Ajzen et al. (1991) used the theory of planned behavior to explain individual decisions.";
  assert.equal(inferGroundedTheoreticalBases({ sourceText: cited }), null);
});

test("explicit TPB hypotheses expose core variables with the original hypothesis as evidence", () => {
  const evidence = "We hypothesized that farmers' behavior is differentially influenced by their perceptions of outcomes, social referents, and controlling factors of the manure management techniques, and by farm and farmers' characteristics.";
  const result = inferGroundedCoreVariables({ abstract: evidence });
  assert.ok(result);
  assert.match(result.coreVariables, /粪便处理技术采纳行为/);
  assert.match(result.coreVariables, /结果感知/);
  assert.match(result.coreVariables, /社会参照/);
  assert.match(result.coreVariables, /感知行为控制/);
  assert.equal(result.sourceText, evidence);
  assert.equal(doesEvidenceSupportField("coreVariables", result.coreVariables, result.sourceText), true);
});

test("owned sampling prose exposes questionnaire, interview, and stratified sampling methods", () => {
  const sourceText = [
    "To test these hypotheses, we developed questionnaires based on the TPB and selected medium to large-size dairy, pig, and poultry farms from two livestock-dense provinces (Hebei and Shandong) by using a stratified random sampling approach.",
    "Face-to-face interviews were conducted with the farmers in 2018 and 2019.",
  ].join(" ");
  const result = inferGroundedResearchMethods({ sourceText });
  assert.ok(result);
  assert.match(result.method, /问卷调查/);
  assert.match(result.method, /分层随机抽样/);
});

test("an AI finding cannot add statistics that are absent from its evidence sentence", () => {
  const evidence = "Results indicated that adoption was limited on surveyed farms (21% dairy farms and 0%-2% poultry farms).";
  assert.equal(
    doesEvidenceSupportField("mainFindings", "采纳率较低：奶牛场为21%，家禽场为0%-2%；氮循环率为15%-64%。", evidence),
    false,
  );
});

test("a generic limitation template is blocked even when it points to a real sentence", () => {
  const evidence = "However, the framework cannot be used to predict farmers' future behaviour.";
  const suggestion = "需要复核的局限性是：围绕“Operational costs and neglect of end”，文章自身的样本、数据、方法或外推边界仍需要在后续研究中进一步检验。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      limitations: suggestion,
      sources: {
        limitations: {
          suggestion,
          sourceText: evidence,
          evidenceOrigin: "ai_exact_quote",
          aiEvidencePair: true,
          evidenceConfidence: 0.9,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    { title: "Adoption barriers", abstract: evidence, sourceText: evidence },
  );
  assert.equal(review.payload.limitations, "");
  assert.equal(review.payload.sources.limitations.reviewStatus, "blocked");
  assert.match(review.payload.sources.limitations.diagnostic, /通用局限性模板/);
});

test("a paper title cannot be relocated as evidence for a future direction", () => {
  const title = "Future pathways for manure management partnerships";
  const suggestion = "未来应发展粪肥管理伙伴关系。";
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      futureDirections: suggestion,
      sources: {
        futureDirections: {
          suggestion,
          sourceText: "missing evidence",
          evidenceConfidence: 0.7,
          suggestionType: "evidence_backed_judgment",
          reviewStatus: "ready_for_review",
        },
      },
    },
    { title, sourceText: title },
  );
  assert.equal(review.payload.futureDirections, "");
  assert.notEqual(review.payload.sources.futureDirections.sourceText, title);
});

test("Chinese manure-management gap judgment is supported by its English gap sentence", () => {
  const evidence = "However, the drivers of and barriers to improving manure management and recycling are not well understood.";
  const suggestion = "可记录的研究空白是：既有研究尚未充分解释改善粪便管理与资源化利用的驱动因素和障碍。";
  assert.equal(doesEvidenceSupportField("researchGaps", suggestion, evidence), true);
});

test("Chinese future direction is supported by its English further-research sentence", () => {
  const evidence = "Further research should evaluate the impact of the suggested changes for livestock farmers and the actual use of manure treatment techniques.";
  const suggestion = "后续可发展方向是：进一步评估所建议的政策调整对养殖户以及粪便处理技术实际使用的影响。";
  assert.equal(doesEvidenceSupportField("futureDirections", suggestion, evidence), true);
});

test("Chinese adoption-rate finding is supported by its English quantitative result", () => {
  const evidence = "Results indicated that the actual adoption of manure treatment techniques was limited on the surveyed farms (21% dairy farms, 0%–2% poultry farms; other farms were either not equipped with these techniques or the techniques were not used).";
  const suggestion = "本文的可靠结论可概括为：粪便处理技术的实际采纳率较低，奶牛场为 21%，家禽场为 0%–2%。";
  assert.equal(doesEvidenceSupportField("mainFindings", suggestion, evidence), true);
});

test("concise Chinese adoption finding remains supported by the full English result", () => {
  const evidence = "Results indicated that the actual adoption of manure treatment techniques was limited on the surveyed farms (21% dairy farms, 0%–2% poultry farms; other farms were either not equipped with these techniques or the techniques were not used).";
  const suggestion = "实际采纳率有限：奶牛场21%，家禽场0%-2%；其他养殖场未配备或未使用相关技术。";
  assert.equal(doesEvidenceSupportField("mainFindings", suggestion, evidence), true);
});

test("Chinese prediction limitation is supported by its exact English limitation", () => {
  const evidence = "However, the framework cannot be used to predict farmers' future behaviour.";
  const suggestion = "该框架无法用于预测养殖户的未来行为。";
  assert.equal(doesEvidenceSupportField("limitations", suggestion, evidence), true);
});

test("Chinese manure-adoption barrier judgment is supported by its English result", () => {
  const evidence = "High operation cost, low benefit-cost ratios, technical failures, and lack of a functioning manure market were identified as main barriers.";
  const suggestion = "作者的核心观点可概括为：高运营成本、较低成本收益比、技术故障和缺少有效粪肥市场，是阻碍养殖场采用粪便处理技术的主要因素。";
  assert.equal(doesEvidenceSupportField("mainArguments", suggestion, evidence), true);
});

test("mathematical programming papers are classified and grounded as empirical optimization studies", () => {
  const abstract = [
    "Exporting northwest Arkansas excess turkey and broiler litter to partially fertilize nutrient-deficient cropland in eastern Arkansas can be more cost effective than chemical fertilizer only.",
    "Rice allows greater savings according to a mathematical programming model implemented in General Algebraic Modeling System (GAMS).",
  ].join(" ");
  assert.equal(classifyPaperEvidenceMode({ title: "How Far Can Poultry Litter Go?", sourceText: abstract }), "empirical");

  const methods = inferGroundedResearchMethods({ sourceText: abstract });
  assert.ok(methods);
  assert.match(methods.method, /数学规划模型/);
  assert.equal(doesEvidenceSupportField("researchMethods", "数学规划模型（GAMS）", methods.sourceText), true);

  const region = inferGroundedResearchRegion({ sourceText: abstract });
  assert.ok(region);
  assert.equal(region.region, "美国阿肯色州西北部和东部");

  const object = inferGroundedResearchObject({ sourceText: abstract });
  assert.ok(object);
  assert.equal(object.researchObject, "过剩禽粪跨区域运输与耕地养分替代方案");
  assert.equal(doesEvidenceSupportField("researchObject", object.researchObject, object.sourceText), true);
});

test("English poultry-litter evidence supports concise Chinese topic and contribution judgments", () => {
  const topicEvidence = "How Far Can Poultry Litter Go? A New Technology for Litter Transport";
  assert.equal(doesEvidenceSupportField("researchTopic", "禽粪运输成本与运输技术选择", topicEvidence), true);

  const argumentEvidence = "Exporting excess poultry litter can be more cost effective than chemical fertilizer only, given current high fertilizer prices.";
  assert.equal(doesEvidenceSupportField("mainArguments", "在化肥价格较高时，跨区域运输过剩禽粪替代部分化肥具有成本效益。", argumentEvidence), true);

  const contributionEvidence = "Innovations in the present study include a comparison of marketing loose raw litter and plastic-wrapped baled litter, and a comparison of transport costs between truck and a combination of truck and barge.";
  assert.equal(doesEvidenceSupportField("innovations", "本文比较散装与打包禽粪，并比较卡车与卡车-驳船组合的运输成本。", contributionEvidence), true);
});

test("agricultural census prose is recognized as an owned data source", () => {
  const sourceText = "Crop acreage at each county market was obtained from the 2002 Census of Agriculture.";
  const data = inferGroundedDataSources({ sourceText });
  assert.ok(data);
  assert.match(data.dataSource, /农业普查县级作物种植面积数据/);
  assert.equal(data.sourceText, sourceText);
  assert.equal(doesEvidenceSupportField("dataSources", data.dataSource, data.sourceText), true);
});

test("a cost-minimization objective is not mislabeled as a formal theory", () => {
  assert.equal(doesEvidenceSupportField("theoreticalBases", "成本最小化理论", "The model applies cost minimization."), false);
});

test("optimization studies expose model dimensions and do not invent theory or hypotheses", () => {
  const sourceText = [
    "The objective of the model is to minimize the cost of supplying nutrients to crops in eastern Arkansas.",
    "In the optimization we evaluate loose raw litter and litter that has been compressed and plastic-wrapped into bales; we analyze transportation using truck-only vs. a truck-barge combination.",
    "Cost savings are greater if litter is baled in ultraviolet resistant plastic and transported via truck, since backhaul opportunities reduce truck rates, or alternatively, if raw litter is shipped via a truck-barge combination.",
    "Results indicate that poultry litter export is cost efficient under all scenarios with the exception of really low chemical fertilizer prices.",
    "Innovations in the present study include a comparison of marketing loose raw litter and plastic-wrapped baled litter, and a comparison of the transport and handling costs between truck and a combination of truck and barge.",
    "However, long-distance transportation of poultry litter will increase demand for fuel.",
    "An analysis of these benefits and costs is beyond the scope of this paper but should be pursued in further research.",
    "Some caveats in this research are that the litter baler is still under development and the costs and performance still have not been tested under actual production conditions.",
  ].join(" ");
  const profile = inferOptimizationStudyProfile({ title: "How Far Can Poultry Litter Go?", sourceText });
  assert.ok(profile);
  assert.match(profile.coreVariables.suggestion, /总成本/);
  assert.match(profile.secondaryArguments.suggestion, /卡车回程运输/);
  assert.match(profile.mainFindings.suggestion, /禽粪外运/);
  assert.match(profile.innovations.suggestion, /散装与打包禽粪/);
  assert.match(profile.limitations.suggestion, /实际生产条件/);
  assert.match(profile.futureDirections.suggestion, /新增燃料需求/);

  const review = sanitizeKeyInfoPayloadGrounding(
    {
      theoreticalBases: "成本最小化理论",
      researchHypotheses: "打包禽粪会降低总成本",
      sources: {
        theoreticalBases: { suggestion: "成本最小化理论", sourceText: profile.objective, evidenceConfidence: 0.76 },
        researchHypotheses: { suggestion: "打包禽粪会降低总成本", sourceText: profile.comparison, evidenceConfidence: 0.76 },
      },
    },
    { title: "How Far Can Poultry Litter Go?", sourceText },
  );
  assert.equal(review.payload.theoreticalBases, "");
  assert.equal(review.payload.sources.theoreticalBases.suggestionType, "not_applicable");
  assert.equal(review.payload.researchHypotheses, "");
  assert.equal(review.payload.sources.researchHypotheses.suggestionType, "not_applicable");
  assert.match(review.payload.coreVariables, /运输方式/);
  assert.match(review.payload.researchTopic, /禽粪跨区域运输/);
  assert.match(review.payload.mainArguments, /过剩禽粪外运/);
  assert.match(review.payload.mainFindings, /全部模拟情景/);
  assert.match(review.payload.secondaryArguments, /卡车-驳船联运/);
  assert.match(review.payload.academicContribution, /技术经济评价/);
  assert.match(review.payload.innovations, /运输和装卸成本/);
  assert.match(review.payload.limitations, /打包机仍处于开发阶段/);
  assert.match(review.payload.futureDirections, /新增燃料需求/);
  assert.equal(review.payload.sources.researchGaps.suggestionType, "not_applicable");
});

test("maintenance grounding does not reopen an assisted review that was explicitly closed", () => {
  const reviewedSource = {
    suggestion: "",
    sourceText: "",
    reviewStatus: "blocked",
    suggestionType: "no_safe_suggestion",
    reviewedBy: "codex_assisted_review",
    diagnostic: "Reviewed and closed because no source evidence was found.",
  };
  const review = sanitizeKeyInfoPayloadGrounding(
    { dataSources: "", sources: { dataSources: reviewedSource } },
    {
      title: "Agricultural social services: a theoretical analysis framework",
      abstract: "This paper develops a theoretical framework and does not report an empirical sample.",
    },
  );
  assert.equal(review.payload.sources.dataSources.reviewStatus, "blocked");
  assert.equal(review.payload.sources.dataSources.suggestionType, "no_safe_suggestion");
  assert.equal(review.payload.sources.dataSources.reviewedBy, "codex_assisted_review");
});

test("maintenance grounding preserves an evidence-backed assisted judgment in an optimization paper", () => {
  const finding = "Poultry litter export is cost efficient under all scenarios except at very low chemical fertilizer prices.";
  const evidence = "Results indicate that poultry litter export is cost efficient under all scenarios with the exception of really low chemical fertilizer prices.";
  const sourceText = [
    "The objective of the model is to minimize the cost of supplying nutrients to crops in eastern Arkansas.",
    "In the optimization we compare loose raw litter and plastic-wrapped baled litter transported by truck or a truck-barge combination.",
    evidence,
    "Innovations in the present study include a comparison of litter forms and transport modes.",
    "Some caveats are that the litter baler is still under development and has not been tested under production conditions.",
  ].join(" ");
  const review = sanitizeKeyInfoPayloadGrounding(
    {
      mainFindings: finding,
      sources: {
        mainFindings: {
          suggestion: finding,
          sourceText: evidence,
          reviewStatus: "confirmed",
          suggestionType: "evidence_backed_judgment",
          reviewedBy: "codex_assisted_review",
          evidenceConfidence: 0.9,
        },
      },
    },
    { title: "How Far Can Poultry Litter Go? A New Technology for Litter Transport", sourceText },
  );
  assert.equal(review.payload.mainFindings, finding);
  assert.equal(review.payload.sources.mainFindings.reviewStatus, "confirmed");
  assert.equal(review.payload.sources.mainFindings.reviewedBy, "codex_assisted_review");
});

test("faithful Chinese judgments remain grounded in English evidence across common agricultural-economics concepts", () => {
  assert.equal(
    doesEvidenceSupportField(
      "futureDirections",
      "未来研究需在县级等地方尺度细化结果，以支持全国范围实施。",
      "Future research would be required to refine the results on local scale (e.g. county) for a nation-wide implementation.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "价格下降会提高生物基肥料的采用概率。",
      "As expected, uptake increased as price decreased.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "不同资源禀赋农场之间的氮流组织差异大于地点之间的差异。",
      "The organisation of N flows differed more between farms of different resource endowments than across sites.",
    ),
    true,
  );
});

test("background expectations and incomplete H labels cannot masquerade as research hypotheses", () => {
  assert.equal(
    doesEvidenceSupportField("researchHypotheses", "价格下降会增加需求。", "As expected, uptake increased as price decreased."),
    false,
  );
  assert.equal(
    doesEvidenceSupportField("researchHypotheses", "基于分析，本文提出了假设 H1。", "Based on this analysis, the following hypothesis is proposed: H1."),
    false,
  );
  assert.equal(
    doesEvidenceSupportField(
      "researchHypotheses",
      "H1：数字素养会显著提高农户的资源化利用意愿。",
      "Hypothesis H1: Digital literacy has a significant positive impact on farmers' willingness to adopt manure resource utilization.",
    ),
    true,
  );
});

test("a judgment cannot add an unsupported number of modes", () => {
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "研究识别出三种整合模式，并发现农民的工作感知会影响种养结合实践。",
      "We show that farmer perceptions of work influence the implementation of crop-livestock integration practices.",
    ),
    false,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "研究识别出三种整合模式，并发现农民的工作感知会影响种养结合实践。",
      "We identified three modes and show that farmer perceptions of work influence the implementation of crop-livestock integration practices.",
    ),
    true,
  );
});

test("newly imported English papers keep faithful Chinese mentor-card judgments", () => {
  assert.equal(
    doesEvidenceSupportField(
      "researchHypotheses",
      "农户的粪便管理行为受到结果感知、社会参照、控制因素以及农场和农户特征的差异化影响。",
      "We hypothesized that farmers' behavior is differentially influenced by perceptions of outcomes, social referents, controlling factors, farm characteristics, and farmer characteristics.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "调查属性之外的其他重要属性使受访者继续使用现有肥料方案。",
      "Our results indicate that there are other important attributes beyond the ones in the survey that led respondents to stay with their current fertilizer regime.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainArguments",
      "回收全部排泄物可满足作物 75% 的氮需求和 81% 的磷需求，但会使钾需求过剩 67%。",
      "Recycling all excreta could meet up to 75% of crop nitrogen and 81% of phosphorus needs, but would exceed crop potassium needs by 67%.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "secondaryArguments",
      "不同粪污管理系统存在环境、社会和经济权衡，并取决于农场目标和优先事项。",
      "Different manure management systems have varying tradeoffs across environmental, social, and economic aspects and are individualized to a farm's goals and priorities.",
    ),
    true,
  );
  assert.equal(
    doesEvidenceSupportField(
      "mainFindings",
      "采用社会化服务处理粪污的农场，其农业绿色全要素生产率高 8.7%。",
      "Farms that utilize manure through social services achieve 8.7% higher agricultural green total factor productivity.",
    ),
    true,
  );
});

test("explicit variable definitions recover concise variable roles without flooding the card with controls", () => {
  const sourceText = [
    "2.2 变量定义",
    "(1)被解释变量。采用区县当期农民人均可支配收入，并进行 GDP 价格平减指数调整，以此衡量农民真实收入水平。",
    "(2)核心解释变量。以样本区县是否为数字乡村试点作为核心解释变量，若实施相关政策则界定为处理组。",
    "(3)机制变量。从打破信息壁垒和拓宽收入渠道两个层面，探究数字乡村建设促进农民增收的传导机制。",
    "(4)控制变量。使用 PM2.5、人力资本和公路密度作为控制变量。",
    "2.3 模型构建采用双重差分模型识别政策净效应。",
  ].join("\n");
  const result = inferGroundedCoreVariables({ sourceText });
  assert.ok(result);
  assert.match(result.coreVariables, /被解释变量：区县当期农民人均可支配收入/);
  assert.match(result.coreVariables, /核心解释变量：区县是否为数字乡村试点/);
  assert.match(result.coreVariables, /机制变量：信息壁垒、收入渠道/);
  assert.doesNotMatch(result.coreVariables, /PM2\.5|人力资本|公路密度/);
  assert.equal(doesEvidenceSupportField("coreVariables", result.coreVariables, result.sourceText), true);
});

test("explicit H labels recover author hypotheses without inventing significance or statistics", () => {
  const sourceText = [
    "1.2 研究假设",
    "数字技术能够突破传统生产要素约束并拓宽农民收入渠道。",
    "基于上述分析，提出如下假设：假设 H1：数字乡村建设以技术为核心驱动力，发挥政策引领与带动效应，促进农民增收。",
    "假设 H2：数字乡村建设发挥连接效应，破除信息壁垒并促进农民持续增收。",
  ].join("\n");
  const result = inferGroundedResearchHypothesis({ sourceText });
  assert.ok(result);
  assert.match(result.researchHypotheses, /H1：作者预期数字乡村建设以技术为驱动/);
  assert.match(result.researchHypotheses, /H2：作者预期数字乡村建设通过连接效应/);
  assert.doesNotMatch(result.researchHypotheses, /显著|\d+%/);
  assert.equal(doesEvidenceSupportField("researchHypotheses", result.researchHypotheses, result.sourceText), true);
  const review = sanitizeKeyInfoPayloadGrounding({ researchHypotheses: "", sources: {} }, { sourceText });
  assert.equal(review.payload.sources.researchHypotheses.suggestionType, "reviewable_evidence_judgment");
  assert.match(review.payload.researchHypotheses, /H1：作者预期/);
});

test("concise secondary mechanism judgments are not penalized by unrelated concepts in a broad evidence window", () => {
  const suggestion = "资源整合、分工协作、协同效应和利益联结，是保障双重组织化服务联合体运行的关键机制。";
  const source = [
    "双重组织化使服务获取价格降低、服务需求实现和服务供给效率提升。",
    "在此过程中，资源整合、分工协作、协同效应以及利益联结是保障服务联合体运行的重要机制。",
  ].join("");
  assert.equal(academicJudgmentSpecificityIssue("secondaryArguments", suggestion, source), "");
  assert.equal(doesEvidenceSupportField("secondaryArguments", suggestion, source), true);
});

test("background expectations remain blocked when the paper never states a research hypothesis", () => {
  const sourceText = "政策文件预计数字技术将拓宽农民收入渠道，后文采用面板模型检验政策效果。";
  assert.equal(inferGroundedResearchHypothesis({ sourceText }), null);
});
