export function hasCjkText(value?: string | null) {
  return /[\u4e00-\u9fff]/.test(String(value || ""));
}

export function isLatinOnlyText(value?: string | null) {
  const text = String(value || "").trim();
  return Boolean(text) && /^[A-Za-z0-9\s&.,:()'’\-]+$/.test(text) && /[A-Za-z]/.test(text);
}

export function isSuspiciousJournalForPaper(input: { title?: string | null; journal?: string | null; fileName?: string | null }) {
  const title = String(input.title || "");
  const journal = String(input.journal || "").trim();
  if (!journal || !hasCjkText(title) || !isLatinOnlyText(journal)) return false;
  if (/^The World Bank Research Observer$/i.test(journal)) return false;
  if (/\b(China Economic Review|Food Policy|World Development|Land Use Policy|Agricultural Systems|Agricultural Economics|Technological Forecasting and Social Change)\b/i.test(journal)) {
    return false;
  }
  if (/\b(Journal of Marketing|Journal of Econometrics|American Economic Review|Quarterly Journal of Economics|Management Science)\b/i.test(journal)) return true;
  const fileName = String(input.fileName || "");
  if (hasCjkText(fileName) && /\bJournal\b/i.test(journal)) return true;
  return false;
}

export function sanitizeJournalForPaper(input: { title?: string | null; journal?: string | null; fileName?: string | null }) {
  const journal = String(input.journal || "")
    .replace(/\s+(?:published by|Publication date|Document version|Publisher(?:'s)? Note|all rights reserved).*$/i, "")
    .trim();
  if (!journal) return null;
  if (/\b(?:review of (?:relevant )?literature|conduct of interviews|manure management practices from|publication date|document version)\b/i.test(journal)) return null;
  if (journal.length > 140) return null;
  return isSuspiciousJournalForPaper({ ...input, journal }) ? null : journal;
}
