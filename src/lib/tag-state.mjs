export function splitTags(value) {
  return String(value || "")
    .split(/[,，;；|/]+/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function hasExactTag(value, expected) {
  return splitTags(value).includes(String(expected || "").trim());
}

export function hasAnyExactTag(value, expectedTags) {
  const tags = new Set(splitTags(value));
  return expectedTags.some((expected) => tags.has(expected));
}
