const BAD_ABSTRACT_RE = /^AI\s*摘要草稿\s*[:：]|(?:尚未|未能).{0,30}(?:定位|识别)|待人工确认|(?:研究主题|方法线索|理论线索)\s*[:：]/i;

const KNOWN_JOURNALS = [
  "中国农村经济",
  "中国农村观察",
  "农业经济问题",
  "农业技术经济",
  "农业经济与管理",
  "农业经济",
  "农村经济",
  "农村发展研究",
  "农村经营管理",
  "上海经济研究",
  "当代农村财经",
  "经济问题探索",
  "农林经济管理学报",
  "世界农业",
  "农业现代化研究",
  "中国农业资源与区划",
  "中国农业科学",
  "中国农业大学学报(社会科学版)",
  "南京农业大学学报(社会科学版)",
  "华中农业大学学报(社会科学版)",
  "西北农林科技大学学报(社会科学版)",
  "河南师范大学学报(哲学社会科学版)",
  "中南林业科技大学学报(社会科学版)",
  "经济学(季刊)",
  "经济研究",
  "管理世界",
  "统计研究",
  "改革",
  "学习与探索",
  "资源科学",
  "地理研究",
  "自然资源学报",
  "生态学报",
  "The World Bank Research Observer",
  "China Economic Review",
  "Food Policy",
  "World Development",
  "Land Use Policy",
  "Agricultural Systems",
  "Agricultural Economics",
  "Journal of Rural Studies",
  "Ecological Economics",
  "Technological Forecasting and Social Change",
];

function clean(value, max = 5000) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(?<=[\u4e00-\u9fff]),(?=[\u4e00-\u9fff])/g, "，")
    .replace(/(?<=[\u4e00-\u9fff]);(?=[\u4e00-\u9fff])/g, "；")
    .trim()
    .slice(0, max);
}

function tokens(value) {
  const text = clean(value).toLowerCase();
  const result = new Set(text.match(/[a-z][a-z0-9-]{3,}/g) ?? []);
  for (const run of text.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    for (let index = 0; index < run.length - 1; index += 1) result.add(run.slice(index, index + 2));
  }
  for (const generic of ["研究", "本文", "文章", "study", "paper", "research"]) result.delete(generic);
  return result;
}

export function metadataConceptOverlap(left, right) {
  const query = tokens(left);
  const target = tokens(right);
  if (!query.size || !target.size) return 0;
  let hits = 0;
  for (const token of query) if (target.has(token)) hits += 1;
  return hits / query.size;
}

function trimCandidate(raw) {
  return clean(raw, 3600)
    .replace(/^(?:摘要|内容提要|abstract)\s*[:：.]?\s*/i, "")
    .replace(/(?:关键词|关键字|key\s*words?)\s*[:：].*$/i, "")
    .trim();
}

export function extractTraceableAbstract(extractedText) {
  const source = String(extractedText ?? "")
    .normalize("NFKC")
    .replace(/\r/g, "\n")
    .slice(0, 18_000);
  if (!source) return "";

  const patterns = [
    /(?:\[摘要\]|摘要|内容提要)\s*[:：]?\s*([\s\S]{80,3600}?)(?=(?:\n|\s)(?:关键词|关键字|Key\s*words?)\s*[:：]?)/i,
    /Abstract\s*[:.]?\s*([\s\S]{80,3600}?)(?=(?:\n|\s)(?:Key\s*words?|Keywords?)\s*[:：]?)/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    const candidate = trimCandidate(match?.[1] ?? "");
    if (isUsableAbstract(candidate)) return candidate;
  }
  return "";
}

export function isUsableAbstract(value) {
  const text = clean(value, 4000);
  if (text.length < 80 || text.length > 3600) return false;
  if (BAD_ABSTRACT_RE.test(text)) return false;
  if (/[�]{2,}|(?:\?\?\?)/.test(text)) return false;
  if (/(?:参考文献|References?)\s*[:：]?/i.test(text.slice(0, 180))) return false;
  const readable = (text.match(/[\u4e00-\u9fffA-Za-z0-9]/g) ?? []).length / Math.max(1, text.length);
  return readable >= 0.68;
}

function crossLanguageAbstractLooksAligned(title, abstract) {
  const isChineseTitle = /[\u4e00-\u9fff]/.test(title);
  const latin = (abstract.match(/[A-Za-z]/g) ?? []).length;
  const cjk = (abstract.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (!isChineseTitle || latin <= cjk * 2) return false;
  const pairs = [
    [/农业技术推广|农技推广/, /agricultural extension|extension system/i],
    [/数字素养/, /digital literacy/i],
    [/数字乡村/, /digital rural|rural digital/i],
    [/数字基础设施/, /digital infrastructure|rural infrastructure/i],
    [/农民增收|农民收入|家庭收入|低收入/, /farmer income|household income|income growth|low-income/i],
    [/农业社会化服务|农业社化服务/, /agricultural sociali[sz](?:ation|ed) service|agricultural service/i],
    [/农业全要素生产率/, /agricultural total factor productivity|agricultural productivity/i],
    [/技术效率/, /technical efficiency/i],
    [/供应链韧性/, /supply chain resilience/i],
    [/气候变化/, /climate change/i],
  ];
  const relevant = pairs.filter(([titlePattern]) => titlePattern.test(title));
  return relevant.length > 0 && relevant.some(([, abstractPattern]) => abstractPattern.test(abstract));
}

export function inspectAbstractIntegrity(input = {}) {
  const title = clean(input.title, 500);
  const current = clean(input.abstract, 4000);
  const candidate = extractTraceableAbstract(input.extractedText || input.pdfText);
  const currentOverlap = metadataConceptOverlap(title, current);
  const candidateOverlap = metadataConceptOverlap(title, candidate);
  const currentBad = !isUsableAbstract(current) || BAD_ABSTRACT_RE.test(current);
  const bilingualAligned = crossLanguageAbstractLooksAligned(title, current);
  const topicMismatch = Boolean(candidate) && !bilingualAligned && currentOverlap < 0.1 && candidateOverlap >= 0.16 && candidateOverlap >= currentOverlap + 0.08;
  const replace = Boolean(candidate) && (currentBad || topicMismatch);
  const reason = currentBad
    ? "现有摘要为占位草稿、过短或格式异常"
    : topicMismatch
      ? "现有摘要与题名主题不一致，PDF 首页存在更匹配的可定位摘要"
      : "";
  return { replace, reason, current, candidate, currentOverlap, candidateOverlap };
}

function validPublicationYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear() + 1 ? year : null;
}

function yearFromMatch(match) {
  return validPublicationYear(match?.[1]);
}

function normalizeYearEvidenceText(value, max = 22_000) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\u0000/g, " ")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .slice(0, max);
}

function normalizeJournal(value) {
  return clean(value, 220)
    .replace(/[（]/g, "(")
    .replace(/[）]/g, ")")
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "")
    .toLowerCase();
}

function journalFromHeaderLine(line) {
  const normalizedLine = normalizeJournal(line);
  if (!normalizedLine) return null;
  const raw = clean(line, 900);
  if (/(?:©|copyright).{0,80}\b(?:association|society)\b|\b(?:association|society)\b.{0,80}(?:©|copyright)/i.test(raw)) return null;
  const headerSignal = /(?:19|20)\d{2}|第\s*\d+\s*(?:卷|期)|Vol\.?|No\.?|月刊|双月刊|季刊|[·•]\s*\d+\s*[·•]|\d{4}[./]\d{1,2}/i.test(raw);
  for (const journal of [...KNOWN_JOURNALS].sort((left, right) => normalizeJournal(right).length - normalizeJournal(left).length)) {
    const key = normalizeJournal(journal);
    const index = normalizedLine.indexOf(key);
    if (index < 0 || index > 36) continue;
    const after = normalizedLine.slice(index + key.length, index + key.length + 10);
    if (journal === "改革" && /^(开放|与发展|创新|进程|措施|路径|政策|实践)/.test(after)) continue;
    if (journal === "农业经济" && /^(问题|管理|与管理|与发展|发展|韧性|学|研究)/.test(after)) continue;
    if (journal === "中国农业科学" && /^院/.test(after)) continue;
    const compactEnough = normalizedLine.length <= 90;
    const startsAsHeader = index <= 12 && (headerSignal || compactEnough);
    const explicitlyMarked = raw.includes(`《${journal}》`) || raw.includes(`·${journal}·`);
    if (!startsAsHeader && !explicitlyMarked) continue;
    if (!headerSignal && normalizedLine.length > key.length + 18 && !explicitlyMarked) continue;
    return journal;
  }
  return null;
}

export function inspectPublicationJournalIntegrity(input = {}) {
  const currentJournal = clean(input.journal, 220) || null;
  const currentKey = normalizeJournal(currentJournal);
  const support = new Map();
  if (Array.isArray(input.pageTexts)) {
    for (const page of input.pageTexts.slice().sort((left, right) => Number(left?.pageNumber ?? 0) - Number(right?.pageNumber ?? 0)).slice(0, 4)) {
      const headerLines = normalizeYearEvidenceText(page?.content, 900)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 2);
      for (const line of headerLines) {
        const journal = journalFromHeaderLine(line);
        if (!journal) continue;
        const key = normalizeJournal(journal);
        const item = support.get(key) ?? { journal, score: 0, sources: [] };
        if (!item.sources.some((source) => source.pageNumber === page?.pageNumber)) {
          item.score += 6;
          item.sources.push({ pageNumber: page?.pageNumber ?? null, source: `第 ${page?.pageNumber ?? "?"} 页页眉: ${clean(line, 240)}` });
        }
        support.set(key, item);
      }
    }
  }

  const candidates = [...support.values()].sort((left, right) => right.score - left.score || right.sources.length - left.sources.length);
  const best = candidates[0] ?? null;
  const candidateJournal = best?.journal ?? null;
  const candidateKey = normalizeJournal(candidateJournal);
  const conflict = Boolean(currentKey && candidateKey && currentKey !== candidateKey);
  const shouldReplace = Boolean(conflict && best && best.score >= 6);
  const shouldFill = Boolean(!currentKey && candidateJournal && best && best.score >= 6);
  return {
    currentJournal,
    candidateJournal,
    conflict,
    shouldReplace,
    shouldFill,
    confidence: best ? Math.min(0.98, 0.9 + Math.max(0, best.sources.length - 1) * 0.04) : 0,
    reason: shouldReplace
      ? `现有期刊“${currentJournal}”与 PDF 页眉“${candidateJournal}”冲突`
      : shouldFill
        ? `PDF 页眉识别出期刊“${candidateJournal}”`
        : "",
    sources: best?.sources ?? [],
    candidates,
  };
}

export function isTraceableLocalJournalCandidate(candidate, pageTexts = [], frontMatter = "") {
  const candidateText = clean(candidate, 220);
  const candidateKey = normalizeJournal(candidateText);
  if (!candidateKey || candidateKey.length < 4) return false;

  const pageLines = Array.isArray(pageTexts)
    ? pageTexts
        .slice()
        .sort((left, right) => Number(left?.pageNumber ?? 0) - Number(right?.pageNumber ?? 0))
        .slice(0, 4)
        .flatMap((page) => normalizeYearEvidenceText(page?.content, 1600).split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 4))
    : [];
  const frontLines = normalizeYearEvidenceText(frontMatter, 2400)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 14);

  return [...pageLines, ...frontLines].some((line) => {
    const raw = clean(line, 500);
    const lineKey = normalizeJournal(raw);
    const index = lineKey.indexOf(candidateKey);
    if (index < 0 || index > 42) return false;
    if (raw.length > 180) return false;
    if (/参考文献|References?|Bibliography|^[①②③④⑤⑥⑦⑧⑨⑩]|^\[?\d+\]?\s*[.、]/i.test(raw)) return false;
    if (/《[^》]{2,80}》\s*[,，]?[（(]?(?:19|20)\d{2}|[,，]\s*(?:19|20)\d{2}\s*年\s*第\s*\d+\s*期/.test(raw)) return false;
    if (/^[A-Z][A-Za-z'.-]+,\s*[A-Z]/.test(raw) || (/\b(?:19|20)\d{2}\b/.test(raw) && /[,.;].*(?:Journal|Review|Economics|Policy|Press|University)/i.test(raw))) return false;
    return true;
  });
}

function addYearEvidence(bucket, year, type, weight, source) {
  const normalizedYear = validPublicationYear(year);
  if (!normalizedYear) return;
  const key = `${type}:${normalizedYear}`;
  if (bucket.seen.has(key)) return;
  bucket.seen.add(key);
  const current = bucket.byYear.get(normalizedYear) ?? { year: normalizedYear, score: 0, sources: [] };
  current.score += weight;
  current.sources.push({ type, weight, source: clean(source, 240) });
  bucket.byYear.set(normalizedYear, current);
}

function collectPatternEvidence(bucket, text) {
  if (!text) return;
  const articleNumber = text.match(/文章编号\s*[:：]?\s*[0-9Xx-]+\s*[（(]\s*((?:19|20)\d{2})\s*[)）]/i);
  if (articleNumber) addYearEvidence(bucket, yearFromMatch(articleNumber), "article_number", 4.5, articleNumber[0]);

  const publicationLabel = text.match(/(?:网络首发|正式出版|出版日期|发布日期|发表日期)\s*[:：]?\s*((?:19|20)\d{2})\s*[-年/.]/i);
  if (publicationLabel) addYearEvidence(bucket, yearFromMatch(publicationLabel), "publication_label", 4, publicationLabel[0]);

  const copyright = text.match(/(?:©|copyright\s*)\s*((?:19|20)\d{2})/i);
  if (copyright) addYearEvidence(bucket, yearFromMatch(copyright), "copyright", 2.5, copyright[0]);
}

function collectPageHeaderEvidence(bucket, pageTexts) {
  if (!Array.isArray(pageTexts)) return;
  for (const page of pageTexts.slice().sort((left, right) => Number(left?.pageNumber ?? 0) - Number(right?.pageNumber ?? 0)).slice(0, 4)) {
    const firstLine = normalizeYearEvidenceText(page?.content, 600)
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean);
    if (!firstLine) continue;
    const issue = firstLine.match(/((?:19|20)\d{2})\s*年\s*(?:第\s*)?\d{1,3}\s*期/i);
    if (issue) {
      addYearEvidence(bucket, yearFromMatch(issue), "page_header", 6, `第 ${page?.pageNumber ?? "?"} 页页眉: ${firstLine}`);
      continue;
    }
    const journalHeader = firstLine.match(/((?:19|20)\d{2})\s*年.*?(?:学报|期刊|季刊|Journal|Review|Vol\.?|第\s*\d+\s*(?:卷|期))/i);
    if (journalHeader) {
      addYearEvidence(bucket, yearFromMatch(journalHeader), "page_header", 6, `第 ${page?.pageNumber ?? "?"} 页页眉: ${firstLine}`);
      continue;
    }
    const headerYear = firstLine.match(/((?:19|20)\d{2})\s*(?:年|[./-])/i);
    if (headerYear && journalFromHeaderLine(firstLine)) {
      addYearEvidence(bucket, yearFromMatch(headerYear), "page_header", 6, `第 ${page?.pageNumber ?? "?"} 页页眉: ${firstLine}`);
    }
  }
}

function doiPublicationYear(doi) {
  const normalized = clean(doi, 300).toLowerCase();
  if (!normalized) return null;
  const match = normalized.match(/10\.\d{4,9}\/[a-z0-9._;()/:-]*?[./_-]((?:19|20)\d{2})(?=(?:\d{4})?[./_-]|$)/i);
  return yearFromMatch(match);
}

function filenamePublicationYear(fileName) {
  const normalized = clean(fileName, 500).replace(/\.pdf$/i, "");
  const structured = normalized.match(/(?:^|[\s_–—-])((?:19|20)\d{2})(?=$|[\s_–—-])/);
  return yearFromMatch(structured);
}

export function inspectPublicationYearIntegrity(input = {}) {
  const bucket = { byYear: new Map(), seen: new Set() };
  const orderedPages = Array.isArray(input.pageTexts)
    ? input.pageTexts.slice().sort((left, right) => Number(left?.pageNumber ?? 0) - Number(right?.pageNumber ?? 0)).slice(0, 3)
    : [];
  const pageText = orderedPages
    .map((page, index) => String(page?.content ?? "").slice(0, index === 0 ? 2400 : 700))
    .join("\n");
  const extractedLead = orderedPages.length ? "" : String(input.extractedText || input.pdfText || "").slice(0, 4000);
  const frontMatter = normalizeYearEvidenceText(
    [input.frontMatter, pageText, extractedLead].filter(Boolean).join("\n"),
    8_000,
  );
  collectPageHeaderEvidence(bucket, input.pageTexts);
  collectPatternEvidence(bucket, frontMatter);

  const doiYear = doiPublicationYear(input.doi);
  if (doiYear) addYearEvidence(bucket, doiYear, "doi", 2.5, `DOI: ${clean(input.doi, 180)}`);

  const fileYear = filenamePublicationYear(input.fileName);
  if (fileYear) addYearEvidence(bucket, fileYear, "file_name", 3.5, `文件名: ${clean(input.fileName, 180)}`);

  const candidates = [...bucket.byYear.values()].sort((left, right) => right.score - left.score || right.sources.length - left.sources.length);
  const best = candidates[0] ?? null;
  const currentYear = validPublicationYear(input.year);
  const candidateYear = best?.year ?? null;
  const competing = candidates[1] ?? null;
  const independentlySupported = (best?.sources.length ?? 0) >= 2;
  const authoritativePageHeader = Boolean(best?.sources.some((source) => source.type === "page_header"));
  const dominant = !competing || Number(best?.score ?? 0) >= competing.score + 2;
  const highConfidence = Boolean(best && best.score >= 6 && (independentlySupported || authoritativePageHeader) && dominant);
  const confidence = !best ? 0 : best.score >= 8 ? 0.96 : best.score >= 6 ? 0.9 : best.score >= 4.5 ? 0.82 : best.score >= 3.5 ? 0.7 : 0.55;
  const conflict = Boolean(currentYear && candidateYear && currentYear !== candidateYear && Number(best?.score ?? 0) >= 3.5);
  const shouldReplace = Boolean(conflict && highConfidence);
  const shouldFill = Boolean(!currentYear && candidateYear && (highConfidence || best.score >= 4.5));
  const reason = shouldReplace
    ? `现有年份 ${currentYear} 与 PDF/DOI 的一致证据 ${candidateYear} 冲突`
    : shouldFill
      ? `PDF/文件名中找到可追溯的出版年份 ${candidateYear}`
      : conflict
        ? `年份存在冲突，但独立证据不足，保留人工确认`
        : "";

  return {
    currentYear,
    candidateYear,
    conflict,
    shouldReplace,
    shouldFill,
    confidence,
    reason,
    sources: best?.sources ?? [],
    candidates,
  };
}
