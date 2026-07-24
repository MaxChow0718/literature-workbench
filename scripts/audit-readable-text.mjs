import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFailOnWarnings = process.argv.includes("--strict");

const mojibakePattern = /�|锟|閿|鐎|闂|濞|绗|脙|脗|芒鈧|鈥|Ã|Â|â€|\(cid:\d+\)/i;
const metadataOnlyPattern = /^(基金项目|作者简介|通讯作者|参考文献|References|中图分类号|文献标识码|文章编号|DOI|收稿日期|网络首发)/i;

function clean(value) {
  const normalized = String(value || "")
    .replace(/\u0000/g, "")
    .replace(/\r/g, "\n")
    .replace(/\s+/g, " ")
    .trim();
  return repairAuditEnglishSpacing(normalized);
}

function repairAuditEnglishSpacing(value) {
  return String(value || "")
    .replace(/\bpr\s+ofessional\b/gi, "professional")
    .replace(/\bsuperv\s+isors\b/gi, "supervisors")
    .replace(/\bsuperv\s+ision\b/gi, "supervision")
    .replace(/\bsuperv\s+isor\b/gi, "supervisor")
    .replace(/\bservice[-\s]+orient\s+ed\b/gi, "service-oriented")
    .replace(/\bco\s+operatives\b/gi, "cooperatives")
    .replace(/\bcooper\s+atives\b/gi, "cooperatives")
    .replace(/\bextension\s+m\s+odalities\b/gi, "extension modalities")
    .replace(/\bactual\s+effect\s+iveness\b/gi, "actual effectiveness")
    .replace(/\bdigitiza\s*[‐‑‒–—⁃-]\s*tion\b/gi, "digitization")
    .replace(/\bpublicly\s+fund\s+ed\b/gi, "publicly funded")
    .replace(/\bprivate\s+provi\s+sion\b/gi, "private provision")
    .replace(/\bag\s+ricultural\b/gi, "agricultural")
    .replace(/\bsoci\s+alized\b/gi, "socialized")
    .replace(/\benterpri\s+se\b/gi, "enterprise")
    .replace(/\bJa\s+pan\b/g, "Japan")
    .replace(/\bcollec\s+tive\b/gi, "collective")
    .replace(/\bcollectiv\s+e\b/gi, "collective")
    .replace(/\bdecentral\s+ized\b/gi, "decentralized")
    .replace(/\bpossibilit\s+ies\b/gi, "possibilities")
    .replace(/\beducat\s+ing\b/gi, "educating")
    .replace(/\bdeve\s+lopment\b/gi, "development")
    .replace(/\bdevelop\s+ment\b/gi, "development")
    .replace(/\bproduc\s+tivity\b/gi, "productivity")
    .replace(/\bprod\s+uctivity\b/gi, "productivity")
    .replace(/\beffec\s+tiveness\b/gi, "effectiveness")
    .replace(/\beffect\s+iveness\b/gi, "effectiveness")
    .replace(/\bframe\s+work\b/gi, "framework")
    .replace(/\bsimul\s+taneous\b/gi, "simultaneous")
    .replace(/\bactua\s+tor\b/gi, "actuator")
    .replace(/\bdistur\s+bances\b/gi, "disturbances")
    .replace(/\brespec\s+tively\b/gi, "respectively")
    .replace(/\bconclu\s+sion\b/gi, "conclusion")
    .replace(/\blitera\s+ture\b/gi, "literature")
    .replace(/\binter\s+ference\b/gi, "interference")
    .replace(/\bsc\s+ientific\b/gi, "scientific")
    .replace(/\ban\s+d\b/gi, "and")
    .replace(/\bimpo\s+rtant\b/gi, "important")
    .replace(/\bwe\s+lfare\b/gi, "welfare")
    .replace(/\bcommercia\s+l\b/gi, "commercial")
    .replace(/\bcomme\s+rcial\b/gi, "commercial")
    .replace(/\bleve\s+l\b/gi, "level")
    .replace(/\beffi\s+cient\b/gi, "efficient")
    .replace(/\bneces\s+sarily\b/gi, "necessarily")
    .replace(/\bproductive\s+e\s*fficiency\b/gi, "productive efficiency")
    .replace(/\bproduct\s+ive\b/gi, "productive")
    .replace(/\bsupple\s+ments\b/gi, "supplements");
}

function compactSignal(value) {
  const text = clean(value).replace(/\s/g, "");
  const semantic = text.match(/[A-Za-z\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = text.match(/\d/g)?.length ?? 0;
  const noise = text.match(mojibakePattern)?.length ?? 0;
  return { length: text.length, semantic, digits, noise };
}

function lineDiagnostics(text) {
  const rawLines = String(text || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => clean(line))
    .filter(Boolean)
    .filter((line) => !metadataOnlyPattern.test(line));
  const paragraphs = rawLines.flatMap(splitAuditReadableParagraphs).filter((paragraph) => !isAuditAuxiliaryParagraph(paragraph));
  const longLines = paragraphs.filter((line) => line.length > 520);
  const extremeLines = paragraphs.filter((line) => line.length > 900);
  const shortFragmentLines = paragraphs.filter((line) => line.length <= 3 && !/^[①②③④⑤⑥⑦⑧⑨⑩\d]+$/.test(line));
  const brokenEnglishLines = paragraphs.filter(looksLikeBrokenEnglishLine);
  return {
    count: paragraphs.length,
    longLineCount: longLines.length,
    extremeLineCount: extremeLines.length,
    brokenEnglishCount: brokenEnglishLines.length,
    shortFragmentRatio: paragraphs.length ? shortFragmentLines.length / paragraphs.length : 0,
    longestLine: longLines.sort((a, b) => b.length - a.length)[0]?.slice(0, 160) || brokenEnglishLines[0]?.slice(0, 160) || "",
  };
}

function looksLikeBrokenEnglishLine(line) {
  const value = clean(line);
  if (!value || /[\u4e00-\u9fff]/.test(value)) return false;
  const letters = value.match(/[A-Za-z]/g)?.length ?? 0;
  if (letters < 60) return false;
  return [
    /\bag\s+ricultural\b/i,
    /\bdeve\s+lopment\b/i,
    /\bproduc\s+tivity\b/i,
    /\beffec\s+tiveness\b/i,
    /\bmodalit\s+ies\b/i,
    /\bgovern\s+ment\b/i,
    /\bservi\s+ces\b/i,
    /\bpossibilit\s+ies\b/i,
    /\bcou\s+ntries\b/i,
    /\bframe\s+work\b/i,
    /\binter\s+ference\b/i,
    /\bdistur\s+bances\b/i,
  ].some((pattern) => pattern.test(value));
}

function isAuditAuxiliaryParagraph(value) {
  const text = clean(value);
  if (!text) return true;
  const compact = text.replace(/\s/g, "");
  const letters = compact.match(/[A-Za-z]/g)?.length ?? 0;
  const cjk = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const length = Math.max(compact.length, 1);
  if (/参考文献|References|Bibliography/i.test(text)) return true;
  if (looksLikeSpacedOutEnglishLine(text)) return true;
  if (looksLikeLetterSpacedLine(text)) return true;
  if (looksLikeBilingualTableFragment(text)) return true;
  if (/^(表|图)\s*\d+|^Table\s+\d+|^Figure\s+\d+/i.test(text)) return true;
  if (/(表|Tab\.?|Table)\s*\d+/.test(text) && digits / length > 0.12) return true;
  if (/中图分类号|文献标[志识]码|文章编号|基金项目|作者简介|通讯作者|收稿日期|网络首发|责任编辑|Main\s+Abstracts/i.test(text)) return true;
  if (/\[\s*[JMD]\s*\]|\[ J \]|doi|http|Journal of|University Press/i.test(text) && digits / length > 0.06) return true;
  if ((text.match(/[［\[]\s*\d+\s*[］\]]|[（(]\d{4}[）)]/g) || []).length >= 2) return true;
  if ((text.match(/(?:19|20)\d{2}|\(\s*\d+\s*\)|（\s*\d+\s*）|\b\d+\s*[-~～]\s*\d+\b/g) || []).length >= 5) return true;
  if (/(经济|管理|学报|研究|大学|农业|农村|科学|Journal|Review).{0,60}(?:19|20)?\d{2}/.test(text) && digits / length > 0.08) return true;
  if (letters / length > 0.72 && cjk / length < 0.12 && /\b(Abstract|Summary|Keywords?|Evidence|Journal|University|China)\b/i.test(text)) return true;
  if (digits / length > 0.2 && /(变量|系数|标准误|均值|直接效应|溢出效应|SDM|SAR|SEM|OLS|DID|TFP|ECH|TCH|Scale|Structure)/i.test(text)) return true;
  return false;
}

function looksLikeSpacedOutEnglishLine(line) {
  const value = clean(line);
  if (!value || /[\u4e00-\u9fff]/.test(value)) return false;
  const tokens = value.split(/\s+/).filter(Boolean);
  if (tokens.length < 14) return false;
  const letterTokens = tokens.filter((token) => /[A-Za-z]/.test(token));
  const singleLetterTokens = letterTokens.filter((token) => /^[A-Za-z]$/.test(token)).length;
  const compact = value.replace(/\s+/g, "");
  if (letterTokens.length >= 12 && singleLetterTokens / letterTokens.length > 0.62 && /^[A-Za-z0-9:.,;'"()\-–—]+$/.test(compact)) return true;
  return /(?:\b[A-Za-z]\s+){10,}[A-Za-z]/.test(value);
}

function looksLikeLetterSpacedLine(line) {
  const value = clean(line);
  const tokens = value.split(/\s+/).filter(Boolean);
  if (tokens.length < 18) return false;
  const letterTokens = tokens.filter((token) => /^[A-Za-z]$/.test(token)).length;
  return letterTokens / tokens.length > 0.58;
}

function looksLikeBilingualTableFragment(line) {
  const value = clean(line);
  if (!value || value.length < 40) return false;
  if (/(?:The number of service targets|service-oriented enterprises|professional cooperatives|professional farmers|cooperatives).{0,160}\d/i.test(value)) return true;
  if (/(?:Variables|Coefficient|Indentation processing|Delay a leg processing|Std\.?|Mean|Min|Max|GLS|OLS|DID|TFP|SAR|SEM|SDM|kernel density|control variables).{0,260}\d/i.test(value) && !/[。！？!?；;]/.test(value)) return true;
  if (/(?:\b[A-Za-z]{2,12}\b\s+){4,}(?:-?\d+\.\d+|\d+\*\*\*)/.test(value) && !/[。！？!?；;]/.test(value)) return true;
  if (/(?:Some Alternatives for Public-Private Financing|Service Provision|Public\s+Private|Farmers|Traditio).{0,180}/i.test(value) && !/[。！？!?；;]/.test(value)) return true;
  if (/(?:N\s+Mean|Std\.?|Min\s+Max|Table\s+\d+|The number of).{0,160}\d/i.test(value)) return true;
  const compact = value.replace(/\s+/g, "");
  const letters = compact.match(/[A-Za-z]/g)?.length ?? 0;
  const cjk = compact.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const digits = compact.match(/\d/g)?.length ?? 0;
  const mixedJoins = (value.match(/[A-Za-z]{3,}[\u4e00-\u9fff]|[\u4e00-\u9fff][A-Za-z]{3,}/g) || []).length;
  const length = Math.max(compact.length, 1);
  return cjk > 6 && letters > 18 && digits / length > 0.06 && mixedJoins >= 2 && !/[。！？!?；;]/.test(value);
}

function splitAuditReadableParagraphs(line) {
  const normalized = clean(line)
    .replace(/(?<=[.!?])\s+(?=[A-Z])/g, "\n")
    .replace(/(?<=[.!?])\s*(?=[A-Z\u4e00-\u9fff])/g, "\n")
    .replace(/([。！？!?；;])\s*(?=([一二三四五六七八九十]+[、.．]|\d+[.．、]\s*|摘要|关键词|Abstract|Keywords?))/gi, "$1\n")
    .replace(/((?:[一二三四五六七八九十]+[、.．]|\d+[.．、])\s*[^。！？；;\n]{6,80}?(?:问题|机制|路径|对策|影响|启示|建议|研究|分析))[，,、]?(?=(?:本文|本研究|农业|农村|农民|我国|中国|首先|其次|然而|因此)[\u4e00-\u9fff])/g, "$1\n");
  if (!normalized) return [];
  if (normalized.length <= 420) return [normalized];
  const sentences = normalized
    .split(/\n|(?<=[。！？!?；;])\s*|(?<=[,，])\s+(?=[A-Za-z])/)
    .map((item) => clean(item))
    .filter((item) => item.length > 6);
  if (sentences.length <= 1) return chunkAuditText(normalized, 420);
  const paragraphs = [];
  let current = "";
  for (const sentence of sentences) {
    const next = current ? `${current}${/[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(sentence) ? " " : ""}${sentence}` : sentence;
    if (next.length > 520 && current) {
      paragraphs.push(current);
      current = sentence;
    } else {
      current = next;
    }
  }
  if (current) paragraphs.push(...(current.length > 520 ? chunkAuditText(current, 420) : [current]));
  return paragraphs;
}

function chunkAuditText(text, size) {
  const fragments = clean(text)
    .replace(/(?<=[,.;:!?])\s+(?=[A-Za-z])/g, "\n")
    .split(/\n|(?<=[，,、；;.!?])\s*/)
    .map((item) => clean(item))
    .filter(Boolean);
  if (fragments.length <= 1) {
    const chunks = [];
    for (let index = 0; index < text.length; index += size) chunks.push(text.slice(index, index + size));
    return chunks;
  }
  const chunks = [];
  let current = "";
  for (const fragment of fragments) {
    const next = current ? `${current}${fragment}` : fragment;
    if (next.length > size && current) {
      chunks.push(current);
      current = fragment;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks.flatMap((chunk) => {
    if (chunk.length <= size) return [chunk];
    const pieces = [];
    for (let index = 0; index < chunk.length; index += size) pieces.push(chunk.slice(index, index + size));
    return pieces;
  });
}

function assessPaper(paper) {
  const issues = [];
  const warnings = [];
  const advisories = [];
  const pageTexts = [...paper.pageTexts].sort((left, right) => left.pageNumber - right.pageNumber);
  const rawFullText = String(pageTexts.length ? pageTexts.map((page) => page.content).join("\n") : paper.extractedText || paper.pdfText || "");
  const fullText = clean(rawFullText);
  const signal = compactSignal(fullText);
  const pageCount = pageTexts.length;
  const pageLengths = pageTexts.map((page) => clean(page.content).length).filter(Boolean);
  const avgPageLength = pageLengths.length ? pageLengths.reduce((sum, value) => sum + value, 0) / pageLengths.length : 0;
  const lines = lineDiagnostics(trimAuditBackMatter(rawFullText));
  const structure = structuralDiagnostics(rawFullText, pageTexts, paper);

  if (!fullText || signal.semantic < 120) issues.push("正文文字过少，可能需要 OCR 或重新提取。");
  if (signal.length > 0 && signal.noise / signal.length > 0.015) issues.push("正文含明显乱码或 cid 字符。");
  if (signal.length > 0 && signal.digits / signal.length > 0.45 && signal.semantic / signal.length < 0.35) issues.push("正文数字/符号比例过高，疑似不可读提取。");
  if (pageCount === 0 && fullText.length > 1500) advisories.push("没有按页保存文本，阅读页无法稳定跳转页码。");
  if (pageCount > 80 && avgPageLength < 1600 && !isLikelyThesisPaper(paper, fullText)) advisories.push(`页数异常偏多（${pageCount} 页），可能是硕博论文或 PDF 文本层被拆得较细。`);
  if (pageCount <= 1 && fullText.length > 12000) advisories.push("全文集中在 1 页内，可能缺少真实页码切分。");
  if (lines.extremeLineCount > 0 || lines.longLineCount > Math.max(8, lines.count * 0.12)) advisories.push("存在较多超长粘连行，可读文本分段仍可继续优化。");
  if (lines.brokenEnglishCount > 0) advisories.push(`检测到 ${lines.brokenEnglishCount} 段英文断词或跨栏拆分，阅读页应提示先核对原文再翻译/摘录。`);
  if (lines.shortFragmentRatio > 0.28 && lines.count > 80) advisories.push("存在较多短碎片行，可能来自页眉、脚注或栏位拆分。");
  if (/未识别|待识别|unknown|untitled|sr proof read/i.test(paper.title)) issues.push("题名仍未可靠识别。");
  issues.push(...structure.issues);
  warnings.push(...structure.warnings);
  advisories.push(...structure.advisories);

  return {
    id: paper.id,
    title: paper.title,
    journal: paper.journal,
    year: paper.year,
    pageCount,
    textLength: fullText.length,
    avgPageLength: Math.round(avgPageLength),
    issues,
    warnings,
    advisories,
    sample: structure.sample || lines.longestLine,
  };
}

function structuralDiagnostics(rawText, pageTexts, paper) {
  const issues = [];
  const warnings = [];
  const advisories = [];
  const pages = pageTexts.length ? pageTexts.map((page) => String(page.content || "")) : rawText ? [String(rawText)] : [];
  const meaningfulPages = pages.filter((page) => compactSignal(page).semantic >= 120).length;
  const rawLines = pages.flatMap((page) => page.replace(/\r/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean));
  const veryLongLines = rawLines.filter((line) => line.length > 1600);
  const inlineFooterLines = rawLines.filter(
    (line) =>
      line.length > 180 &&
      (/(?:Received(?: in revised form)?|Accepted|Available online)\s+\d{1,2}\s+[A-Z][a-z]+\s+(?:19|20)\d{2}|E-?mail address\s*:|journal homepage\s*:/i.test(line) ||
        /^\s*\*?\s*Corresponding author(?:\s*[.:：]|\s*$)/i.test(line)),
  );
  const keywordSequence = /(?:Climate change\s+)?Agricultural green total factor productivity\s+Extreme weather event\s+Semi-parametric panel data models\s+Synthesis control method/i;
  const keywordIntrusions = rawLines.filter((line) => {
    const match = keywordSequence.exec(line);
    if (!match || match.index === undefined) return false;
    const before = line.slice(0, match.index).replace(/[^A-Za-z\u4e00-\u9fff]/g, "");
    const after = line.slice(match.index + match[0].length).replace(/[^A-Za-z\u4e00-\u9fff]/g, "");
    return before.length >= 24 || after.length >= 24;
  });
  const brokenWordMatches = rawText.match(
    /\b(?:rela tionship|counter factual|in crease|chal lenge|agri cultural|produc tivity|signi ficant|differ ent|inter national|semi parametric|conclu sion|deve lopment|govern ment)\b/gi,
  ) || [];
  const keywordArtifacts = rawText.match(/^Keywords?\s*:\s*(?:s\s*:\s*)+/gim) || [];
  const mojibakeMatches = rawText.match(/(?:â|â|Î[±-ω]|Ï[±-ω]|Ã.|Â.)/g) || [];
  const normalizedJournal = String(paper.journal || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
  const repeatedJournalLines = normalizedJournal
    ? rawLines.filter((line) => line.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9\u4e00-\u9fff]+/g, "") === normalizedJournal).length
    : 0;

  if (pages.length >= 5 && meaningfulPages / pages.length < 0.55) issues.push(`仅 ${meaningfulPages}/${pages.length} 页具有足量正文，可能需要 OCR 或重新提取。`);
  if (veryLongLines.length >= Math.max(2, pages.length * 0.2)) warnings.push(`发现 ${veryLongLines.length} 条超过 1600 字的粘连行。`);
  if (inlineFooterLines.length) warnings.push(`发现 ${inlineFooterLines.length} 条出版页脚混入正文。`);
  if (keywordIntrusions.length) issues.push(`发现 ${keywordIntrusions.length} 条疑似双栏关键词插入正文。`);
  if (keywordArtifacts.length) warnings.push("关键词标题含重复残片（如 Keywords: s:）。");
  if (brokenWordMatches.length >= 3) warnings.push(`发现 ${brokenWordMatches.length} 处明显英文断词。`);
  if (mojibakeMatches.length >= 3) issues.push(`发现 ${mojibakeMatches.length} 处英文编码乱码。`);
  if (repeatedJournalLines >= 3) advisories.push(`期刊页眉重复 ${repeatedJournalLines} 次，阅读展示应自动隐藏。`);

  return {
    issues,
    warnings,
    advisories,
    sample: keywordIntrusions[0]?.slice(0, 220) || inlineFooterLines[0]?.slice(0, 220) || veryLongLines[0]?.slice(0, 220) || "",
  };
}

function isLikelyThesisPaper(paper, text) {
  const title = clean(paper?.title || "");
  const content = clean(text).slice(0, 5000);
  return /学位论文|硕士|博士|dissertation|thesis|Submitted to .* University|Partial Fulfillment|培养单位|指导教师|答辩委员会/i.test(`${title} ${content}`);
}

function trimAuditBackMatter(text) {
  const value = String(text || "");
  const refs = [...value.matchAll(/(?:^|\n|\s)(参考文献|References|Bibliography)\s*[:：]?\s*(?:\[\d|\d+|$)|(?:^|\n)\s*(责任编辑|Main\s+Abstracts)\b/gi)]
    .map((match) => match.index ?? -1)
    .filter((index) => index > value.length * 0.35);
  if (!refs.length) return value;
  return value.slice(0, refs[0]).trim();
}

async function main() {
  const papers = await prisma.paper.findMany({
    select: {
      id: true,
      title: true,
      journal: true,
      year: true,
      extractedText: true,
      pdfText: true,
      pageTexts: { select: { pageNumber: true, content: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const results = papers.map(assessPaper);
  const withIssues = results.filter((item) => item.issues.length);
  const withWarnings = results.filter((item) => item.warnings.length);
  const withAdvisories = results.filter((item) => item.advisories.length);
  const report = {
    totalPapers: papers.length,
    issueCount: withIssues.length,
    warningCount: withWarnings.length,
    advisoryCount: withAdvisories.length,
    issues: withIssues.slice(0, 20),
    warnings: withWarnings.slice(0, 30),
    advisories: withAdvisories.slice(0, 30),
  };

  console.log(JSON.stringify(report, null, 2));
  if (withIssues.length || (shouldFailOnWarnings && (withWarnings.length || withAdvisories.length))) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
