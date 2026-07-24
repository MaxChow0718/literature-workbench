export function sanitizeStandaloneServerSource(source, projectRoot) {
  let content = String(source);
  const roots = new Set([
    String(projectRoot),
    String(projectRoot).replaceAll("\\", "/"),
  ]);
  let replacements = 0;

  for (const root of roots) {
    if (!root) continue;
    const serialized = JSON.stringify(root);
    const occurrences = content.split(serialized).length - 1;
    if (!occurrences) continue;
    content = content.replaceAll(serialized, JSON.stringify("."));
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
