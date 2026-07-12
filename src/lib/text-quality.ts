export type TextQuality = {
  usable: boolean;
  score: number;
  reason: string;
  length: number;
  noiseRatio: number;
  mojibakeRatio: number;
};

export type MetadataGuess = {
  title?: string;
  authors?: string;
  abstract?: string;
  keywords?: string;
  doi?: string;
  year?: number;
  journal?: string;
};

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

const institutionPattern = /大学|学院|研究院|实验室|中心|部门|学校|institute|university|college|school|department|laboratory|centre|center/i;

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
  "abstract",
  "agricultural",
  "analysis",
  "approach",
  "article",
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
  "method",
  "policy",
  "realities",
  "research",
  "review",
  "rural",
  "study",
  "system",
  "technology",
  "theory",
]);

export function cleanExtractedText(text?: unknown) {
  const rawText = coerceTextInput(text);
  if (!rawText) return "";

  const lines = cleanMetadataLines(rawText);

  return reflowAcademicLines(lines)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function cleanReadablePageText(text?: unknown) {
  const rawText = coerceTextInput(text);
  if (!rawText) return "";

  const prepared = rawText
    .replace(/\r/g, "\n")
    .replace(/\(cid:\d+\)/gi, " ")
    .replace(/-\n(?=[a-z])/gi, "")
    .replace(/([。！？!?；;])\s*(?=(?:摘要|Abstract|关键词|Keywords?|引言|Introduction|参考文献|References)\b)/gi, "$1\n")
    .replace(/([。！？!?；;])\s*(?=(?:图|表)\s*\d+|(?:Figure|Table)\s+\d+)/gi, "$1\n")
    .replace(/\s+(?=(?:摘要|Abstract|关键词|Keywords?)\s*[:：])/gi, "\n")
    .replace(/\b(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review)\s*(?=[\u4e00-\u9fff]{2,})/gi, "")
    .replace(/^(?:\s*第\s*)?\d+\s*页\s*$/gim, "");

  return reflowReadablePageLines(
    prepared
    .split("\n")
    .map((line) => normalizeLine(line))
    .flatMap((line) => splitInlineAcademicLine(line))
      .filter((line) => line && !isNoiseLine(line) && !isReadablePageFurnitureLine(line)),
  )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
  const score = clamp(readableRatio + semanticRatio * 0.3 - digitRatio * 0.25 - noiseRatio * 2.5 - mojibakeRatio * 2, 0, 1);

  if (noiseRatio > 0.08 || mojibakeRatio > 0.035 || readableRatio < 0.45 || (digitRatio > 0.48 && semanticRatio < 0.32)) {
    return {
      usable: false,
      score,
      reason: "提取文本中乱码、纯数字或不可读符号比例较高，系统已避免用这些内容生成标题、摘要和矩阵。",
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
  const lines = cleanMetadataLines(text);
  const cleaned = lines.join("\n");
  const metadataSearchText = normalizeMetadataSearchText(cleaned);
  const doi =
    extractDoiCandidate(metadataSearchText) ||
    cleaned.match(/(?:\bDOI\s*[:：]?\s*)?(10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b)/i)?.[1]?.replace(/[),.;，。]+$/, "");
  const title = guessTitle(lines, fileName);
  const abstract =
    extractBlock(cleaned, /(?:^|\n)\s*(abstract|摘\s*要|摘要|内容提要)\s*(?:[:\uFF1A])?\s*/i, /\n\s*(keywords?|key words|关\s*键\s*词|关键词|introduction|引言|1\.?\s+introduction|一、|1\s+)/i) ||
    extractInlineChineseAbstract(cleaned);
  const rawKeywords = cleaned.match(/(?:keywords?|key words|关\s*键\s*词|关键词)\s*[:：]?\s*([^\n]{4,360})/i)?.[1]?.trim();
  const keywords = extractStickyEnglishKeywords(rawKeywords || metadataSearchText) || rawKeywords;
  const fileNameAuthors = guessAuthorsFromFileName(fileName);
  const journal = guessJournal(lines, title);

  return {
    title,
    authors: fileNameAuthors || guessAuthors(lines, title),
    abstract: cleanAbstractCandidate(abstract),
    keywords: optionalClean(cleanKeywordCandidate(keywords), 360),
    doi: optionalClean(doi, 160),
    year: guessPublicationYear(lines, fileName, title) || guessCnkiPublicationYear(metadataSearchText),
    journal,
  };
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
    .replace(/\bKey\s*Words?(?=[A-Za-z])/gi, "Keywords: ");
}

function extractDoiCandidate(text: string) {
  const normalized = text.replace(/\uFF0E/g, ".").replace(/\uFF0F/g, "/");
  const prefixed = normalized.match(/\bD\s*O\s*I\s*[:：]?\s*(1\s*0\s*[.]\s*\d(?:\s*\d){3,8}\s*\/\s*[A-Za-z0-9](?:\s*[-._;()/:A-Za-z0-9]){3,140})/i)?.[1];
  const direct = normalized.match(/\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]{3,160})\b/i)?.[1];
  const candidate = prefixed || direct;
  if (!candidate) return undefined;
  const compact = candidate.replace(/\s+/g, "").replace(/[),.;，。]+$/, "");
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

function reflowReadablePageLines(lines: string[]) {
  const output: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) output.push(current.trim());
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
  if (/[。！？!?；;]$/.test(left)) return false;
  if (/[：:]$/.test(left) || /[，,、]$/.test(left) || /[-–—]$/.test(left)) return true;
  if (/[A-Za-z]$/.test(left) && /^[a-z]/.test(right)) return true;
  if (/[A-Za-z0-9)\]]$/.test(left) && /^[A-Za-z0-9(\[]/.test(right) && left.length < 420) return true;
  if (/[\u4e00-\u9fff]$/.test(left) && /^[\u4e00-\u9fff]/.test(right)) {
    if (left.length > 420) return false;
    return !/^(本文|本研究|首先|其次|再次|最后|一方面|另一方面|结果表明|研究发现|综上|结论|总之|因此|然而|但是)/.test(right);
  }
  return false;
}

function isReadablePageBoundaryLine(line: string) {
  return (
    /^(摘要|Abstract|关键词|关键字|Keywords?|Key words?)\s*[:：]?/i.test(line) ||
    /^(\d+(?:\.\d+)*|[一二三四五六七八九十]+)[、.．]\s*\S+/.test(line) ||
    /^(引言|绪论|文献综述|研究方法|方法与数据|数据来源|变量|实证结果|结果分析|讨论|结论|结论与建议|参考文献|References|Introduction|Methods?|Results?|Discussion|Conclusions?)$/i.test(line)
  );
}

function isReadablePageFurnitureLine(line: string) {
  const value = normalizeLine(line);
  if (!value) return true;
  if (looksLikeBrokenJournalChrome(value)) return true;
  if (/^(?:第\s*)?\d+\s*(?:页|期|卷)?$/.test(value)) return true;
  if (/^(?:Agricultural Economics and Management|The World Bank Research Observer|China Economic Review|中国农村经济|中国农机装备|电子政务)\b/i.test(value) && value.length <= 100) return true;
  if (/^(?:基金项目|作者简介|通讯作者|收稿日期|中图分类号|文献标识码|文章编号|责任编辑)\s*[:：]/.test(value)) return true;
  if (/中国知网|cnki\.net|https?:\/\/|journal homepage|all rights reserved|Public Disclosure Authorized/i.test(value)) return true;
  if (/^(?:图|表)\s*\d+|^(?:Figure|Table)\s+\d+/i.test(value) && digitRatio(value) > 0.08) return true;
  if (looksLikeReadableTableFragment(value)) return true;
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

function looksLikeReadableTableFragment(line: string) {
  const value = normalizeLine(line);
  const compact = value.replace(/\s+/g, "");
  if (compact.length < 36) return false;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const digitShare = digits / Math.max(compact.length, 1);
  if (/(变量|样本量|平均值|标准差|系数|标准误|Table|Variables|Coefficient|Std\.?|Mean|Min|Max|GLS|OLS|DID|TFP|SAR|SEM|SDM)/i.test(value) && digitShare > 0.08) return true;
  if ((value.match(/\d+(?:\.\d+)?%?/g) || []).length >= 6 && !/[。！？!?；;]/.test(value)) return true;
  if ((value.match(/\b(?:19|20)\d{2}\b/g) || []).length >= 4 && value.length < 240) return true;
  return false;
}

export function choosePaperTitle(input: TitleChoiceInput) {
  const fileTitle = filenameTitle(input.fileName);
  const manualTitle = safeCleanValue(input.manualTitle, "", 180);
  if ((input.total ?? 1) === 1 && manualTitle) return manualTitle;

  const metadataTitle = safeCleanValue(input.metadataTitle, "", 180);
  const fileTitleUsable = isUsefulFileTitle(fileTitle);
  const metadataTitleUsable = isUsefulMetadataTitle(metadataTitle);

  if (fileTitleUsable && shouldPreferFileTitle(metadataTitle, fileTitle)) {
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

export function filenameTitle(fileName?: string | null) {
  const raw = String(fileName || "").split(/[\\/]/).pop() || "";
  const withoutExt = raw.replace(/\.pdf$/i, "").replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/i, "").trim();
  let decodedRaw = decodeFileName(withoutExt)
    .replace(/^[（(][^）)]{0,20}[）)]\s*/u, "")
    .replace(/^【[^】]{0,20}】\s*/u, "")
    .replace(/[_\s-]+(?:重复|副本|copy)\s*\d*$/iu, "")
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
  if (looksLikeExtractedBodyTitle(title)) return false;
  if (isLikelyBodySentence(title)) return false;
  if (/[A-Z][a-z]+(?:19|20)\d{2}[A-Za-z]+/.test(title.replace(/\s+/g, ""))) return false;
  if (metadataNoisePattern.test(title)) return false;
  if (isAuthorLine(title) || isInstitutionOnlyLine(title)) return false;
  if (digitCount / Math.max(compactTitle.length, 1) > 0.35 && letterCount < 18) return false;
  return true;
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
  if (fileCompact.length >= 8 && metadataCompact.includes(fileCompact) && metadataCompact.length > fileCompact.length + 2) return true;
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
  return repairAcademicSpacing(repairMojibakeArtifacts(normalizeFullwidth(line)).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());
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
  const pool = lines.slice(0, 70);
  const stopIndex = pool.findIndex((line, index) => index > 0 && /^(abstract|摘要|keywords?|关键词|introduction|引言)\b/i.test(line));
  const head = pool.slice(0, stopIndex > 0 ? Math.min(stopIndex, 35) : 28);
  const candidates: { title: string; score: number }[] = [];

  for (let index = 0; index < head.length; index += 1) {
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
  return safeCleanValue(candidates[0]?.title || filenameTitle(fileName), "未命名文献", 180);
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
  let value = normalizeLine(String(candidate || ""))
    .replace(/^(title|题名|论文题目)\s*[:：]\s*/i, "")
    .replace(/^\d+\s+/, "")
    .replace(/[※*†‡§]+/g, "")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .trim();

  if (!value) return "";
  if (value.includes("|")) value = value.split("|").pop()?.trim() || value;
  const abstractIndex = value.search(/(?:^|[\s)）])(abstract|摘要)\s*[:：]?/i);
  if (abstractIndex > 8) value = value.slice(0, abstractIndex).trim();
  value = stripKnownJournalPrefix(value)
    .replace(/\s*Public Disclosure Authorized.*$/i, "")
    .replace(/^(专题研究[一二三四五六七八九十\d]*[:：]?)\s*/i, "")
    .replace(/^World\s*Agriculture\s*\d{2,4}[^A-Za-z\u4e00-\u9fff]+/i, "")
    .replace(/([\u4e00-\u9fff]{8,}(?:[：:——\-][\u4e00-\u9fff]{2,})?)(?:[\s_，、,;；]*[\u4e00-\u9fff]{2,4}){1,8}\s*[（(].*$/, "$1")
    .replace(/([\u4e00-\u9fffA-Za-z?？:：——\-]{8,})\s*(?:①|②|\d+\s*,?\s*)+$/, "$1")
    .replace(/\s+[\u4e00-\u9fff]{2,4}\s*[（(].*$/, "")
    .replace(/\s+\d{4}\s*[-,，].*$/, "")
    .trim();
  return dedupeRepeatedTitle(value);
}

function shouldJoinTitleLines(left: string, right: string) {
  if (!left || !right) return false;
  if (left.length + right.length > 180) return false;
  if (!isUsefulMetadataTitle(left) && left.length > 30) return false;
  if (isBadTitleLine(right) || isAuthorLine(right) || isLikelyJournalLine(right)) return false;
  if (/[。！？.!?]$/.test(left)) return false;
  return right.length >= 6 && right.length <= 120;
}

function titleScore(title: string) {
  const compact = title.replace(/\s+/g, "");
  const letters = compact.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const words = title.match(/[A-Za-z][A-Za-z-]{2,}/g)?.length ?? 0;
  let score = 0;
  if (title.length >= 14 && title.length <= 150) score += 4;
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

  for (const rawLine of pool) {
    if (!rawLine || rawLine === titleClean || rawLine.includes(titleClean)) continue;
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
  const joinedHeadYear = guessPublicationYearFromContext(lines.slice(0, 35).join(" "));
  if (joinedHeadYear) return joinedHeadYear;

  for (const [index, rawLine] of lines.slice(0, 28).entries()) {
    const line = normalizeSpacedYearText(normalizeLine(rawLine));
    if (!line) continue;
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
  const punctuationCount = text.match(/[，,。.;；]/g)?.length ?? 0;
  return text.length > 105 && punctuationCount >= 2;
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

  for (let index = 0; index < 5; index += 1) {
    value = value.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, "$1$2");
  }

  return value
    .replace(/\bACTAECOLOGICASINICA\b/gi, "Acta Ecologica Sinica")
    .replace(/\bActaEcologicaSinica\b/g, "Acta Ecologica Sinica")
    .replace(/\bDOI\s*(?=10\.)/gi, "DOI: ")
    .replace(/\bAbstract(?=[A-Z])/g, "Abstract: ")
    .replace(/\bKey\s*Words?(?=[A-Za-z])/gi, "Keywords: ")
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
