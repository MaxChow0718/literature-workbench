export function canonicalPaperKey(paper = {}) {
  const doi = normalizeDoi(paper.doi);
  if (doi) return `doi:${doi}`;
  const title = normalizePaperTitle(paper.title);
  return title ? `title:${title}` : `id:${String(paper.id || "unknown")}`;
}

export function normalizeDoi(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "")
    .replace(/^doi\s*[:：]\s*/, "")
    .replace(/[\s。；;]+$/g, "");
}

export function normalizePaperTitle(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\.pdf$/i, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .replace(/(?:等|etal)\d{4}$/i, "")
    .trim();
}

export function findDuplicatePaperGroups(papers = []) {
  const items = Array.isArray(papers) ? papers.filter((paper) => paper && paper.id) : [];
  const parents = items.map((_, index) => index);
  const rank = items.map(() => 0);
  const keyOwners = new Map();

  const find = (index) => {
    if (parents[index] !== index) parents[index] = find(parents[index]);
    return parents[index];
  };
  const union = (left, right) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot === rightRoot) return;
    if (rank[leftRoot] < rank[rightRoot]) parents[leftRoot] = rightRoot;
    else if (rank[leftRoot] > rank[rightRoot]) parents[rightRoot] = leftRoot;
    else {
      parents[rightRoot] = leftRoot;
      rank[leftRoot] += 1;
    }
  };

  items.forEach((paper, index) => {
    const doi = normalizeDoi(paper.doi);
    const title = normalizePaperTitle(paper.title);
    const keys = [];
    if (doi) keys.push(`doi:${doi}`);
    if (isDistinctivePaperTitle(title)) keys.push(`title:${title}`);
    keys.forEach((key) => {
      const owner = keyOwners.get(key);
      if (owner === undefined) keyOwners.set(key, index);
      else union(index, owner);
    });
  });

  const grouped = new Map();
  items.forEach((paper, index) => {
    const root = find(index);
    const group = grouped.get(root) || [];
    group.push(paper);
    grouped.set(root, group);
  });

  return [...grouped.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const ranked = [...group].sort((left, right) => paperIdentityQualityScore(right) - paperIdentityQualityScore(left));
      const dois = new Set(group.map((paper) => normalizeDoi(paper.doi)).filter(Boolean));
      const sameDoi = dois.size === 1 && group.every((paper) => normalizeDoi(paper.doi));
      return {
        key: sameDoi ? `doi:${[...dois][0]}` : `title:${normalizePaperTitle(ranked[0]?.title)}`,
        reason: sameDoi ? "same_doi" : "same_title",
        preferredId: ranked[0].id,
        papers: ranked,
      };
    })
    .sort((left, right) => right.papers.length - left.papers.length || String(left.key).localeCompare(String(right.key), "zh-CN"));
}

export function duplicatePaperInfoById(papers = []) {
  const result = {};
  for (const group of findDuplicatePaperGroups(papers)) {
    for (const paper of group.papers) {
      result[paper.id] = {
        count: group.papers.length,
        preferredId: group.preferredId,
        isPreferred: paper.id === group.preferredId,
        reason: group.reason,
        key: group.key,
      };
    }
  }
  return result;
}

export function paperIdentityQualityScore(paper = {}) {
  const authors = Array.isArray(paper.authorNames)
    ? paper.authorNames.filter(Boolean)
    : Array.isArray(paper.authors)
      ? paper.authors.map((item) => item?.author?.name).filter(Boolean)
      : [];
  const pageCount = Array.isArray(paper.pageTexts) ? paper.pageTexts.length : Number(paper?._count?.pageTexts || 0);
  const evidenceCount = Number(paper?._count?.evidenceLinks || paper?._count?.evidences || 0);
  let score = 0;
  if (normalizeDoi(paper.doi)) score += 18;
  if (isDistinctivePaperTitle(normalizePaperTitle(paper.title))) score += 12;
  score += Math.min(12, authors.length * 3);
  if (paper.journal) score += 8;
  if (paper.year) score += 6;
  if (paper.abstract && String(paper.abstract).trim().length >= 80) score += 10;
  if (paper.keywords) score += 4;
  if (paper.storageKey || paper.fileName) score += 5;
  if (pageCount > 0 || String(paper.extractedText || paper.pdfText || "").trim().length >= 500) score += 10;
  score += Math.min(8, Number(paper?._count?.excerpts || paper.excerpts?.length || 0) * 2);
  score += Math.min(8, evidenceCount * 2);
  score += Math.min(6, Number(paper.notes?.length || 0) * 2);
  return score;
}

function isDistinctivePaperTitle(title) {
  if (!title || title.length < 8) return false;
  return !/^(待识别文献|未命名文献|扫描文档|全文|正文|download|fulltext|untitled|document|scan\d*)$/i.test(title);
}
