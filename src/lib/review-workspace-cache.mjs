function normalize(value, limit = 1200) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function stableHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function paperSnapshot(paper) {
  const keyInfoExtractions = Array.isArray(paper?.keyInfoExtractions)
    ? paper.keyInfoExtractions
        .map((item) => [item?.id, item?.status, item?.createdAt].map((value) => normalize(value, 120)).join(":"))
        .sort()
    : [];
  return {
    id: normalize(paper?.id, 100),
    updatedAt: normalize(paper?.updatedAt, 80),
    status: normalize(paper?.status, 40),
    readingStatus: normalize(paper?.readingStatus, 40),
    title: normalize(paper?.title, 240),
    abstract: normalize(paper?.abstract),
    journal: normalize(paper?.journal, 180),
    year: paper?.year ?? null,
    researchTopic: normalize(paper?.researchTopic, 320),
    researchObject: normalize(paper?.researchObject, 320),
    researchRegion: normalize(paper?.researchRegion, 240),
    dataSources: normalize(paper?.dataSources, 520),
    researchMethod: normalize(paper?.researchMethod, 520),
    theoreticalBases: normalize(paper?.theoreticalBases, 520),
    coreVariables: normalize(paper?.coreVariables, 520),
    researchHypotheses: normalize(paper?.researchHypotheses, 700),
    mainArguments: normalize(paper?.mainArguments),
    secondaryArguments: normalize(paper?.secondaryArguments),
    mainFindings: normalize(paper?.mainFindings),
    academicContribution: normalize(paper?.academicContribution, 900),
    researchGaps: normalize(paper?.researchGaps, 900),
    futureDirections: normalize(paper?.futureDirections, 900),
    innovations: normalize(paper?.innovations, 900),
    limitations: normalize(paper?.limitations, 900),
    counts: paper?._count ?? null,
    keyInfoExtractions,
  };
}

function claimSnapshot(claim) {
  const evidenceLinks = Array.isArray(claim?.evidenceLinks)
    ? claim.evidenceLinks
        .map((item) => `${normalize(item?.paper?.id || item?.paperId, 100)}:${normalize(item?.id, 100)}:${normalize(item?.originalText, 240)}`)
        .sort()
    : [];
  return {
    id: normalize(claim?.id, 100),
    title: normalize(claim?.title, 240),
    statement: normalize(claim?.statement, 700),
    topic: normalize(claim?.topic, 240),
    tags: normalize(claim?.tags, 320),
    evidenceLinks,
  };
}

function nodeSnapshot(node) {
  return {
    id: normalize(node?.id, 100),
    title: normalize(node?.title, 240),
    type: normalize(node?.type, 60),
    confirmedByUser: Boolean(node?.confirmedByUser),
    paperCount: Number(node?.paperCount || 0),
    evidenceCount: Number(node?.evidenceCount || 0),
  };
}

/**
 * Bind a generated review to the exact library state that produced it.
 * A saved draft may be edited without changing this fingerprint, but changes
 * to papers, confirmations, evidence links or network nodes invalidate it.
 * @param {{papers?: any[], selectedIds?: string[], topic?: string, claims?: any[], nodes?: any[]}} input
 */
export function buildReviewWorkspaceFingerprint({ papers = [], selectedIds = [], topic = "", claims = [], nodes = [] } = {}) {
  const requestedIds = Array.from(new Set(selectedIds.map((id) => normalize(id, 100)).filter(Boolean))).sort();
  const requestedSet = new Set(requestedIds);
  const scopedPapers = (requestedIds.length ? papers.filter((paper) => requestedSet.has(normalize(paper?.id, 100))) : papers)
    .map(paperSnapshot)
    .sort((left, right) => left.id.localeCompare(right.id));
  const scopedPaperIds = new Set(scopedPapers.map((paper) => paper.id));
  const scopedClaims = claims
    .filter((claim) => {
      if (!requestedIds.length) return true;
      return (claim?.evidenceLinks || []).some((item) => scopedPaperIds.has(normalize(item?.paper?.id || item?.paperId, 100)));
    })
    .map(claimSnapshot)
    .sort((left, right) => left.id.localeCompare(right.id));
  const scopedNodes = nodes
    .map(nodeSnapshot)
    .sort((left, right) => left.id.localeCompare(right.id));
  const payload = JSON.stringify({
    version: 3,
    topic: normalize(topic, 320),
    requestedIds,
    papers: scopedPapers,
    claims: scopedClaims,
    nodes: scopedNodes,
  });
  return `review-v3-${stableHash(payload)}`;
}
