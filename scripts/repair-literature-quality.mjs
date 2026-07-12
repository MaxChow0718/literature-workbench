import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");
const currentYear = new Date().getFullYear() + 1;

const verifiedMetadata = [
  {
    match: "购买农业机械服务增加了农户收入吗",
    journal: "农业技术经济",
    year: 2021,
    issue: "1",
    pages: "46-60",
    source: "公开题录：唐林、罗小锋、张俊飚，《农业技术经济》2021年第1期。",
  },
  {
    match: "农户对农业社会化服务的需求优先序研究",
    journal: "西北农林科技大学学报(社会科学版)",
    year: 2015,
    issue: "1",
    source: "公开题录与 PDF 页眉：西北农林科技大学学报(社会科学版)第15卷第1期。",
  },
  {
    match: "农业社会化服务模式的交易成本解释",
    journal: "华中农业大学学报(社会科学版)",
    year: 2019,
    issue: "3",
    source: "公开题录：穆娜娜、周振、孔祥智，2019年第3期。",
  },
  {
    match: "农业社会化服务如何促进小农户与现代农业有机衔接",
    journal: "吉首大学学报(社会科学版)",
    year: 2021,
    issue: "3",
    source: "公开题录：吉首大学学报(社会科学版)2021年第3期。",
  },
  {
    match: "农业生产托管：农业服务规模经营的主要形式",
    journal: "农业经济问题",
    year: 2020,
    issue: "1",
    source: "公开题录：冀名峰、李琳，《农业经济问题》2020年第1期。",
  },
  {
    match: "新型农业社会化服务体系的构建与配套政策研究",
    journal: "上海经济研究",
    year: 2016,
    issue: "6",
    source: "公开题录：王定祥、李虹，《上海经济研究》2016年第6期。",
  },
  {
    match: "社会化服务模式对农户技术效率的影响",
    journal: "农业技术经济",
    year: 2021,
    issue: "6",
    source: "公开题录：张永强、田媛，《农业技术经济》2021年第6期。",
  },
  {
    match: "中国农业社会化服务：逻辑建构、水平测度与动态演进",
    journal: "农业经济问题",
    year: 2024,
    issue: "7",
    source: "公开题录：雷坤洪等，《农业经济问题》2024年第7期。",
  },
  {
    match: "社会化服务：新时代中国特色农业现代化的关键",
    journal: "世界农业",
    year: 2022,
    issue: "5",
    pages: "83-94",
    source: "公开题录：钟真，《世界农业》2022年第5期。",
  },
  {
    match: "国内农民增收研究的热点与趋势",
    journal: "农业经济",
    year: 2025,
    issue: "2",
    source: "PDF 文章编号 1000-8284(2025)02-0120-16 与期刊字段共同确认。",
  },
  {
    match: "三类服务主体开展农业生产托管的比较分析与经验启示",
    journal: "农村经营管理",
    year: 2019,
    issue: "11",
    source: "PDF 页脚显示 2019.11 总第201期，公开题录指向《农村经营管理》。",
  },
  {
    match: "农民数字素养赋能乡村振兴的理论机制与路径研究",
    journal: "农业经济与管理",
    year: 2022,
    issue: "6",
    source: "PDF 文章编号 1674-9189(2022)06-0046-09 对应《农业经济与管理》。",
  },
  {
    match: "人工智能在智慧农业中的创新应用与可持续发展",
    journal: "现代化农业",
    year: 2026,
    source: "PDF 结尾页脚显示“现代化农业 2026”。",
  },
  {
    match: "人工智能赋能农业新质生产力的现实障碍与推进路径",
    journal: "当代农村财经",
    year: 2026,
    issue: "3",
    source: "PDF 页脚显示《当代农村财经》2026年第3期。",
  },
  {
    match: "数字技术创新能否提升农业供应链韧性",
    journal: "中国农村经济",
    year: 2025,
    issue: "11",
    pages: "83-102",
    source: "PDF 首页与公开题录显示《中国农村经济》2025年第11期。",
  },
];

const verifiedKeyInfo = [
  {
    match: "农业推广-良好意图与艰难现实",
    source: "PDF 正文摘要与结论段：World Bank Research Observer 2004, 19(1): 41-60。",
    data: {
      researchTopic: "农业技术推广体系",
      researchObject: "农业推广服务体系与服务对象农户",
      researchRegion: "发展中经济体",
      dataSources: "既有实证文献与政策案例材料",
      researchMethod: "概念框架分析；制度与政策分析；文献综述",
      theoreticalBases: "公共品理论；信息经济学；人力资本理论；制度激励理论",
      coreVariables: null,
      researchHypotheses: null,
      mainArguments:
        "作者认为，农业推广的成效不仅取决于技术供给，更取决于农户信息需求、推广服务的公共品属性、组织治理、激励结构和问责机制是否匹配。",
      secondaryArguments:
        "农户对信息的需求、信息的公共品属性以及推广服务的组织与政治经济属性，共同决定不同推广模式的实际效果。",
      mainFindings:
        "本文指出，农业推广能在发展中发挥重要作用，但公共推广机构常受经费不足、行政与设计缺陷、知识生成机构连接薄弱、影响归因困难和问责不足制约；本地化、激励相容且可问责的服务安排更可能提高效率。",
      academicContribution:
        "本文的学术贡献在于把农户信息需求、公共品属性、组织治理和政治经济约束放入同一分析框架，为比较不同农业推广模式提供了概念工具。",
      researchGaps:
        "现有评估研究不足在于农业推广效果常难以归因，评估结果容易受环境、组织和农户异质性影响，仍缺乏更多可比较的绩效评估。",
      futureDirections:
        "后续研究可进一步比较不同推广制度、激励结构和问责安排对农户采纳、生产率和福利的影响。",
      innovations:
        "本文的创新点在于用公共品和信息需求视角解释农业推广模式差异，并强调组织激励与政治经济约束对推广绩效的影响。",
      limitations:
        "本文的局限性在于主要依赖概念框架和文献综述，缺少统一微观数据下的因果识别；作者也强调推广影响归因本身存在困难。",
      quotableStatements:
        "Agricultural extension can play an important role in development.",
      relevanceToUser:
        "适合用于农业社会化服务、农业技术推广、公共服务治理和人力资本机制的理论综述部分。",
    },
  },
];

const knownJournals = [
  "中国农村经济",
  "中国农村观察",
  "农业经济问题",
  "农业技术经济",
  "农业经济与管理",
  "农业经济",
  "农村经济",
  "农村经营管理",
  "世界农业",
  "上海经济研究",
  "华中农业大学学报(社会科学版)",
  "西北农林科技大学学报(社会科学版)",
  "吉首大学学报(社会科学版)",
  "农业现代化研究",
  "现代化农业",
  "智慧农业",
  "智慧农业导刊",
  "当代农村财经",
  "中国农机装备",
  "中国农机化学报",
  "中国农垦",
  "改革",
  "学习与探索",
  "管理世界",
  "统计研究",
  "系统工程理论与实践",
  "The World Bank Research Observer",
  "China Economic Review",
  "Food Policy",
  "World Development",
  "Land Use Policy",
];

function clean(value) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function compact(value) {
  return clean(value).replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
}

function paperText(paper) {
  return clean(
    [
      paper.fileName,
      paper.title,
      paper.journal,
      paper.abstract,
      paper.pdfText,
      paper.extractedText,
      ...(paper.pageTexts || []).sort((a, b) => a.pageNumber - b.pageNumber).map((page) => page.content),
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

function verifiedCorrection(paper) {
  const haystack = compact(`${paper.title}\n${paper.fileName}`);
  return verifiedMetadata.find((item) => haystack.includes(compact(item.match)));
}

function verifiedKeyInfoCorrection(paper) {
  const haystack = compact(`${paper.title}\n${paper.fileName}`);
  return verifiedKeyInfo.find((item) => haystack.includes(compact(item.match)));
}

function hasUsefulJournal(value) {
  const text = clean(value);
  if (!text || text.length > 100) return false;
  if (/未识别|待识别|摘要|关键词|基金|作者简介|通讯作者|DOI|http|www|参考文献|文章编号/i.test(text)) return false;
  if (/[。；;]/.test(text)) return false;
  const digits = text.replace(/\s/g, "").match(/\d/g)?.length ?? 0;
  if (digits / Math.max(text.replace(/\s/g, "").length, 1) > 0.18) return false;
  return /学报|经济|管理|研究|观察|探索|改革|农业|农村|世界农业|财经|装备|农垦|Observer|Review|Policy|Development|Economics|Forecasting|Technological|Social Change|Management|Science/i.test(text);
}

function hasUsefulYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= currentYear;
}

function hasUsefulAbstract(value) {
  return clean(value).length >= 80 && !/待识别|未识别|人工确认|参考文献|作者简介/i.test(clean(value));
}

function extractArticleNumberYear(text) {
  const match = clean(text).match(/文章编号[:：]?\s*[0-9Xx-]+\s*[（(]\s*((?:19|20)\d{2})\s*[)）]/);
  const year = Number(match?.[1]);
  return hasUsefulYear(year) ? year : null;
}

function extractIssueYear(text) {
  const candidates = [
    ...clean(text).matchAll(/((?:19|20)\d{2})\s*年\s*第?\s*\d+\s*期/g),
    ...clean(text).matchAll(/\b((?:19|20)\d{2})\s*[.．]\s*\d{1,2}\s*总第/g),
  ]
    .map((match) => Number(match[1]))
    .filter(hasUsefulYear);
  return candidates[0] || null;
}

function extractAbstract(text) {
  const normalized = clean(text).replace(/\n/g, " ");
  const patterns = [
    /(?:内容提要|摘\s*要|摘要)\s*[:：\]]?\s*([\s\S]{80,1300}?)(?:关键词|关\s*键\s*词|中图分类号|文献标识码|文章编号|一、|1\s*[.、]|引言)/i,
    /Abstract\s*[:：]?\s*([\s\S]{80,1300}?)(?:Keywords?|Key words|JEL|1\s*[.、]|Introduction)/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    const candidate = clean(match?.[1])
      .replace(/^[:：\]】]+/, "")
      .replace(/\s+/g, "")
      .replace(/[。.;；]?\s*$/, "。");
    if (hasUsefulAbstract(candidate)) return candidate;
  }
  return "";
}

function inferJournal(text) {
  const lines = clean(text)
    .split("\n")
    .map((line) => clean(line))
    .filter(Boolean)
    .slice(0, 80);
  for (const [index, line] of lines.entries()) {
    if (/参考文献|References|作者简介|基金项目|通讯作者/.test(line)) break;
    const journal = knownJournals.find((item) => line.includes(item));
    if (!journal) continue;
    const strongHeader = /第\s*\d+\s*期|总第|卷|Vol\.?|No\.?|ISSN|CN|(?:19|20)\d{2}/i.test(line);
    const cleanShortLine = line.length <= 36 && index <= 12;
    if ((strongHeader || cleanShortLine) && !looksReferenceOnly(line, journal)) return journal;
  }
  return "";
}

function looksReferenceOnly(text, journal) {
  const index = text.indexOf(journal);
  if (index < 0) return false;
  const before = text.slice(Math.max(0, index - 160), index);
  return /参考文献|References|\[\d+\]|作者简介|基金项目/.test(before);
}

function fixRecord(paper) {
  const text = paperText(paper);
  const correction = verifiedCorrection(paper);
  const keyInfoCorrection = verifiedKeyInfoCorrection(paper);
  const data = {};
  const fixed = [];
  const notes = [];

  if (correction) notes.push(correction.source);
  if (keyInfoCorrection) notes.push(keyInfoCorrection.source);

  const journal = correction?.journal || inferJournal(text);
  if (!hasUsefulJournal(paper.journal) && hasUsefulJournal(journal)) {
    data.journal = journal;
    fixed.push("期刊");
  }
  if (correction?.journal && paper.journal && paper.journal !== correction.journal) {
    data.journal = correction.journal;
    fixed.push("期刊纠偏");
  }

  const year = correction?.year || extractArticleNumberYear(text) || extractIssueYear(text);
  if (!hasUsefulYear(paper.year) && hasUsefulYear(year)) {
    data.year = year;
    fixed.push("年份");
  }
  if (correction?.year && paper.year && paper.year !== correction.year) {
    data.year = correction.year;
    fixed.push("年份纠偏");
  }

  if (correction?.issue && !paper.issue) {
    data.issue = correction.issue;
    fixed.push("期号");
  }
  if (correction?.pages && !paper.pages) {
    data.pages = correction.pages;
    fixed.push("页码");
  }

  const abstract = extractAbstract(text);
  if (!hasUsefulAbstract(paper.abstract) && hasUsefulAbstract(abstract)) {
    data.abstract = abstract;
    fixed.push("摘要");
  }

  if (keyInfoCorrection) {
    for (const [field, value] of Object.entries(keyInfoCorrection.data)) {
      const current = paper[field];
      const currentText = current === null || current === undefined ? "" : String(current).trim();
      const nextText = value === null || value === undefined ? "" : String(value).trim();
      const shouldClearWrongValue = field === "coreVariables" && /待|未识别|指标|变量|面板数据/i.test(currentText);
      const shouldUseVerifiedValue = Boolean(nextText && currentText !== nextText);
      if (shouldUseVerifiedValue || shouldClearWrongValue) {
        data[field] = value;
        fixed.push(`关键字段:${field}`);
      }
    }
  }

  return { data, fixed: [...new Set(fixed)], notes };
}

async function main() {
  const papers = await prisma.paper.findMany({
    include: { pageTexts: { select: { pageNumber: true, content: true } } },
    orderBy: { createdAt: "asc" },
  });
  const report = {
    mode: dryRun ? "dry-run" : "fix",
    total: papers.length,
    touched: 0,
    fixedFields: {},
    unresolved: [],
    examples: [],
  };

  for (const paper of papers) {
    const result = fixRecord(paper);
    if (!Object.keys(result.data).length) {
      const missing = [];
      if (!hasUsefulJournal(paper.journal)) missing.push("期刊");
      if (!hasUsefulYear(paper.year)) missing.push("年份");
      if (!hasUsefulAbstract(paper.abstract)) missing.push("摘要");
      if (missing.length) {
        report.unresolved.push({
          id: paper.id,
          title: paper.title,
          missing,
          reason: "未在题名、文件名、首页、页眉页脚或已知公开题录中找到足够稳定的依据。",
        });
      }
      continue;
    }

    report.touched += 1;
    for (const field of result.fixed) report.fixedFields[field] = (report.fixedFields[field] || 0) + 1;
    if (report.examples.length < 18) {
      report.examples.push({
        id: paper.id,
        title: paper.title,
        fixed: result.fixed,
        data: result.data,
        notes: result.notes,
      });
    }
    if (!dryRun) await prisma.paper.update({ where: { id: paper.id }, data: result.data });
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
