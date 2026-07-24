import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const sinceArg = process.argv.find((item) => item.startsWith("--since="))?.slice("--since=".length);
const onlyIds = new Set(
  (process.argv.find((item) => item.startsWith("--only="))?.slice("--only=".length) || "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean),
);
const since = new Date(sinceArg || "2026-07-20T00:00:00+08:00");
const ledgerPath = process.env.WORKBENCH_LITERATURE_LEDGER
  ? path.resolve(process.env.WORKBENCH_LITERATURE_LEDGER)
  : "";
const storageRoot = path.resolve(process.env.WORKBENCH_STORAGE_ROOT || path.join(process.cwd(), "storage", "pdfs"));
const localOverrides = new Map([
  [
    "PhD_Thesis_Masayasu_Asai_2013.pdf",
    {
      文献ID: "LOCAL-ASAI",
      年份: "2013",
      题名: "Understanding collaborative partnerships between farmers: The case of manure partnerships in Denmark",
      作者: "Masayasu Asai",
      "期刊/来源": "University of Copenhagen",
      文献类型: "PhD dissertation",
      题录核验: "PDF 封面与 Summary 页人工核验",
      元数据核验来源: "PDF 原文人工核验",
    },
  ],
  [
    "A_空间匹配_2011_R102_Costs of slurry separation technologies and alternative use of the solid fraction for bi.pdf",
    {
      文献ID: "R102",
      年份: "2011",
      题名: "Costs of slurry separation technologies and alternative use of the solid fraction for biogas production or burning: a Danish perspective",
      作者: "Brian H. Jacobsen",
      "期刊/来源": "International Journal of Agricultural Management",
      卷期页: "1(2):11-22",
      文献类型: "期刊论文",
      DOI: "10.22004/ag.econ.149785",
      来源链接: "https://researchprofiles.ku.dk/da/publications/3a6a5991-f7ab-49ed-9bff-314437fd87aa",
      PDF链接: "https://curis.ku.dk/ws/files/37760837/Int_Journal_FarmManagement_Slurry_Separation_2_.pdf",
      题录核验: "PDF 首页与正式引文页人工核验",
      元数据核验来源: "PDF 原文人工核验",
    },
  ],
]);

function clean(value) {
  return String(value ?? "").replace(/^\uFEFF/, "").replace(/\s+/g, " ").trim();
}

function normalized(value) {
  return clean(value)
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();
}

function extractRecordIds(value) {
  return [...clean(value).matchAll(/(?:^|[^A-Z0-9])([LR]\d{3})(?=$|[^A-Z0-9])/gi)].map((match) => match[1].toUpperCase());
}

function parseLedger() {
  const lines = fs.readFileSync(ledgerPath, "utf8").split(/\r?\n/);
  const tableLine = lines.find((line) => line.includes('"kind":"table"') && line.includes('"sheet":"扩展文献矩阵"'));
  if (!tableLine) throw new Error(`没有在题录总账中找到“扩展文献矩阵”：${ledgerPath}`);
  const table = JSON.parse(tableLine);
  const [headerRow, ...rows] = table.values;
  const headers = headerRow.map((value) => clean(value));
  const records = rows.map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])));
  const byId = new Map();
  for (const record of records) {
    const identityText = [record["文献ID"], record["本地路径"], record["备注"]].filter(Boolean).join(" ");
    for (const id of extractRecordIds(identityText)) {
      if (!byId.has(id)) byId.set(id, record);
    }
  }
  return byId;
}

function isTrusted(record) {
  const evidence = clean([record["题录核验"], record["元数据核验来源"], record["备注"]].join(" "));
  const strongEvidence = /\bverified\b|(?:^|[；;\s])resolved(?:$|[；;\s])|Crossref DOI API|权威页面|人工核验|期刊官网|AgEcon Search权威|官方/i.test(evidence);
  const unresolvedOnly = /unverified|unresolved|http_404|待核验|元数据冲突/i.test(evidence) && !strongEvidence;
  return strongEvidence && !unresolvedOnly;
}

function publicationKind(record) {
  const type = clean(record["文献类型"]);
  if (/博士|硕士|学位论文|dissertation|thesis/i.test(type)) return "dissertation";
  if (/preprint|working paper|discussion paper|SSRN/i.test(type)) return "preprint";
  if (/报告|report/i.test(type)) return "report";
  return "journal-article";
}

function splitAuthors(value) {
  return clean(value)
    .split(/[;；]+/)
    .map((item) => clean(item))
    .filter(Boolean);
}

const affiliationPattern = /(?:university|institute|center|centre|department|laborator|college|school|campus|global theme|regional representative|author for correspondence|e-?mail|https?:|www\.|@|p\.?o\.? box|postal|programa|centro internacional|research station|agricultural economics group|hoogleraar)/i;

function safeLedgerAuthors(value) {
  const raw = splitAuthors(value);
  const firstAffiliation = raw.findIndex((name) => affiliationPattern.test(name));
  const candidateRows = firstAffiliation > 0 ? raw.slice(0, firstAffiliation) : raw;
  const names = candidateRows.filter((name) => name.length <= 90 && !/\d/.test(name) && !affiliationPattern.test(name));
  const canonicalNames = names.map((name) => normalized(name.split(",").reverse().join(" ")));
  const hasDuplicateIdentity = new Set(canonicalNames).size !== canonicalNames.length;
  const rejectedRatio = raw.length ? (raw.length - names.length) / raw.length : 1;
  const structuredAffiliationBoundary = firstAffiliation > 0 && names.length === candidateRows.length;
  const safe = names.length > 0 && names.length <= 50 && (structuredAffiliationBoundary || rejectedRatio < 0.35) && !hasDuplicateIdentity;
  return { raw, names, safe, rejectedRatio, hasDuplicateIdentity };
}

function parseVolumeIssuePages(value) {
  const text = clean(value);
  if (!text) return {};
  const issueOnly = text.match(/^\(([^)]+)\)\s*:\s*(.+)$/);
  if (issueOnly) return { issue: clean(issueOnly[1]), pages: clean(issueOnly[2]) };
  const detailed = text.match(/^([^():]+?)(?:\(([^)]+)\))?\s*:\s*(.+)$/);
  if (detailed) return { volume: clean(detailed[1]), issue: clean(detailed[2]) || null, pages: clean(detailed[3]) };
  if (/^[A-Za-z0-9.-]{1,24}$/.test(text)) return { volume: text };
  return { pages: text };
}

function shouldReplaceDoi(current, expected, record) {
  if (!expected) return false;
  if (!current) return true;
  if (normalized(current) === normalized(expected)) return false;
  if (/^10\.2139\/ssrn\./i.test(clean(current)) && !/^10\.2139\/ssrn\./i.test(clean(expected))) return true;
  const verification = clean([record["题录核验"], record["元数据核验来源"]].join(" "));
  return /Crossref DOI API/i.test(verification) && !/^10\.22004\/ag\.econ\./i.test(clean(expected));
}

function isRepositoryDoi(value) {
  return /^10\.22004\/ag\.econ\./i.test(clean(value));
}

function isRepositoryAliasPair(current, expected) {
  if (!current || !expected) return false;
  return isRepositoryDoi(current) !== isRepositoryDoi(expected) && (isRepositoryDoi(current) || isRepositoryDoi(expected));
}

async function replaceAuthors(paperId, names) {
  await prisma.paperAuthor.deleteMany({ where: { paperId } });
  for (const [order, name] of names.entries()) {
    const author = await prisma.author.upsert({ where: { name }, update: {}, create: { name } });
    await prisma.paperAuthor.create({ data: { paperId, authorId: author.id, order } });
  }
}

function createComparison(paper, record, fileId) {
  const kind = publicationKind(record);
  const expectedTitle = clean(record["题名"]);
  const authorAudit = safeLedgerAuthors(record["作者"]);
  const expectedYear = Number(record["年份"]) || null;
  const expectedSource = clean(record["期刊/来源"]);
  const expectedJournal = kind === "journal-article" ? expectedSource || null : null;
  const expectedPublisher = kind === "journal-article" ? null : expectedSource || null;
  const expectedDoi = clean(record["DOI"]) || null;
  const expectedAbstract = clean(record["摘要"]);
  const currentAuthors = paper.authors.map((item) => item.author.name);
  const volumeData = parseVolumeIssuePages(record["卷期页"]);
  const changes = {};
  const conflicts = [];

  if (expectedTitle && clean(paper.title) !== expectedTitle) changes.title = expectedTitle;
  if (authorAudit.safe && normalized(currentAuthors.join(";")) !== normalized(authorAudit.names.join(";"))) changes.authors = authorAudit.names;
  if (!authorAudit.safe && authorAudit.raw.length) conflicts.push(`作者候选混入机构或数量异常（保留 ${authorAudit.names.length}/${authorAudit.raw.length}）`);
  if (expectedYear && paper.year !== expectedYear) changes.year = expectedYear;
  if (kind !== "journal-article" && paper.journal) changes.journal = null;
  if (kind === "journal-article" && expectedJournal && normalized(paper.journal) !== normalized(expectedJournal)) changes.journal = expectedJournal;
  if (expectedPublisher && normalized(paper.publisher) !== normalized(expectedPublisher)) changes.publisher = expectedPublisher;
  if (shouldReplaceDoi(paper.doi, expectedDoi, record)) changes.doi = expectedDoi;
  else if (
    paper.doi &&
    expectedDoi &&
    normalized(paper.doi) !== normalized(expectedDoi) &&
    !isRepositoryAliasPair(paper.doi, expectedDoi)
  ) {
    conflicts.push(`DOI 冲突：当前 ${paper.doi}；总账 ${expectedDoi}`);
  }
  if (volumeData.volume && normalized(paper.volume) !== normalized(volumeData.volume)) changes.volume = volumeData.volume;
  if (volumeData.issue && normalized(paper.issue) !== normalized(volumeData.issue)) changes.issue = volumeData.issue;
  if (volumeData.pages && normalized(paper.pages) !== normalized(volumeData.pages)) changes.pages = volumeData.pages;
  if ((!paper.abstract || clean(paper.abstract).length < 80) && expectedAbstract.length >= 80) changes.abstract = expectedAbstract;
  const sourceUrl = clean(record["来源链接"]);
  const openAccessUrl = clean(record["PDF链接"]);
  if (!paper.sourceUrl && sourceUrl) changes.sourceUrl = sourceUrl;
  if (!paper.openAccessUrl && openAccessUrl) changes.openAccessUrl = openAccessUrl;
  if (paper.storageKey) {
    const storedPath = path.resolve(storageRoot, path.basename(paper.storageKey));
    if (storedPath.startsWith(storageRoot) && fs.existsSync(storedPath)) {
      const actualSize = fs.statSync(storedPath).size;
      if (paper.fileSize !== actualSize) changes.fileSize = actualSize;
    }
  }

  return {
    id: paper.id,
    fileId,
    ledgerRecordId: clean(record["文献ID"]),
    fileName: paper.fileName,
    title: paper.title,
    kind,
    trusted: isTrusted(record),
    verification: clean([record["题录核验"], record["元数据核验来源"]].join("；")),
    changes,
    conflicts,
  };
}

async function main() {
  if (!ledgerPath) {
    throw new Error("请通过 WORKBENCH_LITERATURE_LEDGER 指定待核验的 NDJSON 题录总账。");
  }
  if (!fs.existsSync(ledgerPath)) throw new Error(`题录总账不存在：${ledgerPath}`);
  const ledger = parseLedger();
  const papers = await prisma.paper.findMany({
    where: { createdAt: { gte: since } },
    include: { authors: { include: { author: true }, orderBy: { order: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  const matched = [];
  const unmatched = [];
  const fixed = [];
  for (const paper of papers) {
    const fileIds = extractRecordIds(path.basename(paper.fileName || ""));
    const fileId = fileIds.find((id) => ledger.has(id));
    const localRecord = localOverrides.get(path.basename(paper.fileName || ""));
    const matchedId = fileId || clean(localRecord?.["文献ID"]);
    const record = localRecord || (fileId ? ledger.get(fileId) : null);
    if (onlyIds.size && (!matchedId || !onlyIds.has(matchedId))) continue;
    if (!record) {
      unmatched.push({ id: paper.id, fileName: paper.fileName, title: paper.title });
      continue;
    }
    const comparison = createComparison(paper, record, matchedId);
    matched.push(comparison);
    if (!shouldFix || !comparison.trusted || (!Object.keys(comparison.changes).length && !comparison.changes.authors)) continue;
    const { authors, ...paperChanges } = comparison.changes;
    if (Object.keys(paperChanges).length) await prisma.paper.update({ where: { id: paper.id }, data: paperChanges });
    if (authors) await replaceAuthors(paper.id, authors);
    fixed.push({ id: paper.id, fileId: matchedId, fields: Object.keys(comparison.changes) });
  }

  const withChanges = matched.filter((item) => Object.keys(item.changes).length > 0);
  const conflicts = matched.filter((item) => item.conflicts.length > 0);
  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "audit",
        since: since.toISOString(),
        scanned: papers.length,
        matched: matched.length,
        unmatched,
        recordsWithChanges: withChanges.length,
        conflicts: conflicts.length,
        fixed: fixed.length,
        fixedRecords: fixed,
        changeRecords: withChanges,
        conflictRecords: conflicts,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
