export function stripAcademicTitleSubtitle(value) {
  return String(value || "")
    .replace(/\.(?:pdf|caj)$/i, "")
    .replace(/(?:——|—{2}|-{2,}|\s[-—]\s).*$/, "")
    .trim();
}
