import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { orderOcrBlocks } from "../src/lib/ocr-layout.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");

test("two-column OCR blocks are ordered by left column before right column", () => {
  const blocks = [
    { text: "Page header", bbox: { x0: 200, y0: 20, x1: 1000, y1: 60 } },
    { text: "Right paragraph one", bbox: { x0: 650, y0: 100, x1: 1050, y1: 240 } },
    { text: "Left paragraph two", bbox: { x0: 120, y0: 260, x1: 520, y1: 420 } },
    { text: "Left paragraph one", bbox: { x0: 120, y0: 100, x1: 520, y1: 240 } },
    { text: "Right paragraph two", bbox: { x0: 650, y0: 260, x1: 1050, y1: 420 } },
  ];
  assert.equal(
    orderOcrBlocks(blocks),
    "Page header\n\nLeft paragraph one\n\nLeft paragraph two\n\nRight paragraph one\n\nRight paragraph two",
  );
});

test("data availability prose is not treated as publisher contact chrome", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = "Data availability Data supporting this study are available from the corresponding author upon reasonable request.";
    assert.doesNotMatch(textQuality.assessReadableTextIntegrity(text).issues.join(";"), /出版页脚/);
  } finally {
    await cleanup();
  }
});

test("OCR front matter separates Key Words and JEL metadata from prose", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const input = [
      "The study examines manure transfer decisions and farm adoption. Key Words: manure transfer; transaction costs JEL Classifications: Q12; Q15",
      "1. Introduction Farmers face coordination costs when organizing transfers.",
    ].join("\n");
    const readable = textQuality.cleanReadablePageText(input);
    assert.match(readable, /decisions and farm adoption\.\nKey Words:/);
    assert.match(readable, /transaction costs\nJEL Classifications:/);
  } finally {
    await cleanup();
  }
});

async function loadTextQualityModule() {
  const source = await readFile(path.join(projectRoot, "src", "lib", "text-quality.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const directory = await mkdtemp(path.join(tmpdir(), "workbench-text-quality-test-"));
  const modulePath = path.join(directory, "text-quality.mjs");
  await writeFile(modulePath, compiled, "utf8");
  const textQuality = await import(`${pathToFileURL(modulePath).href}?t=${Date.now()}`);
  return { textQuality, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test("readable text reconnects numeric and citation fragments without inventing words", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const input = [
      "服务营业收入总额 16",
      "8",
      "8.",
      "8 亿元。",
      "治理方面[",
      "5",
      "8]",
      "已有研究。",
      "变量[",
      "1",
      "4]",
      "显著。",
      "一)",
      "农业社会化服务组织发展迅速",
    ].join("\n");
    const readable = textQuality.cleanReadablePageText(input);
    assert.match(readable, /1688\.8 亿元/);
    assert.match(readable, /治理方面\[58\]已有研究/);
    assert.match(readable, /变量\[14\]显著/);
    assert.match(readable, /一\) 农业社会化服务组织发展迅速/);
    assert.equal(textQuality.inferAcademicLanguage("农业社会化服务如何促进小农户发展", "本文分析农业生产托管的作用机制。"), "zh");
    assert.equal(textQuality.inferAcademicLanguage("Agricultural extension and rural income", "This paper estimates the effects with panel data."), "en");
  } finally {
    await cleanup();
  }
});

test("readable text keeps prose with model acronyms and years while rejecting dense table rows", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const prose = "rise in productivity. Thus, how did GTFP vary between 2001 and 2019,";
    const table = "Variables Coefficient Std. Error Mean Min Max 0.231 0.044 1.72 0.008 0.12 0.91";
    assert.equal(textQuality.looksLikeReadableTableFragment(prose), false);
    assert.equal(textQuality.looksLikeReadableTableFragment(table), true);
    assert.match(textQuality.cleanReadablePageText(`representing a substantial\n${prose}\nand did the resources integrate?`), /substantial rise in productivity\. Thus, how did GTFP vary between 2001 and 2019, and did/);
  } finally {
    await cleanup();
  }
});

test("readable text preserves parenthesized section headings and removes figure label clouds", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const input = [
      "三、农民数字素养赋能乡村振兴的制约因素",
      "（一）农民数字技术掌握能力不够",
      "人才是乡村振兴的第一基础，但从现实来看，农民的数字思维与数字技术运用能力仍然不足。",
      "（三）农民数字素养与产业发展的连接程度不够",
      "主要体现在农民数字素养与产业发展间的融合度不够。",
      "农民数字社交素养",
      "农民数字娱乐素养",
      "产业振兴",
      "生态振兴",
      "图2 农民数字素养赋能乡村振兴的理论框架",
    ].join("\n");
    const readable = textQuality.cleanReadablePageText(input);
    assert.match(readable, /[（(]一[）)]农民数字技术掌握能力不够\n人才是乡村振兴的第一基础/);
    assert.match(readable, /[（(]三[）)]农民数字素养与产业发展的连接程度不够\n主要体现在/);
    assert.doesNotMatch(readable, /农民数字社交素养|农民数字娱乐素养|图2/);
  } finally {
    await cleanup();
  }
});

test("PDF renderer keeps native preview as the resilient default", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "pdf-page-viewer.tsx"), "utf8");
  assert.match(source, /useState\(true\)/);
  assert.match(source, /<iframe/);
  assert.doesNotMatch(source, /canvasContext\s*:/);
  assert.match(source, /10_000/);
});

test("reader hides publication metadata and avoids generic evidence prompts", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "reader-client.tsx"), "utf8");
  assert.match(source, /looksLikeReaderAuthorOrFundingMetadata/);
  assert.match(source, /社会科学成果评审委员会/);
  assert.match(source, /cleanReadablePageText\(filtered\)/);
  assert.match(source, /原文字层年份缺损，请对照 PDF/);
  assert.match(source, /return null;\s*\n}\s*\n\s*function readerActionToneClass/);
  assert.doesNotMatch(source, /return \{ label: "可摘录"/);
});

test("page comparison keeps first-page abstract and never labels unparsed text as good", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "reader-client.tsx"), "utf8");
  assert.match(source, /preserveFrontMatter: page\.pageNumber === 1/);
  assert.match(source, /pageCoverage\.find\(\(page\) => page\.blocks > 0\)/);
  assert.match(source, /已跳过无可读文字的封面页/);
  assert.match(source, /status: semantic >= 80 \? "weak" : "empty"/);
  assert.match(source, /formatPaperPageReviewBlocks[\s\S]*let reachedBackMatter = false;/);
  assert.match(source, /trimmedPage\.reached && canStopForBackMatter/);
  assert.doesNotMatch(source, /status: semantic >= 420 \? "good" : semantic >= 80 \? "weak" : "empty"/);
});

test("reader section splitting does not treat four-digit forecast years as headings", async () => {
  const source = await readFile(path.join(projectRoot, "src", "components", "papers", "reader-client.tsx"), "utf8");
  assert.match(source, /\\d\{1,2\}\[\.．、\]/);
  assert.match(source, /\\d\{1,2\}\(\?:\\\.\\d\{1,2\}\)\+/);
  assert.doesNotMatch(source, /\(\?:\\d\+\[\.．、\]\|\\d\+\(\?:\\\.\\d\+\)\+/);
});

test("metadata reads coauthors after an inline title and ignores reference-list years", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const title = "剖析农业职业经理人制度对农业经营质量的影响及发展路径";
    const text = [
      `${title}李若冰,赵旭阳,马鸣`,
      "(大连海洋大学经济管理学院,辽宁大连116000)",
      "摘要:本文讨论农业职业经理人制度及其影响。",
      "正文".repeat(1600),
      "参考文献:[1]某作者.某研究[J].智慧农业导刊,2025,5(02):52-58。",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(text, `${title}_李若冰.pdf`);
    assert.equal(metadata.authors, "李若冰; 赵旭阳; 马鸣");
    assert.equal(metadata.year, undefined);
  } finally {
    await cleanup();
  }
});

test("research-library file prefixes never become part of the paper title", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    assert.equal(
      textQuality.filenameTitle("A_政策激励_2024_R106_Navigating agricultural nonpoint source pollution governance_ A social network analysis.pdf"),
      "Navigating agricultural nonpoint source pollution governance A social network analysis",
    );
    assert.equal(
      textQuality.filenameTitle("L007_江苏省绿色种养循环政策试点运行机制与种植户参与效果评价_王冕.pdf"),
      "江苏省绿色种养循环政策试点运行机制与种植户参与效果评价",
    );
    assert.equal(
      textQuality.filenameTitle("2025_L034_Optimization of manure recycling and fertilizer use.pdf"),
      "Optimization of manure recycling and fertilizer use",
    );
    assert.equal(
      textQuality.filenameTitle("Recognition of manure &amp; sewage utilization modes.pdf"),
      "Recognition of manure & sewage utilization modes",
    );
  } finally {
    await cleanup();
  }
});

test("research-library uploads prefer the complete first-page title and reject header words as authors", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = [
      "Country report Recognition on characteristics and applicability of typical modes for manure & sewage management in pig farming: A case study in Hebei, China Boyang Shi a, b, Shu Wang a, c, Jian Jiao a, d, Guangdong Li e, Changbin Yin a, f,*",
      "Institute of Agricultural Resources and Regional Planning, Chinese Academy of Agricultural Sciences, Beijing 100081, China",
      "Abstract",
      "This paper compares manure and sewage management modes used by pig farms in Hebei Province and evaluates their applicability.",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(
      text,
      "A_政策激励_2022_R088_Recognition on characteristics and applicability of typical modes for manure &amp; sewag.pdf",
    );
    assert.equal(
      metadata.title,
      "Recognition on characteristics and applicability of typical modes for manure & sewage management in pig farming: A case study in Hebei, China",
    );
    assert.equal(metadata.authors, "Boyang Shi; Shu Wang; Jian Jiao; Guangdong Li; Changbin Yin");
  } finally {
    await cleanup();
  }
});

test("research-library Chinese theses keep trustworthy file titles instead of cover-page boilerplate", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const fileName = "L004_规模养殖户畜禽粪污外包处理的行为决策和作用效果研究_周琨.pdf";
    const polluted = "Kun Zhou Supervised by Professor Jianqiang Li Majored in 12, 2024";
    assert.equal(
      textQuality.choosePaperTitle({ fileName, metadataTitle: polluted, textQualityUsable: true, total: 1, preferFileName: true }),
      "规模养殖户畜禽粪污外包处理的行为决策和作用效果研究",
    );
    assert.equal(textQuality.isLikelyCorruptedPaperTitle(polluted), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Farm Characteristics"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Digital Literacy"), true);
  } finally {
    await cleanup();
  }
});

test("Chinese article titles drop concatenated numbered authors and affiliations", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const metadata = textQuality.extractMetadataFromText(
      "畜禽粪便资源化处理及成本收益分析—以6省 (区)251户肉鸡养殖场户为例? 刘晨阳1马广旭2刘春1王济民1辛翔飞1(1.农业农村部食物与营养发展研究所)\n摘要:本文分析畜禽粪便资源化处理成本。",
      "L041_畜禽粪便资源化处理及成本收益分析.pdf",
    );
    assert.equal(metadata.title, "畜禽粪便资源化处理及成本收益分析—以6省 (区)251户肉鸡养殖场户为例");
  } finally {
    await cleanup();
  }
});

test("first-page filename anchors recover full English titles and strip journal chrome", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = [
      "Agricultural Systems 187 (2021) 102996 Optimal manure utilization chain for distributed animal farms: Model development and a case study from Hangzhou, China Jiangong Li a, Neslihan Akdeniz a, Harrison Hyung Min Kim b, Richard S. Gates c",
      "Abstract Manure management requires coordination across farms.",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(
      text,
      "L012_Optimal manure utilization chain for distributed animal farms_ Model development and a case stud.pdf",
    );
    assert.equal(
      metadata.title,
      "Optimal manure utilization chain for distributed animal farms: Model development and a case study from Hangzhou, China",
    );
    assert.equal(textQuality.isLikelyCorruptedPaperTitle("Agricultural Systems 187 (2021) 102996 Optimal manure utilization chain"), true);
  } finally {
    await cleanup();
  }
});

test("publisher wrappers, thesis propositions, and glued author markers do not replace article titles", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const spatial = textQuality.extractMetadataFromText(
      "www.nature.com/scientificreports Enhancing nutrient recycling from excreta to meet crop nutrient needs in Sweden – a spatial analysis UsmanAkram 1, Nils-HassanQuttineh2, UnoWennergren1, KarinTonderski 3 Geneviève S. Metson 1,4\nAbstract Increased recycling is essential.",
      "A_空间匹配_2019_R015_Enhancing nutrient recycling from excreta to meet crop nutrient needs in Sweden – a spat.pdf",
    );
    assert.equal(spatial.title, "Enhancing nutrient recycling from excreta to meet crop nutrient needs in Sweden – a spatial analysis");

    const transfer = textQuality.extractMetadataFromText(
      "AgEcon Search wrapper text. Manure Transfers in the Midwest and Factors Affecting Adoption of Manure Testing Sarah Ali, Laura McCann, and Jessica Allspach\nAbstract Farmers were surveyed.",
      "L045_Manure Transfers in the Midwest.pdf",
    );
    assert.equal(transfer.title, "Manure Transfers in the Midwest and Factors Affecting Adoption of Manure Testing");

    const mdpi = textQuality.extractMetadataFromText(
      `${"Publisher wrapper ".repeat(35)}Article Does Digital Literacy Increase Farmers’ Willingness to Adopt Livestock Manure Resource Utilization Modes: An Empirical Study from China Xuefeng Ma 1, Yahui Li 1, Minjuan Zhao 1,2,* and Wenxin Liu 1,*\nAbstract Digital literacy matters.`,
      "S_政策激励_2025_R113_Does Digital Literacy Increase Farmers’ Willingness to Adopt Livestock Manure Resource U.pdf",
    );
    assert.equal(
      mdpi.title,
      "Does Digital Literacy Increase Farmers’ Willingness to Adopt Livestock Manure Resource Utilization Modes: An Empirical Study from China",
    );

    const thesis = textQuality.extractMetadataFromText(
      "Propositions belonging to the thesis entitled:“Improving manure management – techniques, impacts and farmers’ perceptions” Meixiu Tan Wageningen, 20 September 2022\nThesis committee Promotor",
      "L011_Operational costs and neglect of end-users are the main barriers to improving manure treatment i.pdf",
    );
    assert.equal(thesis.title, "Improving manure management – techniques, impacts and farmers’ perceptions");
  } finally {
    await cleanup();
  }
});

test("doctoral thesis covers use labeled title, author, summary, and never invent a journal", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = [
      "PhD thesis Masayasu Asai Understanding collaborative partnerships between farmers The case of manure partnerships in Denmark Academic advisor: Vibeke Langer Co-advisor: Pia Frederiksen Submitted: November 2013",
      "Thesis submitted to the Graduate School of The Faculty of Science, University of Copenhagen, in part fulfilment of the degree of Doctor of Philosophy Name of department: Department of Plant and Environmental Sciences Author: Masayasu Asai Title / Subtitle: Understanding collaborative partnerships between farmers: The case of manure partnerships in Denmark Academic advisor: Vibeke Langer Co-advisor: Pia Frederiksen Submitted: 4. November 2013",
      "Summary In livestock-intensive regions of Europe, on-farm application of manure is increasingly regulated. This thesis examines collaborative arrangements between farms with surplus manure and farms requiring crop nutrients. Registry data and a survey of 644 farmers show that trust, long-term relationships, accessibility, flexibility and timely communication shape successful partnerships.",
      "Sammendrag Dansk resume follows.",
      "Year Plan Objectives Measures Action Plan",
      "Agricultural Economics Group at University of Tsukuba",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(text, "PhD_Thesis_Masayasu_Asai_2013.pdf");
    assert.equal(metadata.title, "Understanding collaborative partnerships between farmers: The case of manure partnerships in Denmark");
    assert.equal(metadata.authors, "Masayasu Asai");
    assert.equal(metadata.journal, undefined);
    assert.equal(metadata.publicationKind, "dissertation");
    assert.match(metadata.abstract, /trust, long-term relationships/);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Year Plan Objectives Measures; Action Plan"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Energy Resources; Agriculture Waste"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Beef Cattle"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Centro Internacional de Agricultura Tropical"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Hoogleraar Plantaardige Productiesystemen"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("Denmark In; Funki Manure"), true);
    assert.equal(textQuality.isLikelyCorruptedAuthorList("支付意愿; 吉林省"), true);
    assert.equal(
      textQuality.inferPublicationKind({ title: "绿色种养循环农业试点政策的经济、生态效应分析", source: "广西大学硕士学位论文" }),
      "dissertation",
    );
  } finally {
    await cleanup();
  }
});

test("labeled preprint authors lose affiliation suffixes instead of becoming table headers", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = [
      "Article title: Can 'socialized services to stimulate manure and sewage resources (MSR) utilization' improve the green total factor productivity of livestock farming?",
      "Evidence from 412 scale dairy farms in China",
      "Author names: Liu Haoa, Zhang Jingb, Dai Xinc*",
      "Affiliations: College of Economics, Hunan Agricultural University",
      "Abstract",
      "This study examines whether socialized services improve livestock green total factor productivity using survey evidence from China.",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(
      text,
      "L021_Socialized services manure sewage utilization and livestock GTFP_SSRN_preprint.pdf",
    );
    assert.equal(
      metadata.title,
      "Can 'socialized services to stimulate manure and sewage resources (MSR) utilization' improve the green total factor productivity of livestock farming? Evidence from 412 scale dairy farms in China",
    );
    assert.equal(metadata.authors, "Liu Hao; Zhang Jing; Dai Xin");
  } finally {
    await cleanup();
  }
});

test("single-line preprint front matter keeps the full title and labeled authors", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const text = [
      "Article title: Can 'socialized services to stimulate manure and sewage resources (MSR) utilization'improve the green total factor productivity of livestock farming?——Evidence from 412 scale dairy farms in China Author names: Liu Haoa, Zhang Jingb, Dai Xinc*Affiliations:",
      "a College of Economics, Hunan Agricultural University, 410000, Changsha, China.",
      "ABSTRACT Promoting social services in dairy farming is pivotal to modernizing China's livestock industry.",
    ].join("\n");
    const metadata = textQuality.extractMetadataFromText(
      text,
      "L021_Socialized services manure sewage utilization and livestock GTFP_SSRN_preprint.pdf",
    );
    assert.equal(
      metadata.title,
      "Can 'socialized services to stimulate manure and sewage resources (MSR) utilization' improve the green total factor productivity of livestock farming?——Evidence from 412 scale dairy farms in China",
    );
    assert.equal(metadata.authors, "Liu Hao; Zhang Jing; Dai Xin");
    assert.equal(
      textQuality.choosePaperTitle({
        fileName: "L021_Socialized services manure sewage utilization and livestock GTFP_SSRN_preprint.pdf",
        metadataTitle: metadata.title,
        textQualityUsable: true,
        total: 1,
        preferFileName: true,
      }),
      metadata.title,
    );
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        metadata.title,
        "Socialized services manure sewage utilization and livestock GTFP SSRN preprint",
      ),
      metadata.title,
    );
  } finally {
    await cleanup();
  }
});

test("upload metadata compares layout text with cleaned readable text", async () => {
  const route = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "route.ts"), "utf8");
  assert.match(route, /const layoutMetadata = extractMetadataFromText\(metadataText, item\.fileName\)/);
  assert.match(route, /const readableMetadata = extractMetadataFromText\(cleanedText, item\.fileName\)/);
  assert.match(route, /chooseBestMetadataTitle\(layoutMetadata\.title, readableMetadata\.title\)/);
  const extractRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "extract-text", "route.ts"), "utf8");
  const suggestionRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "metadata-suggestions", "route.ts"), "utf8");
  assert.match(extractRoute, /chooseBestMetadataTitle\(layoutMetadata\.title, readableMetadata\.title\)/);
  assert.match(suggestionRoute, /chooseBestMetadataTitle\(layoutMetadata\.title, readableMetadata\.title\)/);
});

test("author synchronization trims API-separated names before database upsert", async () => {
  const source = await readFile(path.join(projectRoot, "src", "lib", "papers.ts"), "utf8");
  assert.match(source, /authorNames\.map\(\(name\) => String\(name \|\| ""\)\.trim\(\)\)\.filter\(Boolean\)/);
  assert.match(source, /Array\.from\(new Set\(/);
});

test("PDF re-extraction rejects polluted candidate authors and clears stale polluted rows", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "papers", "[id]", "extract-text", "route.ts"),
    "utf8",
  );
  assert.match(source, /!isLikelyCorruptedAuthorList\(metadata\.authors\)/);
  assert.match(source, /candidateAuthors \? splitAuthors\(candidateAuthors\) : \[\]/);
});

test("PDF re-extraction preserves OCR text, status, and reported length when native text fails", async () => {
  const source = await readFile(
    path.join(projectRoot, "src", "app", "api", "papers", "[id]", "extract-text", "route.ts"),
    "utf8",
  );
  assert.match(source, /const savedText = usableText \?\? persistedFallbackText \?\? ""/);
  assert.match(source, /keepExistingOcrText \|\| \(keepExistingReadableText && paper\.ocrStatus === "ocr_completed"\)/);
  assert.match(source, /textLength: savedText\.length/);
});

test("first-page title parsing removes numbered Chinese authors and recovers their full list", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const metadata = textQuality.extractMetadataFromText(
      [
        "畜禽粪便资源化处理及成本收益分析 —以6省 (区)251户肉鸡养殖场户为例 ? 刘晨阳1",
        "马广旭2",
        "刘春1",
        "王济民1",
        "辛翔飞1 (1. 中国农业科学院农业经济与发展研究所)",
        "摘要:本文基于6省251个肉鸡养殖场户的调研数据。",
      ].join("\n"),
      "L041_畜禽粪便资源化处理及成本收益分析.pdf",
    );
    assert.equal(metadata.title, "畜禽粪便资源化处理及成本收益分析—以6省 (区)251户肉鸡养殖场户为例");
    assert.equal(metadata.authors, "刘晨阳; 马广旭; 刘春; 王济民; 辛翔飞");
  } finally {
    await cleanup();
  }
});

test("journal wrappers and affiliated authors are separated from a complete English title", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const metadata = textQuality.extractMetadataFromText(
      "sustainability Article Technical, Economic, and Environmental Assessment of a Collective Integrated Treatment System for Energy Recovery and Nutrient Removal from Livestock Manure Alberto Finzi 1,* , Gabriele Mattachini 1 , Daniela Lovarelli 2 , Elisabetta Riva 1 and Giorgio Provolo 1\nAbstract: This five-year study evaluates a collective treatment system.",
      "A_空间匹配_2020_R076_Technical, Economic, and Environmental Assessment of a Collective Integrated Treatment S.pdf",
    );
    assert.equal(metadata.title, "Technical, Economic, and Environmental Assessment of a Collective Integrated Treatment System for Energy Recovery and Nutrient Removal from Livestock Manure");
    assert.equal(metadata.authors, "Alberto Finzi; Gabriele Mattachini; Daniela Lovarelli; Elisabetta Riva; Giorgio Provolo");
  } finally {
    await cleanup();
  }
});

test("publisher chrome, editor labels, and numbered author tails cannot remain in paper titles", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        "Envisioning the manureshed: Toward comprehensive integration of modern crop and animal production Peter J. A. Kleinman1 Sheri A. Spiegal2 Maria L. Silviera3",
      ),
      "Envisioning the manureshed: Toward comprehensive integration of modern crop and animal production",
    );
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        "Assessment of Social Welfare Impacts and Cost–Benefit Analysis for Regulations on Cattle Manure Treatment Seung Ju Lim 1 and Byeong Il Ahn 2",
      ),
      "Assessment of Social Welfare Impacts and Cost–Benefit Analysis for Regulations on Cattle Manure Treatment",
    );
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        "Alternative Management Systems of Beef Cattle Manure for Reducing Nitrogen Loadings: A Case-Study Approach.doi.org/10.3390/ani11020574 Academic Editor: Jane Smith",
      ),
      "Alternative Management Systems of Beef Cattle Manure for Reducing Nitrogen Loadings: A Case-Study Approach",
    );
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        "Manure management strategies are interconnected with complexity across U.S. dairy farms. PLoS ONE pone.0267731",
      ),
      "Manure management strategies are interconnected with complexity across U.S. dairy farms",
    );
    assert.equal(
      textQuality.chooseBestMetadataTitle(
        "Crop-Livestock Economies in the Semi-Arid Tropics: Facts, Trends and Outlook. Patancheru 502 324, Andhra Pradesh, India: International Crops Research Institute",
      ),
      "Crop-Livestock Economies in the Semi-Arid Tropics: Facts, Trends and Outlook",
    );
    assert.equal(textQuality.isLikelyCorruptedPaperTitle("Prof. Dr. M.J. Kropff in het openbaar te verdedigen in de Aula Quantifying crop-livestock integration"), true);
  } finally {
    await cleanup();
  }
});

test("DOI metadata lookup accepts an exact DOI across title languages and keeps a title gate otherwise", async () => {
  const source = await readFile(path.join(projectRoot, "src", "lib", "metadata-lookup.ts"), "utf8");
  const verificationSource = await readFile(path.join(projectRoot, "src", "lib", "metadata-verification.mjs"), "utf8");
  assert.match(source, /shouldAcceptOpenMetadataCandidate/);
  assert.equal((source.match(/shouldAcceptOpenMetadataCandidate\(input, candidate\)/g) || []).length, 2);
  assert.match(verificationSource, /requestedDoi && candidateDoi\) return requestedDoi === candidateDoi/);
  assert.match(verificationSource, /return isCompatibleTitle\(input\.title, candidate\.title\)/);
  assert.match(source, /paper\|of\|in\|on\|to\|or\|its\|using\|case/);
  assert.match(source, /if \(doi && title && !candidates\.length\)/);
  assert.match(source, /lookupCrossrefCandidate\(\{ title, authors: input\.authors \}\)/);
});

test("local metadata keeps a front-matter DOI and ignores reference-list DOI pollution", async () => {
  const { textQuality, cleanup } = await loadTextQualityModule();
  try {
    const own = textQuality.extractMetadataFromText(
      "A Study of Manure Recycling\nDOI: 10.1234/own.paper.2025\nAbstract: This paper studies manure recycling.\nReferences\nSteffen et al. https://doi.org/10.1126/science.1259855",
      "A Study of Manure Recycling.pdf",
    );
    assert.equal(own.doi, "10.1234/own.paper.2025");

    const referencedOnly = textQuality.extractMetadataFromText(
      "Comprehensive assessment of manure use\nAbstract: This paper uses a national farmer survey.\nIntroduction\nThe analysis follows prior work.\nReferences\nSteffen et al. DOI: 10.1126/science.1259855",
      "Comprehensive assessment of manure use.pdf",
    );
    assert.equal(referencedOnly.doi, undefined);

    const unlabeledCitation = textQuality.extractMetadataFromText(
      "Costs of slurry separation technologies\nAbstract: This article compares separation technologies.\nPrior work used a related process 10.1016/j.fuel.2014.12.044 in another setting.",
      "Costs of slurry separation technologies.pdf",
    );
    assert.equal(unlabeledCitation.doi, undefined);
  } finally {
    await cleanup();
  }
});

test("paper metadata update can explicitly clear a contaminated DOI", async () => {
  const source = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "route.ts"), "utf8");
  assert.match(source, /doi: body\.doi === "" \|\| body\.doi === null \? null/);
});

test("unverified PDF DOI remains a candidate instead of becoming formal paper identity", async () => {
  const uploadRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "route.ts"), "utf8");
  const extractRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "extract-text", "route.ts"), "utf8");
  const suggestionRoute = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "metadata-suggestions", "route.ts"), "utf8");
  assert.match(uploadRoute, /doi: formString\(form, "doi"\) \|\| null/);
  assert.match(extractRoute, /doi: paper\.doi \|\| null/);
  assert.match(suggestionRoute, /const verifiedLocalDoi = sameMetadataValue\(metadata\.doi, openMetadata\?\.doi\)/);
  assert.match(suggestionRoute, /doi: chooseSuggestion\(verifiedCurrentDoi, openMetadata\?\.doi, verifiedLocalDoi\)/);
});

test("PDF extraction prefers bounded Poppler work and replaces page rows atomically", async () => {
  const service = await readFile(path.join(projectRoot, "src", "lib", "pdf-service.ts"), "utf8");
  const route = await readFile(path.join(projectRoot, "src", "app", "api", "papers", "[id]", "extract-text", "route.ts"), "utf8");
  assert.ok(service.indexOf("tryExtractBestWithPoppler") < service.indexOf("readFile(pdfPath)"));
  assert.match(service, /timeout:\s*45_000/);
  assert.match(service, /WORKBENCH_DEBUG_PDF/);
  assert.match(route, /paperPageText\.deleteMany/);
  assert.match(route, /paperPageText\.createMany/);
  assert.doesNotMatch(route, /Promise\.all\(\s*extracted\.pages/);
});

test("Poppler extraction compares raw and layout deterministically instead of racing", async () => {
  const service = await readFile(path.join(projectRoot, "src", "lib", "pdf-service.ts"), "utf8");
  const selector = service.slice(service.indexOf("async function tryExtractBestWithPoppler"), service.indexOf("async function tryExtractWithPoppler"));

  assert.doesNotMatch(selector, /Promise\.race/);
  assert.match(selector, /Promise\.all/);
  assert.match(selector, /tryExtractWithPoppler\(pdfPath, context, "raw"\)/);
  assert.match(selector, /tryExtractWithPoppler\(pdfPath, context, "layout"\)/);
  assert.match(service, /layoutMode:\s*mode/);
});
