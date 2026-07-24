type CitationPaper = {
  id: string;
  title: string;
  abstract?: string | null;
  keywords?: string | null;
  year?: number | null;
  journal?: string | null;
  doi?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  publisher?: string | null;
  url?: string | null;
  authors?: { author: { name: string } }[];
};

function authors(paper: CitationPaper) {
  return paper.authors?.map((item) => item.author.name).filter(Boolean) ?? [];
}

export function formatCitation(paper: CitationPaper, style: string) {
  return formatCitationRecord(paper, authors(paper), style);
}

export function citationCompleteness(paper: CitationPaper) {
  const missing = [
    !authors(paper).length ? "作者" : "",
    !paper.year ? "年份" : "",
    !paper.journal ? "期刊" : "",
    !paper.title ? "题名" : "",
  ].filter(Boolean);
  const warnings = [
    !paper.doi ? "缺 DOI：不一定影响引用，但会降低可追溯性" : "",
    !paper.pages ? "缺页码：GB/T 7714、Chicago 等格式可能不完整" : "",
    !paper.volume && !paper.issue ? "缺卷期：期刊论文引用可能需要后续补齐" : "",
  ].filter(Boolean);
  const score = Math.max(0, 100 - missing.length * 22 - warnings.length * 8);
  return {
    score,
    label: missing.length ? "需要补全关键字段" : warnings.length ? "基本可用，建议补充" : "引用字段完整",
    missing,
    warnings,
  };
}

export function paperToBibTex(paper: CitationPaper) {
  const names = authors(paper).join(" and ");
  const key = `${authors(paper)[0]?.split(/\s+/).at(-1) ?? "paper"}${paper.year ?? ""}${paper.id.slice(0, 4)}`.replace(/[^\w]/g, "");
  const fields = [
    ["title", paper.title],
    ["author", names],
    ["year", paper.year?.toString()],
    ["journal", paper.journal],
    ["volume", paper.volume],
    ["number", paper.issue],
    ["pages", paper.pages],
    ["doi", paper.doi],
    ["url", paper.url],
    ["publisher", paper.publisher],
    ["keywords", paper.keywords],
    ["abstract", paper.abstract],
  ]
    .filter(([, value]) => value)
    .map(([field, value]) => `  ${field} = {${escapeBibTexValue(String(value))}}`)
    .join(",\n");

  return `@article{${key},\n${fields}\n}`;
}

export function paperToRis(paper: CitationPaper) {
  const pageRange = splitPageRange(paper.pages);
  const lines = [
    "TY  - JOUR",
    `TI  - ${paper.title}`,
    ...authors(paper).map((name) => `AU  - ${name}`),
    paper.year ? `PY  - ${paper.year}` : "",
    paper.journal ? `JO  - ${paper.journal}` : "",
    paper.volume ? `VL  - ${paper.volume}` : "",
    paper.issue ? `IS  - ${paper.issue}` : "",
    pageRange.start ? `SP  - ${pageRange.start}` : "",
    pageRange.end ? `EP  - ${pageRange.end}` : "",
    paper.doi ? `DO  - ${normalizeCitationDoi(paper.doi)}` : "",
    paper.url ? `UR  - ${paper.url}` : "",
    paper.abstract ? `AB  - ${paper.abstract}` : "",
    paper.keywords ? `KW  - ${paper.keywords}` : "",
    "ER  -",
  ];
  return lines.filter(Boolean).join("\n");
}

function escapeBibTexValue(value: string) {
  return value.replace(/[{}]/g, "");
}
import { formatCitationRecord, normalizeCitationDoi, splitPageRange } from "@/lib/citation-format.mjs";
