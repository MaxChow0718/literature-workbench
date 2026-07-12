import { citationCompleteness, formatCitation, paperToBibTex, paperToRis } from "@/lib/citations";
import { derivePaperInsights, isReliableInsight, PENDING_REVIEW, type PaperInsights, UNRELIABLE_FINDING } from "@/lib/paper-insights";
import { safeCleanValue } from "@/lib/text-quality";

type ExportPaper = {
  id: string;
  title: string;
  abstract?: string | null;
  keywords?: string | null;
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  status?: string | null;
  ocrStatus?: string | null;
  pdfText?: string | null;
  extractedText?: string | null;
  researchTopic?: string | null;
  researchObject?: string | null;
  researchMethod?: string | null;
  researchRegion?: string | null;
  dataSources?: string | null;
  coreVariables?: string | null;
  researchHypotheses?: string | null;
  mainArguments?: string | null;
  secondaryArguments?: string | null;
  mainFindings?: string | null;
  academicContribution?: string | null;
  researchGaps?: string | null;
  futureDirections?: string | null;
  theoreticalBases?: string | null;
  innovations?: string | null;
  limitations?: string | null;
  quotableStatements?: string | null;
  relevanceToUser?: string | null;
  notes?: { title?: string | null; content: string; pageNumber?: number | null; noteType?: string | null }[];
  excerpts?: { content: string; pageNumber?: number | null; comment?: string | null; writingUse?: string | null }[];
  authors?: { author: { name: string } }[];
};

export function paperNotesMarkdown(paper: ExportPaper) {
  const notes = (paper.notes ?? []).filter((note) => note.noteType !== "ai_summary");
  const excerpts = paper.excerpts ?? [];
  const row = matrixExportRow(paper);
  return [
    `# ${paper.title}`,
    "",
    `- 年份：${paper.year ?? ""}`,
    `- 期刊：${paper.journal ?? ""}`,
    `- DOI：${paper.doi ?? ""}`,
    `- 关键词：${paper.keywords ?? ""}`,
    "",
    "## 摘要",
    paper.abstract ?? "",
    "",
    "## 关键阅读信息",
    `- 主题：${row.研究主题}`,
    `- 对象：${row.研究对象}`,
    `- 区域：${row.研究区域}`,
    `- 数据：${row.数据来源}`,
    `- 方法：${row.研究方法}`,
    `- 理论：${row.理论基础}`,
    `- 变量：${row.核心变量}`,
    `- 假设：${row.研究假设}`,
    `- 主要观点：${row.主要观点}`,
    `- 次要观点：${row.次要观点}`,
    `- 结论：${row.主要结论}`,
    `- 学术贡献：${row.学术贡献}`,
    `- 研究空白：${row.研究空白}`,
    `- 未来方向：${row.未来方向}`,
    `- 创新：${row.创新点}`,
    `- 局限：${row.局限性}`,
    "",
    "## 笔记",
    ...notes.map((note) => `- ${note.pageNumber ? `p.${note.pageNumber} ` : ""}${note.title ? `${note.title}: ` : ""}${note.content}`),
    "",
    "## 摘录",
    ...excerpts.map((excerpt) => `> ${excerpt.content}\n\n${excerpt.pageNumber ? `页码：${excerpt.pageNumber}\n` : ""}${excerpt.writingUse ? `用途：${excerpt.writingUse}\n` : ""}${excerpt.comment ? `备注：${excerpt.comment}\n` : ""}`),
    "",
    "## 参考文献",
    formatCitation(paper, "apa"),
    "",
    "## 引用完整性检查",
    citationCompletenessMarkdown([paper]),
    "",
    "> AI 生成或辅助整理内容需要人工复核，并保留原文来源。",
  ].join("\n");
}

export function literatureMatrixCsv(papers: ExportPaper[]) {
  const rows = [
    [
      "标题",
      "作者",
      "年份",
      "期刊",
      "可靠程度",
      "阅读摘要",
      "研究主题",
      "研究对象",
      "研究区域",
      "数据来源",
      "研究方法",
      "理论基础",
      "核心变量",
      "研究假设",
      "主要观点",
      "次要观点",
      "主要结论",
      "结论来源",
      "学术贡献",
      "研究空白",
      "未来方向",
      "创新点",
      "局限性",
      "可引用语句",
      "相关性",
      "建议动作",
      "DOI",
    ],
    ...papers.map((paper) => {
      const row = matrixExportRow(paper);
      return [
        row.标题,
        row.作者,
        String(row.年份 ?? ""),
        row.期刊,
        row.可靠程度,
        row.阅读摘要,
        row.研究主题,
        row.研究对象,
        row.研究区域,
        row.数据来源,
        row.研究方法,
        row.理论基础,
        row.核心变量,
        row.研究假设,
        row.主要观点,
        row.次要观点,
        row.主要结论,
        row.结论来源,
        row.学术贡献,
        row.研究空白,
        row.未来方向,
        row.创新点,
        row.局限性,
        row.可引用语句,
        row.相关性,
        row.建议动作,
        row.DOI,
      ];
    }),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function papersToBibTex(papers: ExportPaper[]) {
  return papers.map((paper) => paperToBibTex(paper)).join("\n\n");
}

export function papersToRis(papers: ExportPaper[]) {
  return papers.map((paper) => paperToRis(paper)).join("\n\n");
}

export function excerptsMarkdown(
  excerpts: { content: string; pageNumber?: number | null; comment?: string | null; writingUse?: string | null; paper: { title: string; year?: number | null } }[],
) {
  return excerpts
    .map(
      (excerpt) =>
        `## ${excerpt.paper.title} ${excerpt.paper.year ? `(${excerpt.paper.year})` : ""}\n\n> ${excerpt.content}\n\n- 页码：${excerpt.pageNumber ?? ""}\n- 用途：${excerpt.writingUse ?? ""}\n- 备注：${excerpt.comment ?? ""}`,
    )
    .join("\n\n");
}

export function wordCompatibleMarkdown(papers: ExportPaper[]) {
  return [
    "# 文献综述素材",
    "",
    "## 文献矩阵",
    literatureMatrixMarkdownTable(papers),
    "",
    "## 参考文献 APA",
    ...papers.map((paper) => `- ${formatCitation(paper, "apa")}`),
    "",
    "## 参考文献 GB/T 7714",
    ...papers.map((paper) => `- ${formatCitation(paper, "gbt7714")}`),
    "",
    "## 引用完整性检查",
    citationCompletenessMarkdown(papers),
  ].join("\n");
}

export function evidenceMarkdown(claims: {
  topic: string;
  title?: string | null;
  statement: string;
  explanation?: string | null;
  applicableSection?: string | null;
  evidenceLinks: {
    originalText: string;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    relevanceNote?: string | null;
    paper: { title: string; year?: number | null; doi?: string | null };
  }[];
}[]) {
  return claims
    .map((claim) => {
      const evidence = claim.evidenceLinks
        .map(
          (link) =>
            `- 文献：${link.paper.title} (${link.paper.year ?? ""})\n  原文：${link.originalText}\n  中文解释：${link.chineseExplanation ?? ""}\n  适用位置：${link.paperPosition ?? claim.applicableSection ?? ""}\n  相关性：${link.relevanceNote ?? ""}\n  DOI：${link.paper.doi ?? ""}`,
        )
        .join("\n");
      return `## ${claim.topic}\n\n**观点**：${claim.title || claim.statement}\n\n${claim.explanation ?? ""}\n\n${evidence}`;
    })
    .join("\n\n");
}

export function evidenceCsv(claims: {
  topic: string;
  title?: string | null;
  statement: string;
  evidenceLinks: {
    originalText: string;
    chineseExplanation?: string | null;
    paperPosition?: string | null;
    relevanceNote?: string | null;
    paper: { title: string; year?: number | null; doi?: string | null };
  }[];
}[]) {
  const rows = [
    ["主题", "观点", "原文语句", "中文解释", "来源文献", "年份", "DOI", "适用位置", "相关性"],
    ...claims.flatMap((claim) =>
      claim.evidenceLinks.map((link) => [
        claim.topic,
        claim.title || claim.statement,
        link.originalText,
        link.chineseExplanation ?? "",
        link.paper.title,
        link.paper.year?.toString() ?? "",
        link.paper.doi ?? "",
        link.paperPosition ?? "",
        link.relevanceNote ?? "",
      ]),
    ),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

function literatureMatrixMarkdownTable(papers: ExportPaper[]) {
  const header = "| 标题 | 作者 | 年份 | 方法 | 理论 | 主要观点 | 结论 | 学术贡献 | 研究空白 | 未来方向 |";
  const sep = "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const rows = papers.map((paper) => {
    const row = matrixExportRow(paper);
    return [row.标题, row.作者, row.年份, row.研究方法, row.理论基础, row.主要观点, row.主要结论, row.学术贡献, row.研究空白, row.未来方向]
      .map((cell) => String(cell).replace(/\|/g, "/"))
      .join(" | ");
  });
  return [header, sep, ...rows.map((row) => `| ${row} |`)].join("\n");
}

function citationCompletenessMarkdown(papers: ExportPaper[]) {
  if (!papers.length) return "暂无文献。";
  return papers
    .map((paper) => {
      const report = citationCompleteness(paper);
      const missing = report.missing.length ? `缺：${report.missing.join("、")}` : "关键字段齐全";
      const warnings = report.warnings.length ? `提醒：${report.warnings.join("；")}` : "无明显提醒";
      return `- ${paper.title}：${report.label}（${report.score}/100）。${missing}。${warnings}。`;
    })
    .join("\n");
}

function matrixExportRow(paper: ExportPaper) {
  const insights = needsDerivedInsights(paper)
    ? derivePaperInsights({
        title: paper.title,
        abstract: paper.abstract,
        keywords: paper.keywords,
        text: (paper.pdfText || paper.extractedText || "").slice(0, 80_000),
      })
    : emptyPaperInsights();
  const rawFinding = chooseInsight(paper.mainFindings, insights.mainFindings, "mainFindings", paper.title);
  const finding = isSuspiciousFinding(paper.title, rawFinding) ? UNRELIABLE_FINDING : rawFinding;
  const quotableStatement =
    finding === UNRELIABLE_FINDING ? PENDING_REVIEW : chooseInsight(paper.quotableStatements, insights.quotableStatements, "quotableStatements", paper.title);
  const core = {
    topic: chooseInsight(paper.researchTopic, insights.researchTopic, "researchTopic", paper.title),
    object: chooseInsight(paper.researchObject, insights.researchObject, "researchObject", paper.title),
    region: chooseInsight(paper.researchRegion, insights.researchRegion, "researchRegion", paper.title),
    dataSources: chooseInsight(paper.dataSources, insights.dataSources, "dataSources", paper.title),
    methods: chooseInsight(paper.researchMethod, insights.researchMethods, "researchMethods", paper.title),
    theories: chooseInsight(paper.theoreticalBases, insights.theoreticalBases, "theoreticalBases", paper.title),
    variables: chooseInsight(paper.coreVariables, insights.coreVariables, "coreVariables", paper.title),
  };
  const reliability = reliabilityLabel(paper, insights.qualityLabel, finding);
  const conclusionSource = finding === UNRELIABLE_FINDING ? "未定位" : insights.conclusionSource;

  return {
    标题: safeCleanValue(paper.title, "未命名文献", 220),
    作者: paper.authors?.map((item) => item.author.name).join("; ") || "未识别",
    年份: paper.year ?? "",
    期刊: chooseInsight(paper.journal, paper.journal, "journal", paper.title),
    DOI: chooseInsight(paper.doi, paper.doi, "doi", paper.title),
    可靠程度: reliability,
    阅读摘要: buildReadingSummary(paper, core, finding, conclusionSource),
    研究主题: core.topic,
    研究对象: core.object,
    研究区域: core.region,
    数据来源: core.dataSources,
    研究方法: core.methods,
    理论基础: core.theories,
    核心变量: core.variables,
    研究假设: chooseInsight(paper.researchHypotheses, insights.researchHypotheses, "researchHypotheses", paper.title),
    主要观点: chooseInsight(paper.mainArguments, insights.mainArguments, "mainArguments", paper.title),
    次要观点: chooseInsight(paper.secondaryArguments, insights.secondaryArguments, "secondaryArguments", paper.title),
    主要结论: finding,
    结论来源: conclusionSource,
    学术贡献: chooseInsight(paper.academicContribution, insights.academicContribution, "academicContribution", paper.title),
    研究空白: chooseInsight(paper.researchGaps, insights.researchGaps, "researchGaps", paper.title),
    未来方向: chooseInsight(paper.futureDirections, insights.futureDirections, "futureDirections", paper.title),
    创新点: chooseInsight(paper.innovations, insights.innovations, "innovations", paper.title),
    局限性: chooseInsight(paper.limitations, insights.limitations, "limitations", paper.title),
    可引用语句: quotableStatement,
    相关性: chooseInsight(paper.relevanceToUser, insights.relevanceToUser, "relevanceToUser", paper.title),
    建议动作: nextAction(paper, reliability, finding),
  };
}

function buildReadingSummary(
  paper: ExportPaper,
  core: { topic: string; object: string; region: string; dataSources: string; methods: string; theories: string; variables: string },
  finding: string,
  conclusionSource: string,
) {
  const topic = useful(core.topic) ? core.topic : topicFromTitle(paper.title);
  const parts = [`这篇文献主要围绕“${topic || "待识别主题"}”展开`];
  if (useful(core.object)) parts.push(`研究对象是${core.object}`);
  if (useful(core.region)) parts.push(`研究区域为${core.region}`);
  if (useful(core.methods)) parts.push(`方法线索包括${core.methods}`);
  if (useful(core.theories)) parts.push(`理论线索包括${core.theories}`);
  if (useful(core.variables)) parts.push(`核心变量包括${core.variables}`);

  const base = `${parts.join("，")}。`;
  if (finding !== UNRELIABLE_FINDING && useful(finding)) {
    return `${base} 可用结论来自${conclusionSource}：${safeCleanValue(finding, "", 180)}`;
  }

  return `${base} 系统暂未定位到可直接写入综述的稳定结论句，请优先复核摘要、结果或结论段。`;
}

function reliabilityLabel(paper: ExportPaper, qualityLabel: string, finding: string) {
  if (paper.ocrStatus === "needs_ocr" || qualityLabel.includes("不足") || qualityLabel.includes("乱码")) return "低：文本质量不足，先复核";
  if (finding === UNRELIABLE_FINDING) return "中：字段可参考，结论待复核";
  return "较高：已定位可复核结论";
}

function nextAction(paper: ExportPaper, reliability: string, finding: string) {
  if (paper.ocrStatus === "needs_ocr" || reliability.startsWith("低")) return "先补录摘要、作者和期刊；扫描版 PDF 等 OCR 接入后再重新生成。";
  if (finding === UNRELIABLE_FINDING) return "打开阅读页，重点查看摘要、结果和结论段，把可靠句子保存为摘录或证据。";
  if (!isReliableInsight(paper.journal, "journal", paper.title)) return "可先作为综述素材使用，同时补录期刊信息，避免引用导出不完整。";
  return "可加入综述素材；建议把结论句转为证据链，并关联到知识网络节点。";
}

function isSuspiciousFinding(title: string | null | undefined, finding: string) {
  if (!finding || finding === UNRELIABLE_FINDING || finding.startsWith(PENDING_REVIEW)) return false;
  if (looksLikeChinese(title) && looksMostlyEnglish(finding)) return true;
  if (/^(finally|this paper aims|this study aims|based on|with the development|in recent years|digitalization has become)\b/i.test(finding)) return true;
  if (/journal homepage|copyright|references|doi\b|received|accepted|available online/i.test(finding)) return true;
  if (/\bproducethen\b|\bnd the\b/i.test(finding)) return true;
  return false;
}

function useful(value?: string | number | null) {
  const text = safeCleanValue(value, "", 220);
  return Boolean(text && text !== PENDING_REVIEW && !text.startsWith(UNRELIABLE_FINDING) && text !== "未识别" && text !== "未定位");
}

function topicFromTitle(title?: string | null) {
  return safeCleanValue(title, "", 160)
    .replace(/[_＿].*$/, "")
    .replace(/[：:——-].*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeChinese(value?: string | null) {
  return /[\u4e00-\u9fff]/.test(String(value || ""));
}

function looksMostlyEnglish(value?: string | null) {
  const text = String(value || "");
  const chinese = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0;
  return letters >= 24 && chinese < 4;
}

function chooseInsight(stored?: string | number | null, derived?: string | null, field = "general", title?: string | null) {
  if (isReliableInsight(stored, field, title)) return safeCleanValue(stored, PENDING_REVIEW, 500);
  if (isReliableInsight(derived, field, title)) return safeCleanValue(derived, PENDING_REVIEW, 500);
  return field === "mainFindings" ? UNRELIABLE_FINDING : PENDING_REVIEW;
}

function needsDerivedInsights(paper: ExportPaper) {
  const required = [
    ["researchTopic", paper.researchTopic],
    ["researchMethod", paper.researchMethod],
    ["theoreticalBases", paper.theoreticalBases],
    ["mainFindings", paper.mainFindings],
    ["mainArguments", paper.mainArguments],
    ["academicContribution", paper.academicContribution],
    ["researchGaps", paper.researchGaps],
  ] as const;
  return required.some(([field, value]) => !isReliableInsight(value, field, paper.title));
}

function emptyPaperInsights(): PaperInsights {
  return {
    researchTopic: PENDING_REVIEW,
    researchObject: PENDING_REVIEW,
    researchRegion: PENDING_REVIEW,
    dataSources: PENDING_REVIEW,
    researchMethods: PENDING_REVIEW,
    theoreticalBases: PENDING_REVIEW,
    coreVariables: PENDING_REVIEW,
    researchHypotheses: PENDING_REVIEW,
    mainArguments: PENDING_REVIEW,
    secondaryArguments: PENDING_REVIEW,
    mainFindings: UNRELIABLE_FINDING,
    academicContribution: PENDING_REVIEW,
    researchGaps: PENDING_REVIEW,
    futureDirections: PENDING_REVIEW,
    innovations: PENDING_REVIEW,
    limitations: PENDING_REVIEW,
    quotableStatements: PENDING_REVIEW,
    relevanceToUser: PENDING_REVIEW,
    qualityLabel: "使用已确认字段",
    conclusionSource: "已确认字段",
    reviewReminder: "",
  };
}

function csvCell(value: string | number | null | undefined) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}
