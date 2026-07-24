const CORE_FIELDS = ["title", "authors", "journal", "year", "doi"];

export function shouldAcceptOpenMetadataCandidate(input = {}, candidate = {}) {
  const requestedDoi = normalizeDoi(input.doi).toLowerCase();
  const candidateDoi = normalizeDoi(candidate.doi).toLowerCase();
  if (requestedDoi && candidateDoi) return requestedDoi === candidateDoi;
  if (requestedDoi && !candidateDoi) return false;
  return isCompatibleTitle(input.title, candidate.title);
}

export function selectPreferredAuthorMetadata(...values) {
  const candidates = values.map(cleanValue).filter(Boolean);
  if (!candidates.length) return undefined;
  let selected = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (!areAuthorListsCompatible(selected, candidate)) continue;
    if (authorMetadataRichness(candidate) > authorMetadataRichness(selected)) selected = candidate;
  }
  return selected;
}

/**
 * @param {Record<string, unknown>} input
 * @param {Array<Record<string, any>>} candidates
 * @param {Record<string, any> | null} selected
 */
export function verifyMetadataCandidates(input = {}, candidates = [], selected = null) {
  const usableCandidates = (Array.isArray(candidates) ? candidates : []).filter(Boolean);
  const selectedRecord = selected && typeof selected === "object" ? selected : {};
  const fields = {};
  for (const field of CORE_FIELDS) {
    fields[field] = verifyField(field, input[field], usableCandidates, selectedRecord[field]);
  }

  const exactCrossrefDoi = usableCandidates.some(
    (candidate) =>
      providerNames(candidate).includes("Crossref") &&
      normalizeDoi(candidate.doi) &&
      normalizeDoi(candidate.doi) === normalizeDoi(input.doi || selectedRecord.doi),
  );
  const semanticDoiMatch = usableCandidates.some(
    (candidate) =>
      providerNames(candidate).includes("Semantic Scholar") &&
      normalizeDoi(candidate.doi) &&
      normalizeDoi(candidate.doi) === normalizeDoi(input.doi || selectedRecord.doi),
  );
  const doiConflict = fields.doi.status === "conflict";
  const doiStatus = doiConflict
    ? "conflict"
    : exactCrossrefDoi
      ? "registered"
      : semanticDoiMatch
        ? "matched"
        : normalizeDoi(input.doi || selectedRecord.doi)
          ? "unverified"
          : "missing";

  const score = Math.round(
    fieldScore(fields.title) * 0.25 +
      fieldScore(fields.authors) * 0.15 +
      fieldScore(fields.journal) * 0.18 +
      fieldScore(fields.year) * 0.12 +
      fieldScore(fields.doi) * 0.3,
  );
  const conflicts = Object.values(fields)
    .filter((field) => field.status === "conflict")
    .map((field) => field.label);
  const missing = Object.values(fields)
    .filter((field) => field.status === "missing")
    .map((field) => field.label);
  const citationReady =
    score >= 76 &&
    conflicts.length === 0 &&
    ["verified", "matched", "suggested"].includes(fields.title.status) &&
    ["verified", "matched"].includes(fields.authors.status) &&
    ["verified", "matched"].includes(fields.journal.status) &&
    ["verified", "matched"].includes(fields.year.status);

  return {
    checkedAt: new Date().toISOString(),
    providers: Array.from(new Set(usableCandidates.flatMap(providerNames))),
    score,
    status: conflicts.length ? "conflict" : citationReady ? "verified" : score >= 55 ? "partial" : "weak",
    citationReady,
    doi: {
      value: normalizeDoi(selectedRecord.doi || input.doi),
      status: doiStatus,
      registry: exactCrossrefDoi ? "Crossref" : semanticDoiMatch ? "Semantic Scholar" : "",
      message:
        doiStatus === "registered"
          ? "DOI 已在 Crossref 记录中匹配，且与当前检索结果一致。"
          : doiStatus === "matched"
            ? "DOI 已被开放学术索引匹配，但仍建议到 DOI 注册页复核。"
            : doiStatus === "conflict"
              ? "当前 DOI 与开放元数据返回的 DOI 不一致，禁止自动用于引用。"
              : doiStatus === "unverified"
                ? "当前有 DOI，但开放注册来源未返回稳定匹配。"
                : "该文献未提供 DOI；旧文献或部分中文期刊可能本身没有 DOI。",
    },
    fields,
    conflicts,
    missing,
    summary: conflicts.length
      ? `发现 ${conflicts.length} 个题录冲突：${conflicts.join("、")}，保存引用前必须核对。`
      : citationReady
        ? `题录核验通过（${score}/100），可进入引用格式生成；投稿前仍建议用期刊官网或 Zotero 终检。`
        : `题录核验 ${score}/100；${missing.length ? `仍缺 ${missing.join("、")}` : "部分字段只有单一来源"}。`,
    nextAction: conflicts.length
      ? `优先核对 ${conflicts.join("、")}，不要一键覆盖冲突字段。`
      : missing.length
        ? `补齐 ${missing.join("、")}，再重新运行开放元数据核验。`
        : citationReady
          ? "可以生成 GB/T 7714、APA 或 BibTeX，并在投稿前做一次终检。"
          : "优先增加第二个独立来源，或人工核对 PDF 首页与期刊页面。",
  };
}

function verifyField(field, currentValue, candidates, selectedValue) {
  const entries = candidates
    .map((candidate) => ({
      provider: providerNames(candidate).join(" + ") || candidate.provider || "开放元数据",
      value: cleanValue(candidate[field]),
      normalized: normalizeField(field, candidate[field]),
      confidence: Number(candidate.sources?.[field]?.confidence ?? candidate.confidence ?? 0),
      url: candidate.sources?.[field]?.url || candidate.url || "",
    }))
    .filter((entry) => entry.normalized);
  const groups = new Map();
  for (const entry of entries) {
    const group = groups.get(entry.normalized) || [];
    group.push(entry);
    groups.set(entry.normalized, group);
  }
  const ranked = Array.from(groups.values()).sort(
    (left, right) =>
      new Set(right.map((entry) => entry.provider)).size - new Set(left.map((entry) => entry.provider)).size ||
      fieldRichness(field, right[0]?.value) - fieldRichness(field, left[0]?.value) ||
      Math.max(...right.map((entry) => entry.confidence)) - Math.max(...left.map((entry) => entry.confidence)),
  );
  const preferred = ranked[0]?.[0];
  const current = normalizeField(field, currentValue);
  const conflict = ranked.length > 1 && !areFieldEntriesCompatible(field, ranked[0][0], ranked[1][0]);
  const providerCount = ranked[0] ? new Set(ranked[0].map((entry) => entry.provider)).size : 0;
  const highConfidence = ranked[0] ? Math.max(...ranked[0].map((entry) => entry.confidence)) >= 0.82 : false;
  const currentMatches = Boolean(current && preferred && current === preferred.normalized);
  const status = conflict
    ? "conflict"
    : preferred && providerCount >= 2
      ? "verified"
      : preferred && currentMatches && highConfidence
        ? "matched"
        : preferred && !current
          ? "suggested"
          : current && !preferred
            ? "unverified"
            : preferred
              ? "matched"
              : "missing";

  return {
    field,
    label: fieldLabel(field),
    status,
    currentValue: cleanValue(currentValue),
    selectedValue: cleanValue(selectedValue || preferred?.value || currentValue),
    providerCount,
    sources: entries.map(({ provider, value, confidence, url }) => ({ provider, value, confidence, url })),
    message:
      status === "verified"
        ? `${fieldLabel(field)}得到两个及以上开放来源的一致支持。`
        : status === "matched"
          ? `${fieldLabel(field)}与当前最可靠开放来源一致。`
          : status === "suggested"
            ? `当前缺少${fieldLabel(field)}，开放来源提供了候选值。`
            : status === "conflict"
              ? `${fieldLabel(field)}在开放来源之间存在冲突，禁止自动采用。`
              : status === "unverified"
                ? `当前已有${fieldLabel(field)}，但没有独立开放来源核验。`
                : `没有找到${fieldLabel(field)}。`,
  };
}

function fieldScore(field) {
  return ({
    verified: 100,
    matched: 82,
    suggested: 62,
    unverified: 45,
    missing: 0,
    conflict: 18,
  })[field.status] ?? 0;
}

function providerNames(candidate) {
  const providers = Array.isArray(candidate?.providers) ? candidate.providers : [candidate?.provider];
  return providers.filter(Boolean).filter((provider) => provider !== "Open Metadata");
}

function normalizeField(field, value) {
  if (field === "doi") return normalizeDoi(value);
  if (field === "year") {
    const year = Number(value);
    return Number.isInteger(year) && year >= 1800 && year <= new Date().getFullYear() + 1 ? String(year) : "";
  }
  if (field === "authors") {
    return cleanValue(value)
      .split(/[;；、,，]/)
      .map(normalizeAuthorIdentity)
      .filter(Boolean)
      .sort()
      .join("|");
  }
  if (field === "journal") {
    return cleanValue(value)
      .toLowerCase()
      .replace(/^the\s+/i, "")
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
  }
  return cleanValue(value).toLowerCase().replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function normalizeAuthorIdentity(value) {
  const cleaned = cleanValue(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (/[\u4e00-\u9fff]/u.test(cleaned) && !cleaned.includes(" ")) {
    return cleaned.replace(/\s+/g, "");
  }
  const tokens = cleaned.split(" ").filter(Boolean);
  return tokens.at(-1) || "";
}

function fieldRichness(field, value) {
  if (field === "authors") return normalizeField(field, value).split("|").filter(Boolean).length;
  return cleanValue(value).length;
}

function areFieldEntriesCompatible(field, left, right) {
  if (!left || !right) return true;
  if (left.normalized === right.normalized) return true;
  if (field === "title") return isCompatibleTitle(left.value, right.value);
  if (field !== "authors") return false;
  return areAuthorListsCompatible(left.value, right.value);
}

function areAuthorListsCompatible(left, right) {
  const leftAuthors = authorIdentitySet(left);
  const rightAuthors = authorIdentitySet(right);
  if (!leftAuthors.size || !rightAuthors.size) return false;
  const smaller = leftAuthors.size <= rightAuthors.size ? leftAuthors : rightAuthors;
  const larger = leftAuthors.size > rightAuthors.size ? leftAuthors : rightAuthors;
  return [...smaller].every((author) => larger.has(author));
}

function authorIdentitySet(value) {
  return new Set(
    cleanValue(value)
      .split(/[;；、,，]/)
      .map(normalizeAuthorIdentity)
      .filter(Boolean),
  );
}

function authorMetadataRichness(value) {
  const names = cleanValue(value)
    .split(/[;；、,，]/)
    .map((name) => cleanValue(name))
    .filter(Boolean);
  const detailScore = names.reduce((sum, name) => {
    const meaningfulCharacters = name.replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "").length;
    const initialOnlyTokens = name
      .split(/\s+/)
      .filter(Boolean)
      .filter((token) => /^[\p{L}]\.?$/u.test(token)).length;
    return sum + meaningfulCharacters - initialOnlyTokens * 2;
  }, 0);
  return authorIdentitySet(value).size * 1_000 + detailScore;
}

function normalizeDoi(value) {
  return cleanValue(value)
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi\s*[:：]\s*/i, "")
    .replace(/[),.;，。]+$/, "")
    .trim();
}

function isCompatibleTitle(left, right) {
  const leftCompact = normalizeCompactTitle(left);
  const rightCompact = normalizeCompactTitle(right);
  if (!leftCompact || !rightCompact) return false;
  if (leftCompact === rightCompact) return true;
  const shorter = leftCompact.length <= rightCompact.length ? leftCompact : rightCompact;
  const longer = leftCompact.length > rightCompact.length ? leftCompact : rightCompact;
  if (shorter.length >= 18 && longer.includes(shorter) && shorter.length / longer.length >= 0.72) return true;
  const a = normalizeTitleTokens(left);
  const b = normalizeTitleTokens(right);
  if (!a.length || !b.length) return false;
  const bSet = new Set(b);
  const overlap = a.filter((token) => bSet.has(token)).length;
  return overlap / Math.max(a.length, b.length) >= 0.62;
}

function normalizeCompactTitle(value) {
  return cleanValue(value).toLowerCase().replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, "");
}

function normalizeTitleTokens(value) {
  return cleanValue(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, " ")
    .split(/\s+/)
    .filter(
      (token) =>
        token.length >= 2 &&
        !/^(the|and|for|with|from|into|based|study|research|paper|of|in|on|to|or|its|using|case)$/.test(token),
    );
}

function fieldLabel(field) {
  return ({ title: "题名", authors: "作者", journal: "期刊", year: "年份", doi: "DOI" })[field] || field;
}

function cleanValue(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
