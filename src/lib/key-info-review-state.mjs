function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function resolveIgnoredKeyInfoField(officialValue) {
  const value = clean(officialValue);
  if (value) {
    return {
      value,
      status: "edited",
      preservedOfficial: true,
    };
  }
  return {
    value: "",
    status: "ignored",
    preservedOfficial: false,
  };
}

export function isClosedKeyInfoSourceReview(source = {}) {
  return ["blocked", "not_applicable"].includes(source.reviewStatus) ||
    ["no_safe_suggestion", "not_applicable"].includes(source.suggestionType);
}
