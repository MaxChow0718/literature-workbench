export function sanitizeStandaloneText(source, projectRoot) {
  let content = String(source);
  const rootVariants = new Set([
    String(projectRoot),
    String(projectRoot).replaceAll("\\", "/"),
    String(projectRoot).replaceAll("\\", "\\\\"),
  ]);
  let replacements = 0;

  for (const rootVariant of rootVariants) {
    if (!rootVariant) continue;
    const occurrences = content.split(rootVariant).length - 1;
    if (!occurrences) continue;
    content = content.replaceAll(rootVariant, ".");
    replacements += occurrences;
  }

  return { content, replacements };
}

export function containsStandaloneIdentityPath(content, projectRoot) {
  const text = String(content);
  return [String(projectRoot), String(projectRoot).replaceAll("\\", "/")]
    .filter(Boolean)
    .some((root) => text.includes(root) || text.includes(JSON.stringify(root).slice(1, -1)));
}
