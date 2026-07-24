export type TextQuality = {
  usable: boolean;
  score: number;
  reason: string;
  length: number;
  noiseRatio: number;
  mojibakeRatio: number;
};

export type ReadableTextIntegrity = {
  penalty: number;
  issues: string[];
};

export type MetadataGuess = {
  title?: string;
  authors?: string;
  abstract?: string;
  keywords?: string;
  doi?: string;
  year?: number;
  journal?: string;
  publicationKind?: PublicationKind;
};

export type PublicationKind = "journal-article" | "dissertation" | "preprint" | "report";

type TitleChoiceInput = {
  manualTitle?: string | null;
  fileName?: string | null;
  metadataTitle?: string | null;
  textQualityUsable?: boolean;
  total?: number;
  preferFileName?: boolean;
};

const mojibakeHints = [
  "�",
  "锟",
  "脙",
  "脗",
  "芒鈧",
  "鈥",
  "閳",
  "閿",
  "鐎",
  "缁",
  "瀵",
  "闁",
  "娑",
  "妫",
  "Ã",
  "Â",
  "â€",
  "å",
  "ç",
  "æ",
  "èµ",
  "é«",
  "ä¸",
];

const unknownValues = new Set(["未识别", "未命名文献", "unknown", "untitled", "null", "undefined", "nan"]);

const genericFileNamePattern =
  /^(srproofread\d*|proofread\d*|proof\d*|eproof|eproofing|galleyproof|authorproof|manuscriptproof|paper|article|download|fulltext|document|untitled|main|view|pdf|final|copy|scan|scanned|new|file)\d*$/i;

const metadataNoisePattern =
  /contents lists available|sciencedirect|journal homepage|article history|available online|received |accepted |published |copyright|all rights reserved|www\.|http|doi\s*:|issn|cn\s*\d|vol\.|volume\s+\d|no\.\s*\d|第\s*\d+\s*期|总第\s*\d+\s*期|基金|项目|资助|课题|编号|作者简介|通讯作者|研究方向|教授|讲师|硕士研究生|博士研究生|责任编辑|收稿|修回|引文格式|参考文献|references|bibliography|中图分类号|文献标识码|文章编号/i;

const institutionPattern = /大学|学院|研究院|研究所|实验室|中心|部门|学校|institute|university|college|school|department|laboratory|centre|center/i;

const knownChineseJournals = [
  "中国农村经济",
  "中国农村观察",
  "农业经济问题",
  "农业技术经济",
  "农业经济",
  "农业经济与管理",
  "农村经济",
  "农村发展研究",
  "世界农业",
  "中国农业资源与区划",
  "农业现代化研究",
  "中国农机装备",
  "中国农机化学报",
  "中国农垦",
  "中国农业科学",
  "中国农业大学学报(社会科学版)",
  "电子政务",
  "学习与探索",
  "财经研究",
  "经济研究",
  "经济学(季刊)",
  "管理世界",
  "统计研究",
  "经济与管理研究",
  "科学管理研究",
  "管理评论",
  "管理学报",
  "经济学动态",
  "经济问题探索",
  "农村金融研究",
  "农林经济管理学报",
  "中南林业科技大学学报(社会科学版)",
  "湖南农业大学学报(社会科学版)",
  "华南农业大学学报(社会科学版)",
  "南京农业大学学报(社会科学版)",
  "华中农业大学学报(社会科学版)",
  "西北农林科技大学学报(社会科学版)",
  "河南师范大学学报(哲学社会科学版)",
  "数量经济技术经济研究",
  "中国人口·资源与环境",
  "中国人口资源与环境",
  "资源科学",
  "地理研究",
  "自然资源学报",
  "生态学报",
  "华中农业大学学报",
  "南京农业大学学报",
  "西北农林科技大学学报",
  "华南农业大学学报",
  "沈阳农业大学学报",
  "河南师范大学学报",
  "系统工程理论与实践",
  "中国流通经济",
  "工程管理科技前沿",
  "智慧农业导刊",
  "吉首大学学报",
  "江苏农业科学",
  "农业科技管理",
  "光明日报",
  "农民日报",
  "中国社会科学报",
  "人民论坛",
  "农村工作通讯",
  "中国合作经济",
  "中国农业会计",
  "农业展望",
  "改革",
  "中国职业技术教育",
  "农业工程技术",
  "智慧农业",
];

const knownEnglishJournalPattern =
  /\b(The World Bank Research Observer|World Bank Research Observer|China Economic Quarterly|China Economic Review|Food Policy|World Development|Land Use Policy|Ecological Economics|Agricultural Economics|Agricultural Economics and Management|Research on Economics and Management|Journal of Agro-Forestry Economics and Management|Journal of Smart Agriculture|Systems Engineering\s*[—-]\s*Theory\s*&\s*Practice|China Business And Market|Frontiers of Science and Technology of Engineering Management|Statistical Research|Scientific Management Research|Scientia Agricultura Sinica|Acta Ecologica Sinica|Journal of China Agricultural University|Journal of Nanjing Agricultural University|Journal of Huazhong Agricultural University|Journal of [A-Za-z][A-Za-z &,.:/-]{3,120}|Review of [A-Za-z][A-Za-z &,.:/-]{3,120})\b/i;

const englishJournalChineseAliases: Array<[RegExp, string]> = [
  [/^China Economic Quarterly$/i, "经济学(季刊)"],
  [/^Journal of Agro-Forestry Economics and Management$/i, "农林经济管理学报"],
  [/^Journal of Smart Agriculture$/i, "智慧农业导刊"],
  [/^Journal of Central South University of Forestry\s*&\s*Technology(?:\(Social Sciences\))?$/i, "中南林业科技大学学报(社会科学版)"],
  [/^Journal of China Agricultural University(?:\s*\(\s*Social Sciences\s*\))?$/i, "中国农业大学学报(社会科学版)"],
  [/^Journal of Chinese Agricultural Mechanization$/i, "中国农机化学报"],
  [/^Journal of Finance and Economics$/i, "财经研究"],
  [/^Research on Economics and Management$/i, "经济与管理研究"],
  [/^Journal of Hunan Agricultural University(?:\(Social Sciences\))?$/i, "湖南农业大学学报(社会科学版)"],
  [/^Journal of Nanjing Agricultural University(?:\s*\(\s*Social Sciences\s*\))?$/i, "南京农业大学学报(社会科学版)"],
  [/^Journal of Huazhong Agricultural University(?:\s*\(\s*Social Sciences\s*\))?$/i, "华中农业大学学报(社会科学版)"],
];

const englishAuthorStopWords = new Set([
  "affiliation",
  "abstract",
  "agricultural",
  "analysis",
  "approach",
  "article",
  "author",
  "country",
  "development",
  "economic",
  "economics",
  "extension",
  "framework",
  "good",
  "hard",
  "impacts",
  "intentions",
  "introduction",
  "management",
  "manure",
  "meaning",
  "method",
  "names",
  "policy",
  "realities",
  "report",
  "research",
  "review",
  "rural",
  "spatial",
  "study",
  "system",
  "technology",
  "theory",
  "treatment",
  "variable",
  "waste",
  "livestock",
]);

const titleGeographyWords = new Set(["china", "africa", "america", "asia", "denmark", "europe", "pennsylvania", "sweden", "washington"]);

export function cleanExtractedText(text?: unknown) {
  const rawText = coerceTextInput(text);
  if (!rawText) return "";

  const lines = cleanMetadataLines(rawText);

  return reflowAcademicLines(lines)
    .join("\n")
    .replace(/^Keywords?\s*:\s*(?:s\s*:\s*)+/gim, "Keywords: ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function inferAcademicLanguage(...values: unknown[]) {
  const sample = values.map(coerceTextInput).filter(Boolean).join("\n").slice(0, 20_000);
  const chinese = sample.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const latin = sample.match(/[A-Za-z]/g)?.length ?? 0;
  if (chinese >= 20 && chinese >= latin * 0.22) return "zh";
  if (latin >= 40 && latin > chinese * 2) return "en";
  return chinese >= latin ? "zh" : "en";
}

export function cleanReadablePageText(text?: unknown) {
  const rawText = coerceTextInput(text);
  if (!rawText) return "";

  const prepared = rawText
    .replace(/\r/g, "\n")
    .replace(/\(cid:\d+\)/gi, " ")
    .replace(/\u00ad\s*/g, "")
    .replace(/\bA\s+R\s+T\s+I\s+C\s+L\s+E\s+I\s+N\s+F\s+O\b/gi, "\nARTICLE INFO\n")
    .replace(/\bA\s+B\s+S\s+T\s+R\s+A\s+C\s+T\b/gi, "\nAbstract\n")
    .replace(/-\n(?=[a-z])/gi, "")
    .replace(/([。！？!?；;])\s*(?=(?:摘要|Abstract|关键词|Keywords?|Key\s*Words?|引言|Introduction|参考文献|References)\b)/gi, "$1\n")
    .replace(/([。！？!?；;])\s*(?=(?:图|表)\s*\d+|(?:Figure|Table)\s+\d+)/gi, "$1\n")
    .replace(/\s+(?=(?:摘要|Abstract|关键词|Keywords?|Key\s*Words?)\s*[:：])/gi, "\n")
    .replace(/\s+(?=JEL\s+(?:Classifications?|Codes?)\s*[:：])/gi, "\n")
    .replace(/\b(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review)\s*(?=[\u4e00-\u9fff]{2,})/gi, "")
    .replace(/^(?:\s*第\s*)?\d+\s*页\s*$/gim, "");

  const normalizedLines = stripPreCaptionFigureLabels(prepared
    .split("\n")
    .map((line) => normalizeLine(line))
    .flatMap((line) => splitInlineAcademicLine(line))
    .filter(Boolean));

  return reflowReadablePageLines(
    mergeReadablePageFragments(normalizedLines).filter(
      (line) => line && !isNoiseLine(line) && !isReadablePageFurnitureLine(line),
    ),
  )
    .join("\n")
    .replace(/\n(?=[,，]\s*[A-Z][a-z])/g, "")
    .replace(/^Keywords?\s*:\s*(?:s\s*:\s*)+/gim, "Keywords: ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function assessReadableTextIntegrity(text?: unknown): ReadableTextIntegrity {
  const sample = coerceTextInput(text).slice(0, 60_000);
  if (!sample) return { penalty: 0.25, issues: ["没有可检查的正文"] };

  const issues: string[] = [];
  let penalty = 0;
  const inlinePublicationMetadata =
    sample.match(/\b(?:Received(?: in revised form)?|Accepted|Available online)\s+\d{1,2}\s+[A-Z][a-z]+\s+(?:19|20)\d{2}\b/g)?.length ?? 0;
  const contactOrChrome =
    (sample.match(/(?:E-?mail address\s*:|Contents lists available|journal homepage\s*:|all rights reserved)/gi)?.length ?? 0) +
    (sample.match(/(?:^|\n)\s*\*?\s*Corresponding author(?:\s*[.:：]|\s*$)/gim)?.length ?? 0);
  const softHyphenNoise = sample.match(/\u00ad/g)?.length ?? 0;
  const splitWordNoise =
    sample.match(/\b(?:rela tionship|counter factual|in crease|chal lenge|agri cultural|produc tivity|signi ficant|differ ent|inter national|semi parametric|conclu sion)\b/gi)?.length ?? 0;
  const overlongUnpunctuatedLines = sample
    .split(/\n/)
    .filter((line) => line.length > 700 && (line.match(/[.!?。！？；;]/g)?.length ?? 0) < 2).length;

  if (inlinePublicationMetadata || contactOrChrome) {
    issues.push("出版页脚或联系方式混入正文");
    penalty += Math.min(0.04 + (inlinePublicationMetadata + contactOrChrome) * 0.018, 0.16);
  }
  if (softHyphenNoise || splitWordNoise) {
    issues.push("英文单词存在异常断裂");
    penalty += Math.min(0.03 + (softHyphenNoise + splitWordNoise) * 0.008, 0.16);
  }
  if (overlongUnpunctuatedLines) {
    issues.push("段落边界疑似丢失");
    penalty += Math.min(overlongUnpunctuatedLines * 0.035, 0.14);
  }

  return { penalty: clamp(penalty, 0, 0.55), issues };
}

export function assessTextQuality(text?: unknown): TextQuality {
  const rawText = coerceTextInput(text);
  const cleaned = cleanExtractedText(rawText);
  const length = cleaned.length;

  if (length < 120) {
    return {
      usable: false,
      score: 0.15,
      reason: "提取出的文字太少，可能是扫描版 PDF，或 PDF 内嵌字体无法直接解析。",
      length,
      noiseRatio: 1,
      mojibakeRatio: 0,
    };
  }

  const compact = cleaned.replace(/\s/g, "");
  const visible = Math.max(compact.length, 1);
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const readable = compact.match(/[\p{L}\p{N}\u4e00-\u9fff]/gu)?.length ?? 0;
  const replacementNoise = compact.match(/[\uFFFD锟�]|(?:\(cid:\d+\))/g)?.length ?? 0;
  const cidNoise = rawText.match(/\(cid:\d+\)/gi)?.length ?? 0;
  const mojibake = mojibakeHints.reduce((count, hint) => count + countOccurrences(cleaned, hint), 0);
  const readableRatio = readable / visible;
  const semanticRatio = letters / visible;
  const digitRatio = digits / visible;
  const noiseRatio = (replacementNoise + cidNoise * 4) / visible;
  const mojibakeRatio = mojibake / visible;
  const integrity = assessReadableTextIntegrity(rawText);
  const score = clamp(readableRatio + semanticRatio * 0.3 - digitRatio * 0.25 - noiseRatio * 2.5 - mojibakeRatio * 2 - integrity.penalty, 0, 1);

  if (noiseRatio > 0.08 || mojibakeRatio > 0.035 || readableRatio < 0.45 || (digitRatio > 0.48 && semanticRatio < 0.32) || integrity.penalty >= 0.22) {
    return {
      usable: false,
      score,
      reason: integrity.issues.length
        ? `提取文本存在${integrity.issues.join("、")}，系统应先重提全文或 OCR，再生成精读卡片和综述。`
        : "提取文本中乱码、纯数字或不可读符号比例较高，系统已避免用这些内容生成标题、摘要和矩阵。",
      length,
      noiseRatio,
      mojibakeRatio,
    };
  }

  return {
    usable: true,
    score,
    reason: "文本可读，可用于基础解析；自动结果仍需要人工复核。",
    length,
    noiseRatio,
    mojibakeRatio,
  };
}

export function extractMetadataFromText(text?: unknown, fileName?: string | null): MetadataGuess {
  const debugMetadata = process.env.WORKBENCH_DEBUG_METADATA === "1";
  let debugStartedAt = performance.now();
  const markMetadataStage = (label: string) => {
    if (debugMetadata) console.info(`[metadata] ${label}: ${(performance.now() - debugStartedAt).toFixed(1)}ms`);
    debugStartedAt = performance.now();
  };
  const lines = cleanMetadataLines(text);
  markMetadataStage("cleanMetadataLines");
  const cleaned = lines.join("\n");
  const metadataSearchText = normalizeMetadataSearchText(cleaned);
  const publicationKind = inferPublicationKind({ fileName, text: lines.slice(0, 24).join("\n") });
  markMetadataStage("normalizeMetadataSearchText");
  const doi = extractDoiCandidate(cleaned);
  markMetadataStage("doi");
  const title = guessTitle(lines, fileName);
  markMetadataStage("title");
  const dissertationSummary =
    publicationKind === "dissertation"
      ? extractBlock(cleaned, /(?:^|\n)\s*summary\s*(?:[:\uFF1A])?\s*/i, /\n\s*(?:sammendrag|acknowledg(?:e)?ments?|contents|list of publications|1\.?\s+introduction)\b/i)
      : undefined;
  const abstract =
    dissertationSummary ||
    extractBlock(cleaned, /(?:^|\n)\s*(abstract|摘\s*要|摘要|内容提要)\s*(?:[:\uFF1A])?\s*/i, /\n\s*(keywords?|key words|关\s*键\s*词|关键词|introduction|引言|1\.?\s+introduction|一、|1\s+)/i) ||
    extractInlineChineseAbstract(cleaned);
  markMetadataStage("abstract");
  const rawKeywords = cleaned.match(/(?:keywords?|key words|关\s*键\s*词|关键词)\s*[:：]?\s*([^\n]{4,360})/i)?.[1]?.trim();
  const keywords = extractStickyEnglishKeywords(rawKeywords || metadataSearchText) || rawKeywords;
  markMetadataStage("keywords");
  const fileNameAuthors = guessAuthorsFromFileName(fileName);
  const textAuthors = guessAuthors(lines, title);
  const journal = publicationKind === "journal-article" ? guessJournal(lines, title) : undefined;
  markMetadataStage("file-author-and-journal");

  return {
    title,
    authors: chooseBestMetadataAuthors(textAuthors, fileNameAuthors),
    abstract: cleanAbstractCandidate(abstract),
    keywords: optionalClean(cleanKeywordCandidate(keywords), 360),
    doi: optionalClean(doi, 160),
    year: guessPublicationYear(lines, fileName, title) || guessCnkiPublicationYear(metadataSearchText),
    journal,
    publicationKind,
  };
}

export function inferPublicationKind(input: { fileName?: string | null; title?: string | null; text?: string | null; source?: string | null }): PublicationKind {
  const fileName = normalizeLine(String(input.fileName || ""));
  const title = normalizeLine(String(input.title || ""));
  const lead = normalizeLine(String(input.text || "").slice(0, 8_000));
  const source = normalizeLine(String(input.source || ""));
  const combined = `${fileName}\n${title}\n${source}\n${lead}`;
  if (/\b(?:SSRN|pre[ -]?print|working paper|discussion paper)\b/i.test(combined)) return "preprint";
  if (
    /\b(?:Ph\.?D\.?|doctoral|doctor of philosophy|master(?:'s)?|MSc|dissertation|thesis)\b/i.test(combined) ||
    /(?:博士|硕士)(?:研究生)?学位论文|学位论文/u.test(combined)
  ) {
    return "dissertation";
  }
  if (/\b(?:report to congress|technical report|research report|country report|policy report)\b/i.test(combined) || /研究报告|政策报告/u.test(combined)) {
    return "report";
  }
  return "journal-article";
}

function chooseBestMetadataAuthors(textAuthors?: string, fileNameAuthors?: string) {
  const textList = String(textAuthors || "").split(";").map((name) => name.trim()).filter(Boolean);
  const fileList = String(fileNameAuthors || "").split(";").map((name) => name.trim()).filter(Boolean);
  if (!textList.length) return fileNameAuthors;
  if (!fileList.length) return textAuthors;
  const fileLead = fileList[0].replace(/等$/, "");
  const textContainsLead = textList.some((name) => name.replace(/等$/, "") === fileLead);
  if (textContainsLead && textList.length >= fileList.length) return textAuthors;
  return fileNameAuthors;
}

function normalizeMetadataSearchText(text: string) {
  return normalizeLine(text)
    .replace(/\uFF0E/g, ".")
    .replace(/\uFF0F/g, "/")
    .replace(/\uFF1A/g, ":")
    .replace(/\uFF0C/g, ",")
    .replace(/\uFF1B/g, ";")
    .replace(/A\s*C\s*T\s*A\s*E\s*C\s*O\s*L\s*O\s*G\s*I\s*C\s*A\s*S\s*I\s*N\s*I\s*C\s*A/gi, "Acta Ecologica Sinica")
    .replace(/\bACTAECOLOGICASINICA\b/gi, "Acta Ecologica Sinica")
    .replace(/\bActaEcologicaSinica\b/gi, "Acta Ecologica Sinica")
    .replace(/D\s*O\s*I\s*(?=1\s*0)/gi, "DOI")
    .replace(/\bAbstract(?=[A-Z])/g, "Abstract: ")
    .replace(/\bKey\s+Words?\b(?=[A-Za-z])/gi, "Keywords: ");
}

function extractDoiCandidate(text: string) {
  const lines = text
    .replace(/\uFF0E/g, ".")
    .replace(/\uFF0F/g, "/")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const referenceIndex = lines.findIndex((line, index) => index > 2 && /^(?:references?|bibliography|参考文献)\s*[:：]?$/i.test(line));
  const frontMatter = lines.slice(0, Math.min(referenceIndex > 0 ? referenceIndex : lines.length, 120));

  // Prefer an explicitly labelled front-matter DOI. Reference-list DOIs must never
  // become the identity of the paper being imported.
  for (const line of frontMatter) {
    const compactLine = line.replace(/\s+/g, "").replace(/\uFF1A/g, ":");
    const labelIndex = compactLine.search(/(?:DOI|doi\.org\/)/i);
    if (labelIndex < 0) continue;
    const doiStart = compactLine.indexOf("10.", labelIndex);
    if (doiStart < 0) continue;
    const spaced = parseDoiWindow(compactLine.slice(doiStart, doiStart + 220));
    if (spaced) return spaced;
  }

  return undefined;
}

function parseDoiWindow(value: string) {
  const match = value.match(/^10\.\d{4,9}\/[-._;()/:A-Z0-9]{3,160}/i)?.[0];
  return match ? cleanDoiCandidate(match) : undefined;
}

function cleanDoiCandidate(candidate: string) {
  const compact = candidate.replace(/\s+/g, "").replace(/[),.;\uFF0C\u3002]+$/, "");
  const stxbStyle = compact.match(/^(10\.\d{4,9}\/stxb\d{12})/i)?.[1];
  if (stxbStyle) return stxbStyle;
  const cnkiStyle = compact.match(/^(10\.\d{4,9}\/[a-z]+\d{8,})/i)?.[1];
  if (cnkiStyle) return cnkiStyle.replace(/\.\..*$/, "");
  return compact.replace(/\.\..*$/, "");
}

function guessCnkiPublicationYear(text: string) {
  const head = text.slice(0, 1800);
  if (!isActaEcologicaSignal(head) && !/CNKI|ReaderEx|Vol\./i.test(head)) return undefined;
  const monthYear = head.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s*((?:19|20)\d{2})\b/i)?.[1];
  const volumeYear = head.match(/\bVol\.?\s*\d+.*?\b((?:19|20)\d{2})\b/i)?.[1];
  const plainYear = head.match(/\b((?:19|20)\d{2})\b/)?.[1];
  const year = Number(monthYear || volumeYear || plainYear);
  return Number.isFinite(year) && year >= 1900 && year <= 2100 ? year : undefined;
}

function extractStickyEnglishKeywords(text: string) {
  const compact = text.replace(/\s+/g, "");
  const knownKeywords: Array<[RegExp, string]> = [
    [/urbanizationintensity/i, "urbanization intensity"],
    [/ecologicalresilience/i, "ecological resilience"],
    [/couplingcoordinationdegreemodel/i, "coupling coordination degree model"],
    [/tapiodecouplingmodel/i, "Tapio decoupling model"],
    [/beijing[-\s]?tianjin[-\s]?hebei/i, "Beijing-Tianjin-Hebei"],
  ];
  const found = knownKeywords.filter(([pattern]) => pattern.test(compact)).map(([, label]) => label);
  if (found.length) return Array.from(new Set(found)).join("; ");
  return undefined;
}

function cleanMetadataLines(text?: unknown) {
  const rawText = coerceTextInput(text);
  if (!rawText) return [];
  return rawText
    .replace(/\r/g, "\n")
    .replace(/\(cid:\d+\)/gi, " ")
    .replace(/\u00ad\s*/g, "")
    .replace(/-\n(?=[a-z])/gi, "")
    .split("\n")
    .map((line) => normalizeLine(line))
    .flatMap((line) => splitInlineAcademicLine(line))
    .filter((line) => line && !isNoiseLine(line));
}

function coerceTextInput(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (Array.isArray(value)) return value.map(coerceTextInput).filter(Boolean).join("\n");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const preferred = [record.text, record.content, record.summary, record.abstract, record.result]
      .map(coerceTextInput)
      .find((item) => item.trim().length > 0);
    if (preferred) return preferred;
    return Object.values(record).map(coerceTextInput).filter(Boolean).join("\n");
  }
  return "";
}

function splitInlineAcademicLine(line: string) {
  const match = line.match(/^(.*?\b\d{1,4}\s*[:：]\s*\d{1,4}\s*[–—-]\s*\d{1,4})\s+(.+)$/);
  if (!match?.[1] || !match[2]) return [line];
  return [match[1].trim(), match[2].trim()];
}

function mergeReadablePageFragments(lines: string[]) {
  const source = lines.map((line) => line.trim()).filter(Boolean);
  const merged: string[] = [];

  for (let index = 0; index < source.length; index += 1) {
    let line = source[index];
    const next = source[index + 1];

    if (/^[一二三四五六七八九十]+[)）]$/.test(line) && next && next.length <= 120 && !isReadablePageFurnitureLine(next)) {
      line = `${line} ${next}`;
      index += 1;
    } else if (isPureNumericFragment(line) && hasNumericFragmentDestination(source, index)) {
      while (index + 1 < source.length) {
        const continuation = source[index + 1];
        if (!isPureNumericFragment(continuation) && !isNumericValueContinuation(continuation)) break;
        line = `${line}${continuation}`;
        index += 1;
        if (isNumericValueContinuation(continuation)) break;
      }
    }

    const previous = merged.at(-1);
    if (previous && shouldAttachReadableFragment(previous, line)) {
      merged[merged.length - 1] = repairAcademicSpacing(`${previous}${line}`);
      continue;
    }

    merged.push(line);
  }

  return merged;
}

function isPureNumericFragment(line: string) {
  return /^[\d.,%/≈+\-]+$/.test(line) && line.length <= 12;
}

function isNumericValueContinuation(line: string) {
  if (line.length > 120 || !/^\d/.test(line)) return false;
  const compact = line.replace(/\s+/g, "");
  return /(?:%|亿元|万元|元|万个|万户|亿亩|万亩|亩次|亩|公顷|户|个|m2|m²|km2|km²|年|月|日|亿|万)/i.test(compact);
}

function hasNumericFragmentDestination(lines: string[], start: number) {
  for (let index = start + 1; index < Math.min(lines.length, start + 6); index += 1) {
    const candidate = lines[index];
    if (isNumericValueContinuation(candidate)) return true;
    if (!isPureNumericFragment(candidate)) return false;
  }
  return false;
}

function shouldAttachReadableFragment(previous: string, line: string) {
  if (!previous || !line) return false;
  if (/^[[(（]$/.test(line) && !/[。！？!?；;：:]$/.test(previous)) return true;
  if (/[[(（“‘《]$/.test(previous) && line.length <= 120) return true;
  if (/^\d{1,4}(?:\]|）|\))?$/.test(line) && /(?:\[\d*|\(\d*|（\d*)$/.test(previous)) return true;
  if (/^[，,。；;：:、）)\]】]/.test(line)) return true;
  if (isNumericValueContinuation(line)) {
    if (/\d$/.test(previous)) return true;
    if (previous.length >= 8 && !/[。！？!?；;：:]$/.test(previous) && !isReadablePageBoundaryLine(previous)) return true;
  }
  if (/^.{1,12}[”’》]$/.test(line) && /[“‘《]$/.test(previous)) return true;
  return false;
}

function splitReadableLongLine(line: string) {
  const value = line.trim();
  if (value.length <= 520) return [value];

  const sentences: string[] = [];
  let start = 0;
  const boundaryPattern = /[。！？!?；;](?=\s*[\u4e00-\u9fffA-Z])|\.(?=\s+[A-Z])/g;
  for (const match of value.matchAll(boundaryPattern)) {
    const end = (match.index ?? 0) + match[0].length;
    sentences.push(value.slice(start, end).trim());
    start = end;
  }
  if (start < value.length) sentences.push(value.slice(start).trim());

  if (sentences.length > 1) {
    const grouped: string[] = [];
    let current = "";
    for (const sentence of sentences.filter(Boolean)) {
      if (current && current.length + sentence.length + 1 > 620) {
        grouped.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) grouped.push(current);
    return grouped.flatMap((item) => (item.length > 760 ? splitAtReadableBoundary(item) : [item]));
  }

  return splitAtReadableBoundary(value);
}

function splitAtReadableBoundary(value: string) {
  const chunks: string[] = [];
  let remaining = value.trim();
  while (remaining.length > 620) {
    const window = remaining.slice(0, 620);
    const candidates = [window.lastIndexOf("。"), window.lastIndexOf("；"), window.lastIndexOf("，"), window.lastIndexOf(","), window.lastIndexOf(" ")];
    const boundary = Math.max(...candidates.filter((index) => index >= 360));
    const end = boundary >= 360 ? boundary + 1 : 520;
    chunks.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function reflowReadablePageLines(lines: string[]) {
  const output: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) output.push(...splitReadableLongLine(current.trim()));
    current = "";
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isReadablePageBoundaryLine(line)) {
      flush();
      output.push(line);
      continue;
    }
    if (!current) {
      current = line;
      continue;
    }
    if (shouldJoinReadablePageLine(current, line)) {
      current = joinAcademicLine(current, line);
    } else {
      flush();
      current = line;
    }
  }

  flush();
  return output;
}

function shouldJoinReadablePageLine(left: string, right: string) {
  if (!left || !right) return false;
  if (isReadablePageBoundaryLine(left) || isReadablePageBoundaryLine(right)) return false;
  if (isReadablePageFurnitureLine(left) || isReadablePageFurnitureLine(right)) return false;
  if (looksLikeCitationLine(left) || looksLikeCitationLine(right)) return false;
  if (/^(图|表)\s*\d+|^(Figure|Table)\s+\d+/i.test(right)) return false;
  if (/^[，,、；;）)\]】]|^[a-z]/.test(right)) return true;
  if (/\[\d+(?:[-–,，]\d+)*\]$/.test(left) && /^[\u4e00-\u9fffA-Z]/.test(right)) return true;
  if (/[”’》]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) return true;
  if (!/[。！？!?；;：:]$/.test(left) && isNumericValueContinuation(right)) return true;
  if (/[◦°]$/.test(left) && /^[CFK]\b/.test(right)) return true;
  if (/[。！？!?；;]$/.test(left)) return false;
  if (/[：:]$/.test(left) || /[，,、]$/.test(left) || /[-–—]$/.test(left)) return true;
  if (/[A-Za-z]$/.test(left) && /^[a-z]/.test(right)) return true;
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9(\[]/.test(right) && left.length < 1400) return true;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) {
    if (left.length > 1000) return false;
    return !/^(本文|本研究|首先|其次|再次|最后|一方面|另一方面|结果表明|研究发现|综上|结论|总之|因此|然而|但是)/.test(right);
  }
  return false;
}

function isReadablePageBoundaryLine(line: string) {
  return (
    /^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(line) ||
    isReadableFrontMatterLine(line) ||
    /^[（(](?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)[）)]\s*\S+/.test(line) ||
    /^(?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)(?:[、.．]|[)）])\s*\S+/.test(line) ||
    /^(引言|绪论|文献综述|研究方法|方法与数据|数据来源|变量|实证结果|结果分析|讨论|结论|结论与建议|参考文献|References|Introduction|Methods?|Results?|Discussion|Conclusions?)$/i.test(line)
  );
}

function stripPreCaptionFigureLabels(lines: string[]) {
  const output: string[] = [];
  for (const line of lines) {
    if (/^(?:图|Figure)\s*\d+\b/i.test(line)) {
      let start = output.length;
      while (start > 0 && output.length - start < 18 && isStandaloneFigureLabel(output[start - 1])) start -= 1;
      if (output.length - start >= 3) output.splice(start);
      continue;
    }
    output.push(line);
  }
  return output;
}

function isStandaloneFigureLabel(line: string) {
  const value = normalizeLine(line);
  if (!value || value.length > 36) return false;
  if (/[。！？!?；;：:]$/.test(value)) return false;
  if (isReadablePageBoundaryLine(value)) return false;
  if (/^(?:摘要|关键词|Abstract|Keywords?|表|Table)\b/i.test(value)) return false;
  const semantic = value.match(/[\p{L}\p{N}\u4e00-\u9fff]/gu)?.length ?? 0;
  return semantic >= 1 && semantic <= 28;
}

function isReadableFrontMatterLine(line: string) {
  const value = normalizeLine(line);
  if (!value || value.length > 220) return false;
  if (institutionPattern.test(value) && !/[.!?。！？]$/.test(value)) return true;
  if (/\b(?:19|20)\d{2}\b/.test(value) && /(?:Journal|Review|Policy|Economics|Management|Forecasting|学报|期刊|研究|观察)/i.test(value)) return true;
  const authorTokens = value
    .replace(/^[,;，；]\s*/, "")
    .replace(/\s+[a-z](?:\s*[,;*†‡]|$)/gi, "")
    .split(/\s*(?:,|;|，|；|\band\b|&)\s*/i)
    .filter(Boolean);
  return authorTokens.length >= 1 && authorTokens.length <= 10 && authorTokens.every((token) => /^[A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){1,3}$/.test(token.trim()));
}

function isReadablePageFurnitureLine(line: string) {
  const value = normalizeLine(line);
  if (!value) return true;
  if (looksLikeBrokenJournalChrome(value)) return true;
  if (/^(?:第\s*)?\d+\s*(?:[.]|页|期|卷)?$/.test(value)) return true;
  if (/^(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review|中国农村经济|中国农机装备|电子政务)\b/i.test(value) && value.length <= 100) return true;
  if (/^(?:基金项目|作者简介|通讯作者|收稿日期|中图分类号|文献标识码|文章编号|责任编辑)\s*[:：]/.test(value)) return true;
  if (/^(?:ARTICLE INFO|Contents lists available at ScienceDirect|\*?\s*Corresponding author\.?|E-?mail address\s*:|Received\b|Accepted\b|Available online\b)/i.test(value)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|journal homepage|all rights reserved|Public Disclosure Authorized/i.test(value)) return true;
  if (/^(?:图|表)\s*\d+|^(?:Figure|Table)\s+\d+/i.test(value) && digitRatio(value) > 0.08) return true;
  if (looksLikeReadableTableFragment(value)) return true;
  return false;
}

export function looksLikeReadableTableFragment(value: unknown) {
  const text = normalizeLine(String(value || ""));
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 36) return false;
  const numericTokens = text.match(/[-+]?\d+(?:\.\d+)?%?/g) || [];
  const digits = compact.match(/\d/g)?.length ?? 0;
  const digitShare = digits / Math.max(compact.length, 1);
  const wordCount = text.match(/[A-Za-z]{2,}/g)?.length ?? 0;
  const cjkCount = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const sentenceLike =
    /[。！？!?；;]/.test(text) ||
    (wordCount >= 7 && /\b(?:is|are|was|were|did|does|show|shows|showed|found|increase|increased|decrease|decreased|how|what|why)\b/i.test(text)) ||
    cjkCount >= 24;

  const tableSignal = /(?:变量|样本量|平均值|标准差|系数|标准误|\b(?:Table|Variables|Coefficient|Mean|Min|Max|GLS|OLS|DID|TFP|SAR|SEM|SDM)\b|\bStd\.?(?=\s|$|[:=]))/i.test(text);
  if (tableSignal && digitShare > 0.08 && numericTokens.length >= 3 && !sentenceLike) return true;
  if (numericTokens.length >= 6 && !sentenceLike) return true;
  if ((text.match(/\b(?:19|20)\d{2}\b/g) || []).length >= 4 && text.length < 240 && !sentenceLike) return true;
  return false;
}

function looksLikeBrokenJournalChrome(value: string) {
  if (/^(Abstract|Keywords?|Key words?|Introduction|Methods?|Results?|Discussion|Conclusions?|References)$/i.test(value)) return false;
  const text = value.trim();
  if (!text || /[\u4e00-\u9fff]{4,}/.test(text)) return false;
  if (/^(?:V|Vol|No|N|J|fN|lS|eE|gA|lU|tA&FU|A&FU|VOICE AND VIEW)\b[\w\s&().-]{0,36}$/i.test(text)) return true;
  if (/^[A-Za-z&().\s\d-]{1,42}$/.test(text)) {
    const tokens = text.split(/\s+/).filter(Boolean);
    const longWords = tokens.filter((token) => /^[A-Za-z]{4,}$/.test(token));
    const singleLike = tokens.filter((token) => /^[A-Za-z]{1,3}$/.test(token) || /^[A-Za-z]&[A-Za-z]+$/.test(token));
    if (longWords.length === 0 && singleLike.length >= Math.max(1, tokens.length - 1)) return true;
  }
  return false;
}

export function choosePaperTitle(input: TitleChoiceInput) {
  const fileTitle = filenameTitle(input.fileName);
  const sourceNeedsPdfTitle =
    hasResearchLibraryFilePrefix(input.fileName) || /(?:SSRN|preprint|chapter[_\s-]*extract)/i.test(String(input.fileName || ""));
  const bypassFilePreference = sourceNeedsPdfTitle && !/[\u4e00-\u9fff]/.test(fileTitle);
  const manualTitle = safeCleanValue(input.manualTitle, "", 260);
  if ((input.total ?? 1) === 1 && manualTitle) return manualTitle;

  const metadataTitle = safeCleanValue(input.metadataTitle, "", 260);
  const fileTitleUsable = isUsefulFileTitle(fileTitle);
  const metadataTitleUsable = isUsefulMetadataTitle(metadataTitle);

  if (fileTitleUsable && !bypassFilePreference && shouldPreferFileTitle(metadataTitle, fileTitle)) {
    return fileTitle;
  }

  if (metadataTitleUsable && !fileTitleUsable) {
    return cleanTitleCandidate(metadataTitle);
  }

  if (metadataTitleUsable && input.textQualityUsable && !isLikelyBodySentence(metadataTitle)) {
    const cleanedMetadataTitle = cleanTitleCandidate(metadataTitle);
    const metadataScore = titleScore(cleanedMetadataTitle);
    const fileScore = titleScore(fileTitle);
    if (!fileTitleUsable || metadataScore >= fileScore - 0.5 || isMoreSpecificAcademicTitle(cleanedMetadataTitle, fileTitle)) {
      return cleanedMetadataTitle;
    }
  }

  if (input.preferFileName && fileTitleUsable) {
    if (!metadataTitleUsable || isLikelyBodySentence(metadataTitle) || titleScore(fileTitle) >= titleScore(metadataTitle) - 1) return fileTitle;
  }

  if (metadataTitleUsable) {
    return cleanTitleCandidate(metadataTitle);
  }

  if (fileTitleUsable) return fileTitle;
  if (metadataTitleUsable) return metadataTitle;
  return "待识别文献";
}

export function chooseBestMetadataTitle(...values: unknown[]) {
  const candidates = values
    .map((value) => cleanTitleCandidate(safeCleanValue(coerceTextInput(value), "", 260)))
    .filter((value) => isUsefulMetadataTitle(value) && !shouldRejectMetadataTitle(value));
  let best = "";

  for (const candidate of candidates) {
    if (!best) {
      best = candidate;
      continue;
    }

    const candidateBodyLike = isLikelyBodySentence(candidate);
    const bestBodyLike = isLikelyBodySentence(best);
    if (bestBodyLike && !candidateBodyLike) {
      best = candidate;
      continue;
    }
    if (candidateBodyLike) continue;

    const candidateCompact = candidate.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
    const bestCompact = best.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
    const related =
      candidateCompact.includes(bestCompact) ||
      bestCompact.includes(candidateCompact) ||
      sharedTokenRatio(candidate, best) >= 0.28;

    if (related && isMoreSpecificAcademicTitle(candidate, best)) {
      best = candidate;
      continue;
    }
    if (!isMoreSpecificAcademicTitle(best, candidate) && titleScore(candidate) >= titleScore(best) + 1.5) best = candidate;
  }

  return best || undefined;
}

export function filenameTitle(fileName?: string | null) {
  const raw = String(fileName || "").split(/[\\/]/).pop() || "";
  const withoutExt = raw.replace(/\.pdf$/i, "").replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/i, "").trim();
  let decodedRaw = decodeFileName(withoutExt)
    .replace(/&amp;/gi, "&")
    .replace(/&#0*38;/gi, "&")
    .replace(/^[（(][^）)]{0,20}[）)]\s*/u, "")
    .replace(/^【[^】]{0,20}】\s*/u, "")
    .replace(/[_\s-]+(?:重复|副本|copy)\s*\d*$/iu, "")
    .replace(/^(?:[ABS][_-][^_]{1,20}[_-](?:19|20)\d{2}[_-]R\d{1,4}|(?:19|20)\d{2}[_-]L\d{1,4}|L\d{1,4})[_-]+/iu, "")
    .replace(/^(?:19|20)\d{2}[_\s-]+(?=[\u4e00-\u9fffA-Za-z])/, "");
  if (/[\u4e00-\u9fff]/.test(decodedRaw) && decodedRaw.includes("_")) {
    const parts = decodedRaw
      .split("_")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1 && looksLikeFileAuthorSuffix(parts[parts.length - 1])) parts.pop();
    decodedRaw = parts.join("：") || decodedRaw;
  }
  const decoded = decodedRaw
    .replace(/[_\s-]+[\u4e00-\u9fff]{2,4}$/u, "")
    .replace(/_/g, " ")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return safeCleanValue(decoded, "未命名文献", 180);
}

function hasResearchLibraryFilePrefix(fileName?: string | null) {
  const raw = String(fileName || "").split(/[\\/]/).pop() || "";
  return /^(?:[ABS][_-][^_]{1,20}[_-](?:19|20)\d{2}[_-]R\d{1,4}|(?:19|20)\d{2}[_-]L\d{1,4}|L\d{1,4})[_-]+/iu.test(raw);
}

function looksLikeFileAuthorSuffix(value?: string | null) {
  const text = String(value || "")
    .replace(/\s*[（(]\s*\d+\s*[）)]\s*$/u, "")
    .trim();
  if (!text) return false;
  if (/^(?:重复|副本|copy)\s*\d*$/iu.test(text)) return true;
  const names = text
    .split(/[\s,，、;；]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (!names.length || names.length > 8) return false;
  return names.every((name) => /^[\u4e00-\u9fff]{2,4}$/.test(name) || /^[A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,2}$/.test(name));
}

export function safeCleanValue(value?: string | number | null, fallback = "未识别", max = 260) {
  if (value === null || value === undefined) return fallback;
  const text = normalizeLine(String(value).replace(/\u0000/g, ""));
  if (!text || isLikelyMojibake(text) || /^(null|undefined|nan)$/i.test(text)) return fallback;
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

export function isLikelyMojibake(value?: string | null) {
  if (!value) return false;
  const text = value.trim();
  if (!text) return false;
  if (/[\uFFFD锟�\u0080-\u009f]|\(cid:\d+\)|\?{3,}/i.test(text)) return true;
  const hintCount = mojibakeHints.reduce((count, hint) => count + countOccurrences(text, hint), 0);
  return hintCount / Math.max(text.length, 1) > 0.06;
}

export function isUnknown(value?: string | null) {
  const normalized = safeCleanValue(value, "", 120).toLowerCase();
  return !normalized || unknownValues.has(normalized) || /待识别|文本质量不足|暂不生成|需要\s*OCR/i.test(normalized);
}

export function isUsefulFileTitle(value?: string | null) {
  const title = safeCleanValue(value, "", 180);
  if (!title || isUnknown(title) || isLikelyMojibake(title)) return false;

  const compactTitle = title.replace(/\s+/g, "");
  if (compactTitle.length < 4) return false;
  if (genericFileNamePattern.test(compactTitle)) return false;
  if (/^(1-s2\.0-|S\d{8,}|PII|CNKI|CAJ|springer|wiley|elsevier|science-direct)/i.test(compactTitle)) return false;
  if (/WorldBankResearchObserver|ScienceDirect|Springer|Wiley|Elsevier|CNKI|CAJ/i.test(compactTitle)) return false;
  if (/^(19|20)\d{2}$/.test(compactTitle)) return false;
  if (/^[a-f0-9-]{10,}$/i.test(compactTitle)) return false;

  const letters = compactTitle.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compactTitle.match(/\d/g)?.length ?? 0;
  const punctuation = compactTitle.match(/[^A-Za-z0-9\u4e00-\u9fff]/g)?.length ?? 0;
  if (letters < 4 && digits + punctuation > letters) return false;
  if (digits / Math.max(compactTitle.length, 1) > 0.55 && letters < 12) return false;

  return true;
}

export function isUsefulMetadataTitle(value?: string | null) {
  const title = cleanTitleCandidate(safeCleanValue(value, "", 220));
  if (!title || isUnknown(title) || isLikelyMojibake(title)) return false;
  const compactTitle = title.replace(/\s+/g, "");
  const letterCount = compactTitle.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digitCount = compactTitle.match(/\d/g)?.length ?? 0;
  if (genericFileNamePattern.test(compactTitle)) return false;
  if (title.length < 8 && letterCount < 6) return false;
  if (/^[a-z]/.test(title)) return false;
  if (shouldRejectMetadataTitle(title)) return false;
  if (/[，,]$/.test(title) && title.length > 16) return false;
  if (/^山东供销社根据|^根据本省不同地区|^研究表明[:：]?/.test(title)) return false;
  if (/[a-z]\.$/.test(title) && /\b(from|the|and|they|often|lead|with|into|within|because|between)\b/i.test(title)) return false;
  if (/^(abstract|摘要|keywords?|key words|关键词|references|参考文献|introduction|引言)(\s*[:：].*)?$/i.test(title)) return false;
  if (/^(microsoft word|untitled|document|pdf|latex|journal of )/i.test(title)) return false;
  if (/^10\.\d{4,9}\//.test(title)) return false;
  if (isLikelyCorruptedPaperTitle(title)) return false;
  if (looksLikeExtractedBodyTitle(title)) return false;
  if (isLikelyBodySentence(title)) return false;
  if (/[A-Z][a-z]+(?:19|20)\d{2}[A-Za-z]+/.test(title.replace(/\s+/g, ""))) return false;
  if (metadataNoisePattern.test(title)) return false;
  if (isAuthorLine(title) || isInstitutionOnlyLine(title)) return false;
  if (digitCount / Math.max(compactTitle.length, 1) > 0.35 && letterCount < 18) return false;
  return true;
}

export function isLikelyCorruptedPaperTitle(value?: string | null) {
  const title = normalizeLine(String(value || "")).trim();
  if (!title) return true;
  if (/\bAgEcon Search\b/i.test(title)) return true;
  if (/^(?:Citation\s*:|REFEREED PAPER\b|Paper\s+[IVXLC]+\b|United Kingdom Reviewed by\b|\d+Dept\.)/i.test(title)) return true;
  if (/\bUSDA Long Term Agro-?ecosystem Research Network\b/i.test(title)) return true;
  if (/^(?:Household share\b|Average Maximum Distance\b|Production Ecology and Resource Conservation\b|Kun Zhou Supervised by\b)/i.test(title)) return true;
  if (/^(?:Resources, Conservation\s*&\s*Recycling|Agricultural Systems)\s+\d|^Transactions of the ASABE\b/i.test(title)) return true;
  if (/^(?:Fertilization in the Environment|Table\s+\d+|Figure\s+\d+)\b/i.test(title)) return true;
  if (/^(?:Livestock Species Farms Total Acres|农业农村部食物与营养发展研究所)\b/i.test(title)) return true;
  if (/^\d*\s*(?:USDA(?:-ARS)?|Department|University|Institute|School of)\b/i.test(title)) return true;
  if (/\b(?:Proefschrift ter verkrijging|Item Type article)\b/i.test(title)) return true;
  if (/\b(?:doi\.org\/10\.|Academic Editor\s*:|PLoS\s+ONE\s+pone\.)/i.test(title)) return true;
  if (/\bProf\.\s*Dr\..*\b(?:openbaar te verdedigen|Aula)\b/i.test(title)) return true;
  if (/\bPatancheru\s+\d{3}\s+\d{3}\b|Andhra Pradesh,?\s+India\s*:/i.test(title)) return true;
  if (/[\u4e00-\u9fff]{2,4}\s*\d+(?:\s*[,，]\s*\d+)*(?:\s*[,，、;；]?\s*[\u4e00-\u9fff]{2,4}\s*\d+){1,}/u.test(title)) return true;
  if (/\s[A-Z][A-Za-z'’.-]+(?:\s+(?:[A-Z]\.|[A-Z][A-Za-z'’.-]+|de|De|van|Van|von|Von)){1,4}\s*\d+(?:\s|,|$)/.test(title)) return true;
  if (/\b(?:Reviewed by|Publisher(?:'s)? Note|Publication date|Document version)\b/i.test(title)) return true;
  if (/\b(?:A Thesis(?:\s*\(Special Report\))?|Thesis submitted in fulfilment|Supervised by Professor)\b/i.test(title)) return true;
  if (/\b(?:Academic\s+advisor|Co-advisor|Co-supervisor|Submitted\s*:)\b/i.test(title)) return true;
  if (/#\s*The Author\(s\)\s+(?:19|20)\d{2}\b/i.test(title)) return true;
  if (/\.\s*(?:Agriculture|Animals|Sustainability)\s*$/i.test(title)) return true;
  return false;
}

export function isLikelyCorruptedAuthorList(value?: string | null) {
  const authors = normalizeLine(String(value || "")).trim();
  if (!authors) return true;
  if (/^(?:\*|PR China|PLOS ONE|Farm Characteristics|Livestock Systems|Slaughtered Cattle|Table\s+\d+\s+Computational|Excretion Storage|Avenir Elevage\.?|Digital Literacy|Open Access|Environmental Protection|MAXIMUM NUTRIENT|Livestock Manure|Universitair Docent|American Association|Communities Animals|Pennsylvania\. In|Beef Cattl(?:e)?|Global Theme|Hoogleraar Plantaardige Productiesystemen|Denmark In|Funki Manur(?:e)?|支付意愿|吉林省|定的金额|非规模)$/i.test(authors)) return true;
  if (/^(?:Food Crops Vegetable|Fruit Crops|Renewable Agricultur\w*|Food Systems)(?:\s*;\s*(?:Food Crops Vegetable|Fruit Crops|Renewable Agricultur\w*|Food Systems))*$/i.test(authors)) return true;
  if (/(?:^|;\s*)(?:Denmark In|Funki Manur(?:e)?|支付意愿|吉林省)(?:\s*;|$)/i.test(authors)) return true;
  if (/\b(?:Nutrient Transfer|Pollution Load|Cattle Manure|Slaughtered Cattle|Treatment System)\b/i.test(authors)) return true;
  if (/\d{2,}|\b(?:ID|ORCID|total acres|average hours|household share|coefficient|standard error)\b/i.test(authors)) return true;
  if (/\b(?:supervised by|thesis committee|computational results?|variable meaning|publication date|publisher)\b/i.test(authors)) return true;
  if (/\b(?:Year Plan|Objectives?|Measures?|Action Plan|Energy Resources?|Agriculture Waste|Regional Representative|Centro Internacional de Agricultur\w*|International Center for Tropical Agriculture)\b/i.test(authors)) return true;
  return false;
}

function shouldPreferFileTitle(metadataTitle: string, fileTitle: string) {
  const metadata = cleanTitleCandidate(metadataTitle);
  if (!metadata) return true;
  if (!isUsefulMetadataTitle(metadata)) return true;
  if (shouldRejectMetadataTitle(metadata)) return true;

  const fileCompact = fileTitle.replace(/\s+/g, "").toLowerCase();
  const metadataCompact = metadata.replace(/\s+/g, "").toLowerCase();
  const cjkFile = /[\u4e00-\u9fff]/.test(fileTitle);
  const overlap = sharedTokenRatio(fileTitle, metadata);
  if (cjkFile && looksLikeTruncatedTitle(metadata, fileTitle)) return true;
  if (fileCompact.length >= 8 && metadataCompact.includes(fileCompact) && metadataCompact.length > fileCompact.length + 2) return false;
  if (cjkFile && /[图表]\s*\d|关键词|摘要|作者单位|内容提要|专题研究|WorldAgriculture|^[一二三四五六七八九十]是|^[\u4e00-\u9fff]{1,4}等[:：]/i.test(metadata)) return true;
  if (cjkFile && metadata.length > fileTitle.length + 14 && /[，,。；;]/.test(metadata)) return true;
  if (cjkFile && metadata.length > 42 && overlap < 0.22 && /(引言|摘要|关键词|背景|现状|近年来|党的|党中央|包括|加工|节约|流通成本|制度|政策|机制|路径|问题|挑战|影响|促进|推动|显示|表明)/.test(metadata)) return true;
  if (cjkFile && /[①②③④⑤⑥⑦⑧⑨⑩]/.test(metadata)) return true;
  if (cjkFile && metadata.length > 80 && overlap < 0.35) return true;
  if (/[A-Za-z]/.test(fileTitle) && fileTitle.length >= 18 && metadata.length > fileTitle.length + 30 && /[.!?。！？；;]/.test(metadata)) return true;
  if (looksLikeExtractedBodyTitle(metadata)) return true;
  return titleScore(fileTitle) >= titleScore(metadata) + 1.5;
}

function looksLikeTruncatedTitle(currentTitle: string, fileTitle: string) {
  const current = cleanTitleCandidate(currentTitle);
  const file = cleanTitleCandidate(fileTitle);
  if (!current || !file || current === file) return false;
  const currentCompact = current.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
  const fileCompact = file.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, "").toLowerCase();
  if (currentCompact.length < 4 || fileCompact.length < currentCompact.length + 6) return false;
  if (fileCompact.startsWith(currentCompact) || fileCompact.includes(currentCompact)) return true;
  if (currentCompact.length <= 14 && sharedTokenRatio(current, file) >= 0.45) return true;
  return false;
}

function shouldRejectMetadataTitle(title: string) {
  return /Public Disclosure Authorized|关键词|关键字|作者单位|内容提要|专题研究|WorldAgriculture|^Table\s*\d|^Figure\s*\d|图\s*\d|表\s*\d|基金项目|作者简介|通讯作者|^郾|^年份|人均可支配|^本文|^本研究|^文章|高人力资本.*低人力资本|劳动力向发达地区转移|^[A-Z][A-Za-z'.-]+\s+[A-Z]\.\s+[A-Z][A-Za-z'.-]+.*\b(What|This|The|We|In this)\b|^[一二三四五六七八九十]是|^[\u4e00-\u9fff]{1,4}等[:：]|^\d+(?:\.\d+)?[.、]|^[一二三四五六七八九十]+[、.．]\s*|需求内容.*需求强度|非常迫切.*迫切需要|根本不需要|样本数|变量定义|平均值|标准差|农业服务主体通过|托管服务开展情况|无法完全掌握|生态振兴|路径优化引言|加工[①②③④⑤⑥⑦⑧⑨⑩]|节约流通成本|党的.*以来.*党中央|E-GOVERNMENT\s*\d{4}年|Study\s*&\s*Exploration|^水平[（(]?[一二三四五六七八九十]+[）)]?/i.test(title);
}

function sharedTokenRatio(left: string, right: string) {
  const leftText = cleanTitleCandidate(left).replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, " ").toLowerCase();
  const rightText = cleanTitleCandidate(right).replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, " ").toLowerCase();
  const tokens = new Set<string>();
  for (const token of leftText.match(/[\u4e00-\u9fff]{2,}|[a-z]{4,}/g) || []) {
    if (token.length >= 2) tokens.add(token);
    if (/[\u4e00-\u9fff]/.test(token) && token.length > 6) {
      for (let index = 0; index <= token.length - 4; index += 2) tokens.add(token.slice(index, index + 4));
    }
  }
  if (!tokens.size) return 0;
  let hits = 0;
  for (const token of tokens) {
    if (rightText.includes(token)) hits += 1;
  }
  return hits / tokens.size;
}

function looksLikeExtractedBodyTitle(title: string) {
  const text = normalizeLine(title);
  const punctuationCount = text.match(/[，,。.;；：:]/g)?.length ?? 0;
  const bodyVerb = /(本文|本研究|文章|研究发现|研究表明|结果表明|分析认为|实证测算|测算表明|构建了|构建|包括|采用|利用|基于|通过|指出|认为|阐释|提出|建议|促进|推动|显示|表明)/i.test(text);
  if (/^[一二三四五六七八九十]+[、.．]\s*/.test(text)) return true;
  if (/需求内容.*需求强度|非常迫切.*迫切需要|根本不需要|样本数|变量定义|平均值|标准差|农业服务主体通过|托管服务开展情况/.test(text)) return true;
  if (/^(此外|因此|同时|这意味着|一方面|另一方面)/.test(text) && text.length > 30) return true;
  if (/^(本文|本研究|文章)/.test(text) && text.length > 20) return true;
  if (text.length > 48 && bodyVerb && punctuationCount >= 1) return true;
  if (text.length > 40 && bodyVerb) return true;
  if (text.length > 72 && bodyVerb) return true;
  if (text.length > 96 && punctuationCount >= 1 && /[\u4e00-\u9fff]/.test(text)) return true;
  if (/[A-Z][A-Za-z'.-]+\s+[A-Z]\.\s+[A-Z][A-Za-z'.-]+.*\b(What|This|The|We|In this)\b/.test(text) && text.length > 40) return true;
  if (/高人力资本.*低人力资本|劳动力向发达地区转移|产业转移.*乡村劳动力/.test(text)) return true;
  if (/^(一|二|三|四|五|六|七|八|九|十)[、.．]\s*[\u4e00-\u9fff]{8,}.*(下|上|中|存在|制约|影响|促进)/.test(text)) return true;
  return false;
}

function optionalClean(value?: string | number | null, max = 260) {
  const cleaned = safeCleanValue(value, "", max);
  return cleaned || undefined;
}

function cleanKeywordCandidate(value?: string | null) {
  if (!value) return undefined;
  const cleaned = normalizeLine(value)
    .replace(/\s*(?:一[、.．]\s*引言|1\.?\s+Introduction)\s*.*$/i, "")
    .replace(/\bDOI\s*[:：]?.*$/i, "")
    .replace(/10\.\d{4,9}\/.*$/i, "")
    .replace(/\[\s*\d+\s*\].*$/i, "")
    .replace(/(中国图书分类号|中图分类号|文献标识码|文章编号|基金项目|作者简介|收稿日期)\s*[:：]?.*$/i, "")
    .replace(/\s*(abstract|introduction|引言)\s*[:：]?.*$/i, "")
    .replace(/[：:][”"》】）)]?.*$/i, "")
    .replace(/(?<=[\u4e00-\u9fff])\d+\.?$/u, "")
    .replace(/\s+\d+\.?$/i, "")
    .replace(/[；;，,、]\s*$/g, "")
    .trim();
  if (cleaned.length < 2) return undefined;
  return cleaned.length > 180 ? cleaned.slice(0, 180).trim() : cleaned;
}

function cleanAbstractCandidate(value?: string | null) {
  const cleaned = optionalClean(value, 1800);
  if (!cleaned || !isReadableAbstractCandidate(cleaned)) return undefined;
  return cleaned;
}

function extractInlineChineseAbstract(text: string) {
  const match = text.match(/(?:内容提要|摘要)\s*(?:[:\uFF1A])\s*([\s\S]{80,1400}?)(?=(?:关键词|关键字|Key\s*words?|Keywords?|一[、.．]\s*引言|引言|1\.?\s+Introduction))/i);
  return match?.[1]?.replace(/\s+/g, " ").trim();
}

function isReadableAbstractCandidate(value: string) {
  const text = safeCleanValue(value, "", 1800);
  if (!text || isLikelyMojibake(text)) return false;
  if (/DOI\s*[:：]?|http\/\/|www\.|Acta\s*Ecologica\s*Sinica/i.test(text)) return false;
  const compact = text.replace(/\s+/g, "");
  const cjkCount = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const asciiLetterCount = compact.match(/[A-Za-z]/g)?.length ?? 0;
  if (cjkCount >= 40) return true;
  if (asciiLetterCount >= 80 && /[A-Za-z]{36,}/.test(text.replace(/https?:\/\/\S+/g, ""))) return false;
  const words = text.match(/[A-Za-z][A-Za-z'-]{2,}/g)?.length ?? 0;
  return words >= 18 || cjkCount >= 20;
}

export function normalizeAcademicLine(line: string) {
  return repairAcademicSpacing(repairMojibakeArtifacts(normalizeFullwidth(line)).replace(/[\u00a0\u00ad]/g, " ").replace(/\s+/g, " ").trim());
}

function normalizeLine(line: string) {
  return normalizeAcademicLine(line);
}

function isNoiseLine(line: string) {
  if (line.length <= 1) return true;
  const visible = line.replace(/\s/g, "").length || 1;
  const readable = line.match(/[\p{L}\p{N}\u4e00-\u9fff]/gu)?.length ?? 0;
  const letters = line.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = line.match(/\d/g)?.length ?? 0;
  const replacement = line.match(/[\uFFFD锟�]/g)?.length ?? 0;
  if (readable / visible < 0.3 || replacement / visible > 0.25) return true;
  return visible > 30 && digits / visible > 0.72 && letters / visible < 0.2;
}

function guessTitle(lines: string[], fileName?: string | null) {
  const fileTitle = filenameTitle(fileName);
  const shouldInspectFirstPage = hasResearchLibraryFilePrefix(fileName) || /(?:SSRN|preprint|chapter[_\s-]*extract)/i.test(String(fileName || ""));
  if (!shouldInspectFirstPage && isUsefulMetadataTitle(fileTitle) && !/^(?:paper|article|document|scan|proof|untitled)(?:[\s_-]*\d+)?$/i.test(fileTitle)) {
    return safeCleanValue(fileTitle, "未命名文献", 180);
  }
  const pool = lines.slice(0, 70).map((line) => line.slice(0, 360));
  const stopIndex = pool.findIndex((line, index) => index > 0 && /^(abstract|摘要|keywords?|关键词|introduction|引言)\b/i.test(line));
  const head = pool.slice(0, stopIndex > 0 ? Math.min(stopIndex, 35) : 28);
  const candidates: { title: string; score: number }[] = [];
  if (isUsefulMetadataTitle(fileTitle)) addTitleCandidate(candidates, fileTitle);
  const labeledDocumentTitle = extractLabeledDocumentTitle(lines);
  if (labeledDocumentTitle) return labeledDocumentTitle;
  const thesisTitle = lines
    .slice(0, 12)
    .join(" ")
    .match(/thesis\s+entitled\s*[:：]?\s*[“\"]([^”\"]{12,220})[”\"]/i)?.[1];
  if (thesisTitle && isUsefulMetadataTitle(thesisTitle)) return cleanTitleCandidate(thesisTitle);
  for (const rawLine of lines.slice(0, 12)) {
    const anchoredTitle = extractTitleFromFileAnchor(rawLine.slice(0, 1800), fileTitle);
    if (anchoredTitle) addTitleCandidate(candidates, anchoredTitle);
  }

  for (let index = 0; index < head.length; index += 1) {
    const anchoredTitle = extractTitleFromFileAnchor(head[index], fileTitle);
    if (anchoredTitle) addTitleCandidate(candidates, anchoredTitle);
    const inlineTitle = extractInlineTitleAfterCitation(head[index], head[index + 1] || "");
    if (inlineTitle) addTitleCandidate(candidates, inlineTitle);
    const titleAfterJournalHeader = extractTitleAfterJournalHeader(head[index]);
    if (titleAfterJournalHeader) addTitleCandidate(candidates, titleAfterJournalHeader);

    const line = cleanTitleCandidate(head[index]);
    addTitleCandidate(candidates, line);

    const next = cleanTitleCandidate(head[index + 1] || "");
    if (shouldJoinTitleLines(line, next)) addTitleCandidate(candidates, `${line} ${next}`);

    const third = cleanTitleCandidate(head[index + 2] || "");
    if (shouldJoinTitleLines(line, next) && shouldJoinTitleLines(`${line} ${next}`, third)) addTitleCandidate(candidates, `${line} ${next} ${third}`);
  }

  candidates.sort((a, b) => b.score - a.score || b.title.length - a.title.length);
  return safeCleanValue(candidates[0]?.title || filenameTitle(fileName), "未命名文献", 260);
}

function extractLabeledDocumentTitle(lines: string[]) {
  const lead = lines.slice(0, 20).join(" ");
  const match = lead.match(
    /(?:Title\s*\/\s*Subtitle|Thesis\s+title|Dissertation\s+title)\s*[:\uFF1A]\s*(.{12,320}?)(?=\s+(?:Academic\s+advisor|Co-advisor|Supervisor|Co-supervisor|Promotor|Submitted|Submission\s+date|Name\s+of\s+department|Department\s*[:\uFF1A])|$)/i,
  );
  const title = cleanTitleCandidate(match?.[1]);
  return isUsefulMetadataTitle(title) ? title : "";
}

function extractTitleFromFileAnchor(line: string, fileTitle: string) {
  const source = normalizeLine(line);
  const anchor = cleanTitleCandidate(fileTitle);
  if (!source || !isUsefulFileTitle(anchor) || anchor.length < 14) return "";
  let start = source.toLocaleLowerCase().lastIndexOf(anchor.toLocaleLowerCase());
  if (start < 0 && /[A-Za-z]/.test(anchor)) {
    const words = anchor.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g)?.slice(0, 9) || [];
    if (words.length >= 5) {
      const pattern = words.map(escapeRegExp).join("[^A-Za-z0-9]{0,5}");
      const matches = Array.from(source.matchAll(new RegExp(pattern, "ig")));
      start = matches.at(-1)?.index ?? -1;
    }
  }
  if (start < 0) return "";
  return cleanTitleCandidate(source.slice(start));
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractInlineTitleAfterCitation(line: string, nextLine: string) {
  const match = normalizeLine(line).match(/\b\d{1,4}\s*[:：]\s*\d{1,4}\s*[–—-]\s*\d{1,4}\s+(.+)$/);
  if (!match?.[1]) return "";
  const first = cleanTitleCandidate(match[1]);
  const next = cleanTitleCandidate(nextLine);
  if (shouldJoinTitleLines(first, next)) return `${first} ${next}`;
  return first;
}

function extractTitleAfterJournalHeader(line: string) {
  const normalized = normalizeLine(line);
  if (!/(Vol\.|No\.|第\s*\d+\s*卷|第\s*\d+\s*期|China\s*Economic\s*Quarterly|经济学\s*[（(]\s*季刊\s*[）)])/i.test(normalized)) return "";
  const match =
    normalized.match(/(?:China\s*Economic\s*Quarterly|经济学\s*[（(]\s*季刊\s*[）)]|Vol\.?\s*\d+.*?No\.?\s*\d+|(?:19|20)\d{2}\s*年\s*\d+\s*月).*?(?:March|April|May|June|July|August|September|October|November|December)?[,]?\s*(?:19|20)?\d{0,4}\s*(.+)$/i) ||
    normalized.match(/(?:第\s*\d+\s*卷\s*第\s*\d+\s*期|(?:19|20)\d{2}\s*年\s*\d+\s*月)(.+)$/i);
  return trimInlineChineseTitle(match?.[1] || "");
}

function trimInlineChineseTitle(value: string) {
  const cleaned = cleanTitleCandidate(value);
  if (!cleaned) return "";
  const beforeAbstract = cleaned.replace(/(摘要|Abstract)\s*[:：]?.*$/i, "").trim();
  const candidate = splitInlineTitleBeforeAuthor(beforeAbstract) || beforeAbstract;
  return cleanTitleCandidate(candidate);
}

const inlineAuthorStopWords = new Set(["来自", "基于", "关于", "研究", "分析", "影响", "机制", "路径", "证据", "农村", "农业", "数字", "经济", "如何", "促进", "中国"]);
const commonChineseSurnameChars = "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴宋庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔吉龚程邢裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘斜厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲台从鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍璩桑桂濮牛寿通边扈燕冀浦尚农温庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公";

function splitInlineTitleBeforeAuthor(value: string) {
  const source = normalizeLine(value);
  const cuePattern = /^(本文|本研究|文章|电子商务|农村|农业|基于|随着|在|从|通过|能够|可以|对|为|是|,|，|。)/;
  const maxStart = Math.min(source.length - 4, 180);
  for (let start = 8; start <= maxStart; start += 1) {
    for (let length = 2; length <= 4; length += 1) {
      const name = source.slice(start, start + length);
      const rest = source.slice(start + length, start + length + 14);
      if (!/^[\u4e00-\u9fff]{2,4}$/.test(name) || inlineAuthorStopWords.has(name) || !commonChineseSurnameChars.includes(name[0] || "")) continue;
      if (!cuePattern.test(rest)) continue;
      const candidate = source.slice(0, start).trim();
      if (/[—–-]+$/.test(candidate)) continue;
      if (candidate.length >= 8 && /[?？：:—]|研究|分析|影响|机制|路径|证据|效应|评价|测度|探讨/.test(candidate)) return candidate;
    }
  }
  return "";
}

function addTitleCandidate(candidates: { title: string; score: number }[], candidate: string) {
  const title = cleanTitleCandidate(candidate);
  if (!isUsefulMetadataTitle(title)) return;
  candidates.push({ title, score: titleScore(title) });
}

function cleanTitleCandidate(candidate?: string | null) {
  let value = normalizeLine(String(candidate || "").slice(0, 480))
    .replace(/^(?:article\s+title|title|题名|论文题目)\s*[:：]\s*/i, "")
    .replace(/^(?:country\s+report|research\s+article|original\s+article(?:\s+open\s+access)?|review\s+article|article|paper\s+[IVXLC]+)\s*[:：-]?\s*/i, "")
    .replace(/^\d+\s+/, "")
    .replace(/[※*†‡§]+/g, "")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .replace(/(?<=[A-Za-z])([’'])(?=[A-Za-z]{4,}\b)/g, "$1 ")
    .trim();

  if (!value) return "";
  if (/^Citation\s*:/i.test(value) && /[.)]\s*Article\s+(?=[A-Z])/i.test(value)) {
    value = value.replace(/^.*[.)]\s*Article\s+(?=[A-Z])/i, "");
  }
  if (/^(?:author names?|affiliations?)\s*[:：]/i.test(value)) return "";
  if (value.includes("|")) value = value.split("|").pop()?.trim() || value;
  const abstractIndex = value.search(/(?:^|[\s)）])(abstract|摘要)\s*[:：]?/i);
  if (abstractIndex > 8) value = value.slice(0, abstractIndex).trim();
  value = value.replace(/\s+Author names?\s*[:：].*$/i, "").trim();
  value = stripInlineChineseNumberedAuthorTail(stripInlineEnglishAuthorTail(stripKnownJournalPrefix(value)))
    .replace(/\s*Public Disclosure Authorized.*$/i, "")
    .replace(/^(专题研究[一二三四五六七八九十\d]*[:：]?)\s*/i, "")
    .replace(/^World\s*Agriculture\s*\d{2,4}[^A-Za-z\u4e00-\u9fff]+/i, "")
    .replace(/([\u4e00-\u9fff]{8,}(?:[：:——\-][\u4e00-\u9fff]{2,})?)(?:[\s_，、,;；]*[\u4e00-\u9fff]{2,4}){1,8}\s*[（(].*$/, "$1")
    .replace(/([\u4e00-\u9fffA-Za-z?？:：——\-]{8,})\s*(?:①|②|\d+\s*,?\s*)+$/, "$1")
    .replace(/\s+[\u4e00-\u9fff]{2,4}\s*[（(].*$/, "")
    .replace(/\s+\d{4}\s*[-,，].*$/, "")
    .replace(/[?？]?\s*[\u4e00-\u9fff]{2,4}\d(?:\s*[\u4e00-\u9fff]{2,4}\d){1,10}\s*[（(]\s*\d.*$/u, "")
    .trim();
  value = value
    .replace(/\s*\.?\s*(?:https?:\/\/)?(?:dx\.)?doi\.org\/10\..*$/i, "")
    .replace(/\s*\.\s*PLoS\s+ONE\s+(?:pone\.)?\d+.*$/i, "")
    .replace(/\s+Academic Editor\s*:.*$/i, "")
    .replace(/\s+(?:Academic\s+advisor|Co-advisor|Supervisor|Co-supervisor|Promotor|Submitted|Submission\s+date)\s*[:\uFF1A].*$/i, "")
    .replace(/\.\s*Patancheru\s+\d{3}\s+\d{3}.*$/i, "")
    .replace(/\s*[&|]+\s*$/g, "")
    .replace(/\s+\.?\s*(?:Renewable Agriculture and|Food Systems|Agronomy|Sustainability|Animals)\s*$/i, "")
    .replace(/(?<=[a-z])(?=China(?:'s|’s|\b))/g, " ")
    .trim();
  return dedupeRepeatedTitle(value);
}

function stripInlineChineseNumberedAuthorTail(value: string) {
  const match = normalizeLine(value).match(
    /^(.{8,}?)[?？]?\s*(?:[\u4e00-\u9fff]{2,4})\s*\d+(?:\s*[,，]\s*\d+)*(?:\s*[,，、;；]?\s*[\u4e00-\u9fff]{2,4}\s*\d+(?:\s*[,，]\s*\d+)*){0,10}(?:\s*[（(].*)?$/u,
  );
  return match?.[1]?.replace(/\s+([—–])/g, "$1").replace(/[?？,，、;；\s]+$/g, "").trim() || value;
}

function stripInlineEnglishAuthorTail(value: string) {
  const authorStart =
    value.match(
      /^(.{16,}?)(?=\s+[A-Z][A-Za-z'’.-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][A-Za-z'’.-]+){1,2}ID\s*\d)/,
    )?.[1] ||
    value.match(
      /^(.{16,}?)(?=\s+(?:and\s+)?[A-Z][A-Za-z'’.-]+(?:\s+(?:[A-Z]\.|[A-Z][A-Za-z'’.-]+|de|De|van|Van|von|Von)){1,4}\s*\d+(?:\s*,\s*\d+)*(?=\s*[,;&*]|\s+(?:and\s+)?[A-Z]|$))/,
    )?.[1] ||
    value.match(
      /^(.{16,}?)(?=\s+[A-Z][A-Za-z'’.-]+\s+(?:[A-Z]\.|de\s+|van\s+|von\s+)?[A-Z][A-Za-z'’.-]+[a-f]\s*[,;])/,
    )?.[1] ||
    value.match(
      /^(.{16,}?)(?=\s+[A-Z][A-Za-z'.-]+\s+[A-Z][A-Za-z'.-]+(?:\s*[a-f]|\s*\d+(?:,\d+)*)(?:\s*[,;&*]|$))/,
    )?.[1] ||
    value.match(
      /^(.{16,}?)(?=\s+[A-Z][A-Za-z'.-]+(?:\s+[A-Z]\.){1,3}\s+[A-Z][A-Za-z'.-]+(?:\s*[a-f]|\s*\d+(?:,\d+)*)(?:\s*[,;&*]|$))/,
    )?.[1] ||
    value.match(
      /^(.{16,}?)(?=\s+[A-Z][A-Za-z'.-]+\s+(?:De|de|Da|da|Van|van|Von|von|Del|del|La|la)\s+[A-Z][A-Za-z'.-]+\d+(?:\s|,|$))/,
    )?.[1] ||
    value.match(/^(.{16,}?)(?=\s+[A-Z][a-z]+[A-Z][A-Za-z'.-]+\s*\d+(?:\s|,|$))/)?.[1] ||
    value.match(
      /^(.{20,}?)(?=\s+[A-Z][A-Za-z'.-]+\s+[A-Z][A-Za-z'.-]+\s*,\s*[A-Z][A-Za-z'.-]+\s+[A-Z][A-Za-z'.-]+)/,
    )?.[1];
  if (!authorStart) return value;
  let title = authorStart.trim();
  let tail = value.slice(authorStart.length).trim();
  while (tail) {
    const token = tail.match(/^(?:and\s+)?([A-Z][A-Za-z'’.-]+)/)?.[1];
    if (!token) break;
    const normalized = token.toLowerCase();
    const needsTitleWord = /\b(?:from|in|of|for|to)$/i.test(title) || englishAuthorStopWords.has(normalized) || titleGeographyWords.has(normalized);
    if (!needsTitleWord) break;
    title = `${title} ${token}`.trim();
    tail = tail.replace(/^(?:and\s+)?[A-Z][A-Za-z'’.-]+\s*/i, "");
  }
  return title;
}

function shouldJoinTitleLines(left: string, right: string) {
  if (!left || !right) return false;
  if (left.length + right.length > 260) return false;
  if (!isUsefulMetadataTitle(left) && left.length > 30) return false;
  if (isBadTitleLine(right) || isAuthorLine(right) || isLikelyJournalLine(right)) return false;
  if (/^(?:[-—–]+\s*)?(?:Evidence from|Empirical evidence|Based on|A case study|来自|基于)\b/i.test(right)) return true;
  if (/[。！？.!?]$/.test(left)) return false;
  return right.length >= 6 && right.length <= 120;
}

function titleScore(title: string) {
  const compact = title.replace(/\s+/g, "");
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const words = title.match(/[A-Za-z][A-Za-z-]{2,}/g)?.length ?? 0;
  let score = 0;
  if (title.length >= 14 && title.length <= 260) score += 4;
  if (letters >= 10) score += 3;
  if (words >= 4 || /[\u4e00-\u9fff]{6,}/.test(title)) score += 2;
  if (/[：:,-]/.test(title)) score += 0.5;
  if (digitRatio(title) > 0.18) score -= 2;
  if (metadataNoisePattern.test(title)) score -= 5;
  if (isInstitutionOnlyLine(title) || isAuthorLine(title) || isLikelyJournalLine(title)) score -= 4;
  return score - Math.max(0, digits - letters) * 0.1;
}

function isMoreSpecificAcademicTitle(metadataTitle: string, fileTitle: string) {
  const metadata = metadataTitle.replace(/\s+/g, " ").trim();
  const file = fileTitle.replace(/\s+/g, " ").trim();
  if (!metadata) return false;
  if (!file) return true;
  if (metadata.toLowerCase() === file.toLowerCase()) return true;
  if (metadata.length >= 18 && metadata.length > file.length * 1.2) return true;
  if (/[:：?？]/.test(metadata) && metadata.length >= file.length) return true;
  return false;
}

function isBadTitleLine(line: string) {
  if (!line || isLikelyMojibake(line)) return true;
  if (/^and\s+[A-Z]/.test(line)) return true;
  if (metadataNoisePattern.test(line)) return true;
  if (isLikelyBodySentence(line)) return true;
  if (line.length > 220) return true;
  if (/^(abstract|摘要|keywords?|key words|关键词|references|参考文献|introduction|引言)(\s*[:：].*)?$/i.test(line)) return true;
  return false;
}

function guessAuthors(lines: string[], title?: string) {
  const titleClean = cleanTitleCandidate(title);
  const pool = lines.slice(0, 35).map((line) => normalizeLine(line));
  const explicitDocumentAuthor = extractExplicitDocumentAuthor(pool);
  if (explicitDocumentAuthor) return explicitDocumentAuthor;
  const inlineChineseAuthors = extractChineseAuthorsNearTitle(pool, titleClean);
  if (inlineChineseAuthors) return inlineChineseAuthors;
  const numberedChineseAuthors = extractNumberedChineseAuthors(pool);
  if (numberedChineseAuthors) return numberedChineseAuthors;

  for (const rawLine of pool) {
    if (!rawLine || rawLine === titleClean) continue;
    const labeledEnglishAuthors = extractLabeledEnglishAuthors(rawLine);
    if (labeledEnglishAuthors) return labeledEnglishAuthors;
    const inlineEnglishAuthors = extractInlineEnglishAuthors(rawLine);
    if (inlineEnglishAuthors) return inlineEnglishAuthors;
    if (/^(?:Cite this article|Citation\s*:|Download date|UVM ScholarWorks)\b/i.test(rawLine)) continue;
    const structuredEnglishAuthors = extractStructuredEnglishAuthors(rawLine, titleClean);
    if (structuredEnglishAuthors) return structuredEnglishAuthors;
    if (titleClean && rawLine.includes(titleClean)) {
      const inlineAuthors = extractTrailingChineseAuthorsFromTitleLine(rawLine, titleClean);
      if (inlineAuthors) return inlineAuthors;
      continue;
    }
    const line = rawLine.replace(/\d+$/g, "").trim();
    const englishBeforeAbstract = line.match(/^(.{8,140}?)\s+(?=(What|This|The|We|In this|To help|Results?|Abstract)\b)/i)?.[1];
    if (englishBeforeAbstract && isEnglishAuthorLine(englishBeforeAbstract)) return normalizeAuthorList(englishBeforeAbstract);

    if (isBadTitleLine(line) || isLikelyJournalLine(line)) continue;

    const chineseBeforeAffiliation = line.match(/^([\u4e00-\u9fff]{2,4}(?:[，,、;；\s]+[\u4e00-\u9fff]{2,4}){0,8})\s*[（(]/)?.[1];
    if (chineseBeforeAffiliation) return normalizeAuthorList(chineseBeforeAffiliation);

    const chineseFootnoteAuthors = line.match(/^[*＊]?\s*([\u4e00-\u9fff]{2,4}(?:[，,、;；\s]+[\u4e00-\u9fff]{2,4}){0,8})\s*[，,]\s*[^。；;]{0,60}(大学|学院|研究中心|研究院)/)?.[1];
    if (chineseFootnoteAuthors) return normalizeAuthorList(chineseFootnoteAuthors);

    if (isChineseAuthorLine(line)) return normalizeAuthorList(line);
    if (isEnglishAuthorLine(line)) return normalizeAuthorList(line);
  }

  const firstLineWithTitle = pool.find((line) => titleClean && line.includes(titleClean) && /[\u4e00-\u9fff]{2,4}\s*[（(]/.test(line));
  const trailingStart = firstLineWithTitle && titleClean ? firstLineWithTitle.lastIndexOf(titleClean) + titleClean.length : -1;
  const trailingChineseAuthor = trailingStart > 0 ? firstLineWithTitle?.slice(trailingStart).match(/([\u4e00-\u9fff]{2,4}(?:[，,、;；\s]+[\u4e00-\u9fff]{2,4}){0,8})\s*[（(]/)?.[1] : undefined;
  const inlineTrailingAuthor =
    trailingStart > 0
      ? firstLineWithTitle?.slice(trailingStart).match(/^([\u4e00-\u9fff]{2,4})(?=(本文|本研究|文章|电子商务|农村|农业|基于|随着|在|从|通过|能够|可以|对|为|是|,|，|。))/)?.[1]
      : undefined;
  return trailingChineseAuthor ? normalizeAuthorList(trailingChineseAuthor) : inlineTrailingAuthor ? normalizeAuthorList(inlineTrailingAuthor) : undefined;
}

function extractExplicitDocumentAuthor(lines: string[]) {
  const lead = lines.slice(0, 20).join(" ");
  const match = lead.match(
    /\bAuthor\s*[:\uFF1A]\s*([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){1,3})(?=\s+(?:Title\s*\/\s*Subtitle|Academic\s+advisor|Co-advisor|Supervisor|Co-supervisor|Submitted|Department\s*[:\uFF1A]))/,
  );
  const author = normalizeLine(match?.[1] || "");
  return author && isEnglishAuthorName(author) ? author : undefined;
}

function extractChineseAuthorsNearTitle(lines: string[], title: string) {
  if (!title || !/[\u4e00-\u9fff]/u.test(title)) return undefined;
  for (const line of lines.slice(0, 35)) {
    const titleIndex = line.indexOf(title);
    if (titleIndex < 0) continue;
    const tail = line
      .slice(titleIndex + title.length)
      .replace(/^[\s.…·—-]+/u, "")
      .replace(/[（(]\s*\d{1,4}\s*[）)].*$/u, "")
      .trim();
    const match = tail.match(/^([\u4e00-\u9fff]{2,4}(?:\s*[,，、;；]\s*[\u4e00-\u9fff]{2,4}){1,10})/u)?.[1];
    if (!match) continue;
    const names = normalizeAuthorList(match).split("; ").filter((name) => commonChineseSurnameChars.includes(name[0] || ""));
    if (names.length >= 2) return names.join("; ");
  }
  return undefined;
}

function extractNumberedChineseAuthors(lines: string[]) {
  const names: string[] = [];
  for (const line of lines.slice(0, 24)) {
    const abstractIndex = line.search(/(?:摘要|Abstract)\s*[:：]/i);
    const frontMatter = abstractIndex >= 0 ? line.slice(0, abstractIndex) : line;
    if (/^(?:摘要|关键词|Abstract|Keywords?)\b/i.test(line)) break;
    for (const match of frontMatter.matchAll(/(?:^|[?？,，、;；\s])([\u4e00-\u9fff]{2,4})\s*\d+(?:\s*[,，]\s*\d+)*\s*[*＊]?/gu)) {
      const name = match[1];
      if (!commonChineseSurnameChars.includes(name[0] || "") || inlineAuthorStopWords.has(name)) continue;
      if (!names.includes(name)) names.push(name);
    }
    if (abstractIndex >= 0) break;
  }
  return names.length >= 2 && names.length <= 12 ? names.join("; ") : undefined;
}

function extractStructuredEnglishAuthors(line: string, title: string) {
  const source = normalizeLine(line);
  let candidate = source;
  if (title) {
    const titleIndex = source.toLocaleLowerCase().lastIndexOf(title.toLocaleLowerCase());
    if (titleIndex >= 0) candidate = source.slice(titleIndex + title.length);
  }
  candidate = candidate
    .replace(/^\s*(?:&|and)\s+/i, "")
    .replace(/\b(?:Affiliations?|Departments?|Abstract|Keywords?|Correspondence|Citation)\b[\s\S]*$/i, "")
    .trim();
  if (!candidate || candidate.length > 900) return undefined;

  const found: Array<{ index: number; name: string }> = [];
  const pattern = /(?:^|[,;]\s*|\s+and\s+|\s+)([A-Z][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+(?:\s+(?:[A-Z]\.|(?:de|De|van|Van|von|Von|da|Da|del|Del|la|La)|[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+)){1,3}?)(?:ID)?\s*(\d+(?:\s*,\s*\d+)*|[a-f])(?=\s*(?:[,;*⁎]|\band\b|[A-Z]|$))/gu;
  for (const match of candidate.matchAll(pattern)) {
    const name = normalizeLine(match[1]).replace(/\s+/g, " ").trim();
    const tokens = name.split(/\s+/).filter(Boolean);
    if (tokens.length < 2 || tokens.length > 5) continue;
    if (tokens.some((token) => englishAuthorStopWords.has(token.replace(/[^A-Za-z]/g, "").toLowerCase()))) continue;
    found.push({ index: match.index ?? 0, name });
  }
  const names = Array.from(new Map(found.sort((a, b) => a.index - b.index).map((item) => [item.name, item.name])).values());
  return names.length >= 2 && names.length <= 12 ? names.join("; ") : undefined;
}

function extractLabeledEnglishAuthors(line: string) {
  const candidate = line.match(/\bAuthor names?\s*[:：]\s*(.+?)(?=\s*[*†‡§]*\s*Affiliations?\s*[:：]|$)/i)?.[1]?.trim();
  if (!candidate) return undefined;
  const rawNames = candidate.split(/\s*(?:,|;|\band\b)\s*/i).map((name) => name.replace(/[*†‡§]+$/g, "").trim()).filter(Boolean);
  if (!rawNames.length || rawNames.length > 12) return undefined;
  const affiliationMarkers = rawNames
    .map((name) => name.match(/[A-Za-z'.-]{3,}([a-f])$/)?.[1])
    .filter((marker): marker is string => Boolean(marker));
  const hasAffiliationSuffixes = new Set(affiliationMarkers).size >= 2;
  const names = rawNames.map((name) => {
    if (!hasAffiliationSuffixes) return name;
    const parts = name.split(/\s+/);
    const last = parts.at(-1) || "";
    if (/^[A-Za-z'.-]{3,}[a-f]$/.test(last)) parts[parts.length - 1] = last.slice(0, -1);
    return parts.join(" ");
  });
  return names.every(isEnglishAuthorName) ? names.join("; ") : undefined;
}

function extractInlineEnglishAuthors(line: string) {
  const names = Array.from(
    line.matchAll(/(?:^|[,;]\s*|\s)([A-Z][A-Za-z'.-]+\s+[A-Z][A-Za-z'.-]+)\s+[a-f](?=\s*(?:[,;*]|$))/g),
    (match) => match[1].trim(),
  );
  const unique = Array.from(new Set(names));
  if (unique.length < 2 || unique.length > 12 || !unique.every(isEnglishAuthorName)) return undefined;
  return unique.join("; ");
}

function extractTrailingChineseAuthorsFromTitleLine(line: string, title: string) {
  const titleEnd = line.lastIndexOf(title) + title.length;
  if (titleEnd < title.length) return undefined;
  const tail = line.slice(titleEnd).replace(/^[\s_:：—-]+/, "").trim();
  const match = tail.match(/^([\u4e00-\u9fff]{2,4}(?:\s*[,，、;；]\s*[\u4e00-\u9fff]{2,4}){1,8})(?:\s*[(（]|$)/)?.[1];
  return match ? normalizeAuthorList(match) : undefined;
}

function isChineseAuthorLine(line: string) {
  if (institutionPattern.test(line) || /\d{4}|摘要|关键词|基金|项目/.test(line)) return false;
  return /^[\u4e00-\u9fff]{2,4}(?:[，,、;；\s]+[\u4e00-\u9fff]{2,4}){0,8}$/.test(line);
}

function isEnglishAuthorLine(line: string) {
  if (/^and\s+/i.test(line)) return false;
  if (institutionPattern.test(line) || /\d{4}|abstract|keywords?|journal|review|university|@/i.test(line)) return false;
  if (/Public Disclosure Authorized|all rights reserved|World Bank|International Bank/i.test(line)) return false;
  const cleaned = line.replace(/\d|[*†‡§]/g, "").trim();
  const names = cleaned.split(/\s*(?:,|;|\band\b|&|•)\s*/i).filter(Boolean);
  if (!names.length || names.length > 12) return false;
  return names.every(isEnglishAuthorName);
}

function isEnglishAuthorName(name: string) {
  const cleaned = name.replace(/\s+/g, " ").trim();
  const tokens = cleaned
    .replace(/,/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 2 || tokens.length > 4) return false;
  if (tokens.some((token) => englishAuthorStopWords.has(token.replace(/[^A-Za-z]/g, "").toLowerCase()))) return false;
  return /^[A-Z][A-Za-z'.-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][A-Za-z'.-]+)+$/.test(cleaned) || /^[A-Z][A-Za-z'.-]+,\s*[A-Z](?:\.[A-Z])?\.?$/.test(cleaned);
}

function isAuthorLine(line: string) {
  return isChineseAuthorLine(line) || isEnglishAuthorLine(line);
}

function normalizeAuthorList(line: string) {
  return line
    .replace(/[（(].*$/, "")
    .replace(/\s+and\s+/gi, "; ")
    .replace(/[、，,；;•]+/g, "; ")
    .replace(/\s{2,}/g, " ")
    .split(";")
    .map((name) => name.trim())
    .filter(Boolean)
    .join("; ");
}

function guessAuthorsFromFileName(fileName?: string | null) {
  const raw = String(fileName || "").split(/[\\/]/).pop() || "";
  const withoutExt = decodeFileName(raw.replace(/\.pdf$/i, "").trim());
  const chineseAuthor = withoutExt.match(/[_\s-]+([\u4e00-\u9fff]{2,4}(?:等)?)$/u)?.[1];
  return chineseAuthor ? normalizeAuthorList(chineseAuthor) : undefined;
}

function guessJournal(lines: string[], title?: string) {
  const titleClean = cleanTitleCandidate(title);
  for (const [index, rawLine] of lines.slice(0, 60).entries()) {
    const line = normalizeLine(rawLine);
    if (!line) continue;
    if (/^(一|1)[、.．]?\s*(引\s*言|绪\s*论)|^introduction$/i.test(line)) break;

    const inlineSourceJournal = extractInlineSourceJournal(line);
    if (inlineSourceJournal && index < 40) return inlineSourceJournal;

    if (isActaEcologicaSignal(line) && index < 18) return "Acta Ecologica Sinica";

    const compactLine = compactCjk(line);
    const known = findKnownChineseJournalInLine(line);
    if (known && !isLikelyBodySentence(line) && (index < 30 || line.length <= 80 || compactLine.startsWith(compactCjk(known)))) return known;

    const english = line.match(knownEnglishJournalPattern)?.[1];
    if (english && index < 18) return optionalClean(normalizeJournalNameCandidate(cleanJournalName(english)), 160);

    if (isBadJournalLine(line)) continue;

    if (line === titleClean || line.includes(titleClean)) continue;

    if (isLikelyJournalLine(line)) return optionalClean(normalizeJournalNameCandidate(cleanJournalName(line)), 160);
  }

  return undefined;
}

function extractInlineSourceJournal(line: string) {
  const normalized = normalizeLine(line);
  const sourceMatch =
    normalized.match(/(?:来源|转载自|刊载于|发表于|原载|摘自)\s*[:：]?\s*《([^》]{2,32})》/) ||
    normalized.match(/《([^》]{2,32})》\s*编辑部/);
  const candidate = sourceMatch?.[1]?.trim();
  if (!candidate) return undefined;
  if (/论文|报告|课题|项目|基金|标题|作者|研究|案例|实验|调查/.test(candidate) && !knownChineseJournals.includes(candidate)) return undefined;
  return candidate;
}

function isBadJournalLine(line: string) {
  if (!line || isLikelyMojibake(line)) return true;
  if (/摘要|关键词|基金|项目|作者简介|通讯作者|研究方向|教授|讲师|硕士研究生|博士研究生|doi\s*:|http|www\.|@|参考文献|references/i.test(line)) return true;
  if (isAuthorLine(line)) return true;
  if (looksLikeCitationLine(line)) return true;
  return false;
}

function isLikelyJournalLine(line: string) {
  if (!line || line.length < 4 || line.length > 140) return false;
  if (isActaEcologicaSignal(line)) return true;
  if (findKnownChineseJournalInLine(line)) return true;
  if (knownEnglishJournalPattern.test(line)) return line.length <= 90 && !/(19|20)\d{2}/.test(line) && !looksLikeCitationLine(line);
  const hasJournalWord = /学报|期刊|杂志|研究|经济|管理|论坛|科学|评论|观察|装备|政务|Journal|Review|Quarterly|Economics|Policy|Development/i.test(line);
  const hasIssueSignal = /第\s*\d+\s*期|总第\s*\d+\s*期|卷|Vol\.|No\.|pp\./i.test(line);
  if (!hasJournalWord || !hasIssueSignal) return false;
  if (institutionPattern.test(line) && !/学报|Journal|Review/i.test(line)) return false;
  return true;
}

function isActaEcologicaSignal(line: string) {
  return line.replace(/[^A-Za-z]/g, "").toLowerCase().includes("actaecologicasinica");
}

function guessPublicationYear(lines: string[], fileName?: string | null, title?: string) {
  const fileYear = String(fileName || "").match(/(?:^|[^0-9])((?:19|20)\d{2})(?=[^0-9]|$)/)?.[1];
  if (fileYear && !isHistoricalRangeYear(Number(fileYear), String(fileName || ""))) return Number(fileYear);

  const titleClean = cleanTitleCandidate(title);
  // Some extractors collapse the whole article into one line. Bound the header
  // window so dates in references or sample periods cannot become publication years.
  const joinedHeadYear = guessPublicationYearFromContext(lines.slice(0, 35).join(" ").slice(0, 2500));
  if (joinedHeadYear) return joinedHeadYear;

  for (const [index, rawLine] of lines.slice(0, 28).entries()) {
    const line = normalizeSpacedYearText(normalizeLine(rawLine).slice(0, 2500));
    if (!line) continue;
    if (/^(?:\u53c2\u8003\u6587\u732e|references?|bibliography)(?:\s|[:：]|$)/i.test(line)) break;
    if (index <= 3 && /^(一|1)[、.．]?\s*(引\s*言|绪\s*论)|^introduction$/i.test(line)) return undefined;
    if (index <= 3 && looksLikeCitationLine(line)) return undefined;
    if (isLikelyBodySentence(line) && !/收稿日期|年第?\d*期|第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.|No\./i.test(line)) continue;

    const years = [...line.matchAll(/\b(19|20)\d{2}\b/g)]
      .map((match) => Number(match[0]))
      .filter((year) => year >= 1900 && year <= new Date().getFullYear() + 1)
      .filter((year) => !isHistoricalRangeYear(year, line));
    if (!years.length) continue;

    const compactLine = compactCjk(line);
    const hasIssueSignal = /年第?\d*期|年\/第?\d*期|第\s*\d+\s*期|总第\s*\d+\s*期|Vol\.|No\.|SN\.|Issue/i.test(line);
    const hasJournalSignal = Boolean(findKnownChineseJournalInLine(line)) || isLikelyJournalLine(line);
    const hasNearbyJournalSignal =
      index < 8 &&
      lines
        .slice(0, 12)
        .map((item) => normalizeLine(item))
        .some((item) => Boolean(findKnownChineseJournalInLine(item)) || isLikelyJournalLine(item));
    const hasReceiptSignal = /收稿日期|received/i.test(line);
    const hasTitleSignal = titleClean && compactLine.includes(compactCjk(titleClean));
    if (hasIssueSignal || hasJournalSignal || hasNearbyJournalSignal || hasReceiptSignal || (index < 8 && hasTitleSignal)) return years[0];
  }

  return undefined;
}

function normalizeSpacedYearText(line: string) {
  return line
    .replace(/\b([12])\s+([09])\s+(\d)\s+(\d)\b/g, "$1$2$3$4")
    .replace(/\b(20\d{2})\s*年\s*第\s*(\d)\s+(\d)\s*期\b/g, "$1年第$2$3期")
    .replace(/\b(20\d{2})\s*年\s*(\d)\s+(\d)\s*月\b/g, "$1年$2$3月");
}

function guessPublicationYearFromContext(context?: string | null) {
  const line = normalizeSpacedYearText(normalizeLine(String(context || "")));
  if (!line || !hasStrongPublicationYearSignal(line)) return undefined;
  const preferred =
    line.match(/网络首发日期\s*[:：]?\s*((?:19|20)\d{2})/i)?.[1] ||
    line.match(/(?:出版|发表|收稿日期)\s*[:：]?\s*((?:19|20)\d{2})/i)?.[1] ||
    line.match(/((?:19|20)\d{2})\s*年\s*(?:第?\s*\d+\s*期|\d+\s*月|第?\s*\d+\s*卷)/i)?.[1] ||
    line.match(/\b((?:19|20)\d{2})\s*[.．]\s*\d{1,2}\b/i)?.[1] ||
    line.match(/(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s*((?:19|20)\d{2})/i)?.[1];
  if (preferred && !isHistoricalRangeYear(Number(preferred), line)) return Number(preferred);
  const years = [...line.matchAll(/\b(19|20)\d{2}\b/g)]
    .map((match) => Number(match[0]))
    .filter((year) => year >= 1900 && year <= new Date().getFullYear() + 1)
    .filter((year) => !isHistoricalRangeYear(year, line));
  return years[0];
}

function hasStrongPublicationYearSignal(line: string) {
  return /(?:19|20)\d{2}\s*年\s*(?:第?\s*\d+\s*期|\d+\s*月|第?\s*\d+\s*卷)|\b(?:19|20)\d{2}\s*[.．]\s*\d{1,2}\b|(?:网络首发日期|收稿日期|出版|发表)\s*[:：]?\s*(?:19|20)\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s*(?:19|20)\d{2}|Vol\.?\s*\d+.*?(?:19|20)\d{2}/i.test(line);
}

function isHistoricalRangeYear(year: number, context: string) {
  if (!context) return false;
  if (year > new Date().getFullYear() + 1) return true;
  const escaped = String(year);
  const rangePattern = new RegExp(`${escaped}\\s*[~～—–-]\\s*(?:19|20)\\d{2}|(?:19|20)\\d{2}\\s*[~～—–-]\\s*${escaped}`);
  if (rangePattern.test(context)) return true;
  if (/(研究期|样本期|数据期|1978|改革开放|历史|演进|变化|趋势)/.test(context) && /[~～—–-]/.test(context)) return true;
  return false;
}

function cleanJournalName(line: string) {
  const cleaned = normalizeSpacedYearText(normalizeLine(line))
    .replace(/[,，]\s*(19|20)\d{2}.*$/, "")
    .replace(/^.*?\b(?:19|20)\d{2}\s*年\s*\d{1,2}\s*月\s*/, "")
    .replace(/^\s*(?:19|20)\d{2}\s*年?\s*(?:第\s*)?\d+\s*期\s*/i, "")
    .replace(/^\s*(?:第\s*)?\d+\s*(?:卷|期)\s*/, "")
    .replace(/\s*(Vol\.|No\.|pp\.|第\s*\d+\s*期|总第).*$/i, "")
    .replace(/\s*\|\s*.*$/, "")
    .trim();
  return normalizeJournalNameCandidate(cleaned);
}

function normalizeJournalNameCandidate(value: string) {
  const cleaned = normalizeLine(value)
    .replace(/\s*,\s*$/, "")
    .replace(/\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s*$/i, "")
    .trim();
  const compact = cleaned.replace(/\s+/g, " ");
  const alias = englishJournalChineseAliases.find(([pattern]) => pattern.test(compact))?.[1];
  return alias || cleaned;
}

function findKnownChineseJournalInLine(line: string) {
  const compactLine = compactCjk(line);
  return [...knownChineseJournals]
    .sort((left, right) => compactCjk(right).length - compactCjk(left).length)
    .find((journal) => compactLine.includes(compactCjk(journal)));
}

function stripKnownJournalPrefix(value: string) {
  let result = value
    .replace(/^\d+\s*(?:19|20)\d{2}\s*年?\s*第?\s*\d*\s*期?\s*/i, "")
    .replace(/^第\s*\d+\s*期\s*/i, "")
    .replace(/^www\.[^\s]+\s+/i, "")
    .replace(/^(?:Land Use Policy|Agricultural Systems|Scientific Data|Scientific Reports|Sustainability|Animals|Agronomy|PLOS ONE|Renewable Agriculture and Food Systems)\s+(?:Research\s+Article|Original\s+Article|Article)?\s*/i, "")
    .replace(/^[([（]?(?:19|20)\d{2}[)\]）]?\s+\d{4,9}\s+/i, "")
    .trim();
  for (const journal of [...knownChineseJournals].sort((left, right) => compactCjk(right).length - compactCjk(left).length)) {
    if (result.startsWith(journal) && result.length > journal.length + 6) {
      result = result.slice(journal.length).trim();
    }
  }
  return result;
}

function dedupeRepeatedTitle(value: string) {
  const compact = value.replace(/\s+/g, "");
  if (compact.length < 16 || compact.length % 2 !== 0) return value;
  const half = compact.length / 2;
  if (compact.slice(0, half) !== compact.slice(half)) return value;
  return value.slice(0, Math.ceil(value.length / 2)).trim();
}

function isInstitutionOnlyLine(line: string) {
  if (!institutionPattern.test(line)) return false;
  if (/学报|Journal|Review/.test(line)) return false;
  const letters = line.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  return letters > 4;
}

function isLikelyBodySentence(line: string) {
  const text = normalizeLine(line);
  if (!text) return false;
  if (/^摘要\s*[:：]/.test(text)) return true;
  if (/e-?mail|研究方向|作者简介|通讯作者/i.test(text)) return true;
  if (/(本文|本研究|研究结果|结果表明|研究表明|目的|方法|结论|发现|认为|指出|阐释|提出|首先|最后|近年来|当前|随着|This paper|We examine|Results show|Using data)/i.test(text) && text.length > 48) return true;
  if (/^(?:Though|Although|However|Therefore|Moreover|Furthermore|In addition|Consequently|These|This|Our|We)\b/i.test(text) && text.length > 45) return true;
  const punctuationCount = text.match(/[，,。.;；]/g)?.length ?? 0;
  return text.length > 160 && punctuationCount >= 4 && /[.!?。！？]$/.test(text);
}

function normalizeFullwidth(text: string) {
  return text
    .replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ");
}

function repairMojibakeArtifacts(text: string) {
  let value = text;
  const replacements: Array<[string, string]> = [
    ["\u00e2\u0080\u0098", "‘"],
    ["\u00e2\u0080\u0099", "’"],
    ["\u00e2\u0080\u009c", "“"],
    ["\u00e2\u0080\u009d", "”"],
    ["\u00e2\u0080\u0093", "–"],
    ["\u00e2\u0080\u0094", "—"],
    ["\u00e2\u0080\u00a2", "•"],
    ["\u00e2\u0082\u00ac", "€"],
    ["\u00c2\u00a9", "©"],
    ["\u00c2\u00ae", "®"],
    ["\u00c3\u00a9", "é"],
    ["\u00c3\u00a8", "è"],
    ["\u00c3\u00a1", "á"],
    ["\u00c3\u00ad", "í"],
    ["\u00c3\u00b3", "ó"],
    ["\u00c3\u00ba", "ú"],
    ["\u00c3\u00b1", "ñ"],
    ["\u00c3\u00a7", "ç"],
  ];
  for (const [bad, good] of replacements) value = value.split(bad).join(good);
  return value.replace(/\u00c2(?=\s|[©®'"“”‘’.,;:!?()[\]{}-]|$)/g, "");
}

function repairAcademicSpacing(text: string) {
  let value = text
    .replace(/([，。！？；：、])\s+/g, "$1")
    .replace(/\s+([，。！？；：、])/g, "$1")
    .replace(/([（《“])\s+/g, "$1")
    .replace(/\s+([）》”])/g, "$1")
    .replace(/\b([A-Za-z])- (?=[A-Za-z])/g, "$1")
    .replace(/([A-Za-z])\s+([’'])\s*s\b/g, "$1$2s");

  value = value
    .replace(/([A-Za-z0-9]{2}[.!?])(?=[A-Z][a-z])/g, "$1 ")
    .replace(/([,;:])(?=[A-Za-z])/g, "$1 ");

  for (let index = 0; index < 5; index += 1) {
    value = value.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2");
  }

  return value
    .replace(/\bACTAECOLOGICASINICA\b/gi, "Acta Ecologica Sinica")
    .replace(/\bActaEcologicaSinica\b/g, "Acta Ecologica Sinica")
    .replace(/\bDOI\s*(?=10\.)/gi, "DOI: ")
    .replace(/\bAbstract(?=[A-Z])/g, "Abstract: ")
    .replace(/\bKey\s+Words?\b(?=[A-Za-z])/gi, "Keywords: ")
    .replace(/\bT he\b/g, "The")
    .replace(/\bA bstract\b/gi, "Abstract")
    .replace(/\bK ey\s*words?\b/gi, "Keywords")
    .replace(/\bI ntroduction\b/gi, "Introduction")
    .replace(/\bC onclusions?\b/gi, "Conclusion")
    .replace(/\bR eferences\b/gi, "References")
    .replace(/\bgovern ment\b/gi, "government")
    .replace(/\bpolicym\s+akers\b/gi, "policymakers")
    .replace(/\bpoli\s+cymakers\b/gi, "policymakers")
    .replace(/\bagri culture\b/gi, "agriculture")
    .replace(/\bagri cultural\b/gi, "agricultural")
    .replace(/\bagricultu\s+ral\b/gi, "agricultural")
    .replace(/\btech nology\b/gi, "technology")
    .replace(/\bexten sion\b/gi, "extension")
    .replace(/\bextens\s+ion\b/gi, "extension")
    .replace(/\bde velopment\b/gi, "development")
    .replace(/\bdeve\s+lopment\b/gi, "development")
    .replace(/\bproduc tion\b/gi, "production")
    .replace(/\bin\s+centives\b/gi, "incentives")
    .replace(/\bin\s+formation\b/gi, "information")
    .replace(/\bdifferen\s+ces\b/gi, "differences")
    .replace(/\baffectin\s+g\b/gi, "affecting")
    .replace(/\banalys\s+is\b/gi, "analysis")
    .replace(/\bmodalit\s+ies\b/gi, "modalities")
    .replace(/\bmoda\s+lities\b/gi, "modalities")
    .replace(/\bm\s+odalities\b/gi, "modalities")
    .replace(/\bgai\s+ns\b/gi, "gains")
    .replace(/\bla\s+rgely\b/gi, "largely")
    .replace(/\bcou\s+ntries\b/gi, "countries")
    .replace(/\binclud\s+e\b/gi, "include")
    .replace(/\benabl\s+ing\b/gi, "enabling")
    .replace(/\bca\s+pital\b/gi, "capital")
    .replace(/\bpu\s+blic\b/gi, "public")
    .replace(/\bapproa\s+ches\b/gi, "approaches")
    .replace(/\bincome\s+s\b/gi, "incomes")
    .replace(/\binfo\s+rmation\b/gi, "information")
    .replace(/\bprod\s+uctive\b/gi, "productive")
    .replace(/\bmechanis\s+ms\b/gi, "mechanisms")
    .replace(/\bsectio\s+n\b/gi, "section")
    .replace(/\bfr\s+amework\b/gi, "framework")
    .replace(/\bcharacte\s+r\b/gi, "character")
    .replace(/\bservi\s+ces\b/gi, "services")
    .replace(/\bissu\s+es\b/gi, "issues")
    .replace(/\bfina\s+l\b/gi, "final")
    .replace(/\bdiffic\s+ulty\b/gi, "difficulty")
    .replace(/\bou\s+tcomes\b/gi, "outcomes")
    .replace(/\bpr\s+ofessional\b/gi, "professional")
    .replace(/\bsuperv\s+isors\b/gi, "supervisors")
    .replace(/\bsuperv\s+ision\b/gi, "supervision")
    .replace(/\bsuperv\s+isor\b/gi, "supervisor")
    .replace(/\bservice[-\s]+orient\s+ed\b/gi, "service-oriented")
    .replace(/\bco\s+operatives\b/gi, "cooperatives")
    .replace(/\bcooper\s+atives\b/gi, "cooperatives")
    .replace(/\bextension\s+m\s+odalities\b/gi, "extension modalities")
    .replace(/\bdigitiza\s*[‐‑‒–—⁃-]\s*tion\b/gi, "digitization")
    .replace(/\bactual\s+effectiveness\b/gi, "actual effectiveness")
    .replace(/\bactual\s+effect\s+iveness\b/gi, "actual effectiveness")
    .replace(/\befficiency\s+gai\s+ns\b/gi, "efficiency gains")
    .replace(/\bagency\s+in\s+centives\b/gi, "agency incentives")
    .replace(/\bpublic\s+goods?\s+characte\s+r\b/gi, "public goods character")
    .replace(/\bdecentral\s+ized\b/gi, "decentralized")
    .replace(/\bdelivery\s+sys\s+tems\b/gi, "delivery systems")
    .replace(/\bprivate\s+provi\s+sion\b/gi, "private provision")
    .replace(/\bremain\s+publicly\s+fund\s+ed\b/gi, "remain publicly funded")
    .replace(/\bknowledge\s+base\b/gi, "knowledge base")
    .replace(/\bresearch\s+to\s+farmers\b/gi, "research to farmers")
    .replace(/\bpossibilit\s+ies\b/gi, "possibilities")
    .replace(/\beducat\s+ing\b/gi, "educating")
    .replace(/摘\s*要/g, "摘要")
    .replace(/关\s*键\s*词/g, "关键词")
    .replace(/引\s*言/g, "引言")
    .replace(/结\s*论/g, "结论")
    .replace(/参\s*考\s*文\s*献/g, "参考文献")
    .replace(/文\s*献\s*标\s*识\s*码/g, "文献标识码")
    .replace(/中\s*图\s*分\s*类\s*号/g, "中图分类号")
    .replace(/作\s*者\s*简\s*介/g, "作者简介")
    .replace(/基\s*金\s*项\s*目/g, "基金项目")
    .replace(/通\s*讯\s*作\s*者/g, "通讯作者")
    .replace(/收\s*稿\s*日\s*期/g, "收稿日期")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function reflowAcademicLines(lines: string[]) {
  const output: string[] = [];
  let current = "";

  function flush() {
    if (current.trim()) output.push(current.trim());
    current = "";
  }

  for (const line of lines) {
    if (!line) continue;
    if (shouldStartNewAcademicBlock(line, current)) {
      flush();
      current = line;
      continue;
    }

    if (!current) {
      current = line;
      continue;
    }

    current = joinAcademicLine(current, line);
  }

  flush();
  return output;
}

function shouldStartNewAcademicBlock(line: string, previous: string) {
  if (!previous) return false;
  if (isAcademicBoundaryLine(line)) return true;
  if (isAuthorLine(line) || isInstitutionOnlyLine(line)) return true;
  if (/^[（(].{4,80}[）)]$/.test(line) && /大学|学院|研究院|University|College|Institute/i.test(line)) return true;
  if (/^(Abstract|摘要|Keywords?|Key words|关键词)\s*[:：]?/i.test(line)) return true;
  if (/^(References|参考文献)\s*$/i.test(line)) return true;
  if (/^(图|表)\s*\d+|^Figure\s+\d+|^Table\s+\d+/i.test(line)) return true;
  if (looksLikeFrontMatterLine(previous)) return true;
  if (looksLikeAuthorLeadLine(line)) return true;
  if (looksLikeFrontMatterLine(previous) && looksLikeFrontMatterLine(line)) return true;
  return false;
}

function looksLikeAuthorLeadLine(line: string) {
  return /^[A-Z][A-Za-z'.-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][A-Za-z'.-]+)?(?:\s*[•;,&]\s*[A-Z][A-Za-z'.-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][A-Za-z'.-]+)?){0,8}\s+(?=(What|This|The|We|In this|To help|Results?|Abstract)\b)/i.test(line);
}

function isAcademicBoundaryLine(line: string) {
  if (line.length > 96) return false;
  return (
    /^(\d+(?:\.\d+)*|[一二三四五六七八九十]+)[、.．]\s*\S+/.test(line) ||
    /^(引言|绪论|概述|研究方法|研究设计|数据来源|变量|结果|实证结果|讨论|结论|结论与建议|参考文献|Introduction|Methods?|Methodology|Results?|Discussion|Conclusions?)$/i.test(line)
  );
}

function looksLikeFrontMatterLine(line: string) {
  if (!line) return false;
  if (line.length <= 80 && /^(No\.|SN\.|Vol\.|第\s*\d+\s*期|总第|\d{4}年|专题|栏目|中图分类号|文献标识码|DOI\b)/i.test(line)) return true;
  if (line.length <= 80 && findKnownChineseJournalInLine(line)) return true;
  if (line.length <= 90 && knownEnglishJournalPattern.test(line)) return true;
  return false;
}

function joinAcademicLine(left: string, right: string) {
  const merged = /[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9([]/.test(right) ? `${left} ${right}` : `${left}${right}`;
  return repairAcademicSpacing(merged);
}

function compactCjk(text: string) {
  return normalizeFullwidth(text).replace(/\s+/g, "");
}

function looksLikeCitationLine(line: string) {
  const text = normalizeLine(line);
  if (!text) return false;
  if (/^\[\d+\]|^\d+\./.test(text)) return true;
  if (/\(\d{4}\)|\b(19|20)\d{2}[a-z]?\b/.test(text) && /[,，].{0,80}(Journal|Review|Economics|Policy|Press|University|学报|研究|出版社|期刊)/i.test(text)) return true;
  if (/[A-Z][A-Za-z]+,\s*[A-Z]\./.test(text)) return true;
  return false;
}

function digitRatio(line: string) {
  const compact = line.replace(/\s+/g, "");
  const digits = compact.match(/\d/g)?.length ?? 0;
  return digits / Math.max(compact.length, 1);
}

function extractBlock(text: string, startPattern: RegExp, endPattern: RegExp) {
  const start = text.search(startPattern);
  if (start < 0) return undefined;
  const afterStart = text.slice(start).replace(startPattern, "");
  const end = afterStart.search(endPattern);
  const block = (end >= 0 ? afterStart.slice(0, end) : afterStart.slice(0, 1800)).replace(/\s+/g, " ").trim();
  return block.length >= 40 ? block : undefined;
}

function decodeFileName(fileName: string) {
  try {
    return decodeURIComponent(fileName);
  } catch {
    return fileName;
  }
}

function countOccurrences(text: string, needle: string) {
  if (!needle) return 0;
  return text.split(needle).length - 1;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
