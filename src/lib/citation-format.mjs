export function formatCitationRecord(paper, names, style) {
  const year = paper.year ?? "n.d.";
  const title = cleanValue(paper.title) || "Untitled";
  const journal = cleanValue(paper.journal);
  const volume = cleanValue(paper.volume);
  const issue = cleanValue(paper.issue);
  const pages = cleanValue(paper.pages);
  const doi = normalizeCitationDoi(paper.doi);
  const url = cleanValue(paper.url);
  const normalizedStyle = String(style || "apa").toLowerCase();

  if (normalizedStyle === "apa") {
    const journalPart = journal
      ? volume
        ? `${journal}, ${volume}${issue ? `(${issue})` : ""}${pages ? `, ${pages}` : ""}.`
        : `${journal}${pages ? `, ${pages}` : ""}.`
      : "";
    return joinParts([
      `${formatApaAuthors(names)} (${year}).`,
      `${title}.`,
      journalPart,
      doi ? `https://doi.org/${doi}` : url,
    ]);
  }

  if (normalizedStyle === "gbt7714" || normalizedStyle === "gb/t 7714") {
    const publication = journal
      ? `${journal}, ${year}${volume ? `, ${volume}` : ""}${issue ? `(${issue})` : ""}${pages ? `: ${pages}` : ""}.`
      : `${year}.`;
    return joinParts([
      `${formatGbAuthors(names)}.`,
      `${title}[J].`,
      publication,
      doi ? `DOI:${doi}.` : "",
    ]);
  }

  if (normalizedStyle === "mla") {
    return joinParts([
      `${formatPlainAuthors(names)}.`,
      `"${title}."`,
      journal ? `${journal},` : "",
      volume ? `vol. ${volume},` : "",
      issue ? `no. ${issue},` : "",
      `${year}${pages ? `, pp. ${pages}` : ""}.`,
      doi ? `https://doi.org/${doi}` : url,
    ]);
  }

  if (normalizedStyle === "chicago") {
    return joinParts([
      `${formatPlainAuthors(names)}.`,
      `"${title}."`,
      journal,
      volume ? `${volume}${issue ? `, no. ${issue}` : ""}` : "",
      `(${year})${pages ? `: ${pages}` : ""}.`,
      doi ? `https://doi.org/${doi}` : url,
    ]);
  }

  return formatCitationRecord(paper, names, "apa");
}

export function formatApaAuthors(names) {
  const formatted = cleanNames(names).map(formatApaName);
  if (!formatted.length) return "Unknown author";
  if (formatted.length === 1) return formatted[0];
  if (formatted.length <= 20) return `${formatted.slice(0, -1).join(", ")}, & ${formatted.at(-1)}`;
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted.at(-1)}`;
}

export function formatGbAuthors(names) {
  const cleaned = cleanNames(names);
  if (!cleaned.length) return "作者不详";
  const formatted = cleaned.slice(0, 3).map(formatGbName);
  if (cleaned.length <= 3) return formatted.join(", ");
  const chinese = cleaned.slice(0, 3).every((name) => /[\u4e00-\u9fff]/.test(name));
  return `${formatted.join(", ")}, ${chinese ? "等" : "et al"}`;
}

export function normalizeCitationDoi(value) {
  return cleanValue(value)
    .replace(/^doi\s*[:：]\s*/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/[),.;，。]+$/, "")
    .trim();
}

export function splitPageRange(value) {
  const pages = cleanValue(value).replace(/[–—]/g, "-");
  const match = pages.match(/^\s*([^\s-]+)\s*-\s*([^\s-]+)\s*$/);
  return match ? { start: match[1], end: match[2] } : { start: pages, end: "" };
}

function formatApaName(value) {
  const name = cleanValue(value);
  if (!name || isCompactCjkName(name)) return name;
  if (name.includes(",")) {
    const [family, ...givenParts] = name.split(",").map((item) => item.trim()).filter(Boolean);
    const initials = givenParts.join(" ").split(/\s+/).map(toApaInitials).filter(Boolean).join(" ");
    return initials ? `${family}, ${initials}` : family;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return name;
  const family = parts.at(-1);
  const initials = parts.slice(0, -1).map(toApaInitials).filter(Boolean).join(" ");
  return initials ? `${family}, ${initials}` : family;
}

function formatGbName(value) {
  const name = cleanValue(value);
  if (!name || isCompactCjkName(name)) return name;
  const commaParts = name.split(",").map((item) => item.trim()).filter(Boolean);
  const family = commaParts.length > 1 ? commaParts[0] : name.split(/\s+/).at(-1);
  const given = commaParts.length > 1 ? commaParts.slice(1).join(" ") : name.split(/\s+/).slice(0, -1).join(" ");
  const initials = given
    .split(/\s+/)
    .flatMap((part) => part.split("-"))
    .map((part) => part.replace(/[^A-Za-z]/g, "").charAt(0).toUpperCase())
    .filter(Boolean)
    .join(" ");
  return [String(family || "").toUpperCase(), initials].filter(Boolean).join(" ");
}

function toApaInitials(part) {
  return String(part || "")
    .split("-")
    .map((piece) => piece.replace(/[^A-Za-z\u4e00-\u9fff]/g, "").charAt(0).toUpperCase())
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join("-");
}

function formatPlainAuthors(names) {
  const cleaned = cleanNames(names);
  if (!cleaned.length) return "Unknown author";
  if (cleaned.length === 1) return cleaned[0];
  return `${cleaned.slice(0, -1).join(", ")}, and ${cleaned.at(-1)}`;
}

function cleanNames(names) {
  return Array.isArray(names) ? names.map(cleanValue).filter(Boolean) : [];
}

function cleanValue(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function isCompactCjkName(value) {
  return /^[\u3400-\u9fff·]{2,8}$/.test(value.replace(/\s+/g, ""));
}

function joinParts(parts) {
  return parts.filter(Boolean).join(" ").replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim();
}
