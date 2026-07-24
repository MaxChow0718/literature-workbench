const DEFAULT_MAX_CONTEXT_CHARS = 28_000;

export function compactReviewText(value, maxChars = 180) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`;
}

export function buildReviewAiContext(input = {}, options = {}) {
  const maxChars = Math.max(12_000, Number(options.maxChars || DEFAULT_MAX_CONTEXT_CHARS));
  const sourceCards = Array.isArray(input.cards) ? input.cards : [];
  const sourceClusters = Array.isArray(input.clusters) ? input.clusters : [];
  const localPackage = input.localPackage || {};
  const selectedCards = selectDiverseCards(sourceCards, sourceClusters, 12);

  const context = {
    contextVersion: "review-ai-context-v2",
    corpus: {
      paperCount: sourceCards.length,
      representedPaperCount: selectedCards.length,
      clusterCount: sourceClusters.length,
      note: "Representative evidence capsules are used to keep the model request auditable and complete.",
    },
    clusters: sourceClusters.slice(0, 5).map(compactThemeCluster),
    cards: selectedCards.map(compactPaperCard),
    localDraft: compactLocalDraft(localPackage),
  };

  while (serializedLength(context) > maxChars && context.cards.length > 6) {
    context.cards.pop();
    context.corpus.representedPaperCount = context.cards.length;
  }
  if (serializedLength(context) > maxChars) {
    context.localDraft.crossPaper = {
      summary: context.localDraft.crossPaper.summary,
      consensus: context.localDraft.crossPaper.consensus.slice(0, 1),
      disputes: context.localDraft.crossPaper.disputes.slice(0, 1),
      boundaries: context.localDraft.crossPaper.boundaries.slice(0, 1),
      gaps: context.localDraft.crossPaper.gaps.slice(0, 1),
    };
  }
  if (serializedLength(context) > maxChars) {
    context.localDraft.researchGaps = context.localDraft.researchGaps.slice(0, 1);
    context.localDraft.writingDirections = context.localDraft.writingDirections.slice(0, 1);
    context.clusters = context.clusters.slice(0, 3);
  }
  while (serializedLength(context) > maxChars && context.cards.length > 3) {
    context.cards.pop();
    context.corpus.representedPaperCount = context.cards.length;
  }

  return context;
}

function selectDiverseCards(cards, clusters, limit) {
  const ranked = cards
    .slice()
    .sort((left, right) => Number(right.evidenceCount || 0) - Number(left.evidenceCount || 0) || Number(right.score || 0) - Number(left.score || 0));
  const byId = new Map(ranked.map((card) => [card.id, card]));
  const selected = [];
  const seen = new Set();
  const add = (card) => {
    if (!card?.id || seen.has(card.id) || selected.length >= limit) return;
    seen.add(card.id);
    selected.push(card);
  };

  for (const cluster of clusters.slice(0, 8)) {
    const representative = (Array.isArray(cluster?.papers) ? cluster.papers : [])
      .map((paper) => byId.get(paper?.id) || paper)
      .filter(Boolean)
      .sort((left, right) => Number(right.evidenceCount || 0) - Number(left.evidenceCount || 0) || Number(right.score || 0) - Number(left.score || 0))[0];
    add(representative);
  }
  for (const card of ranked) add(card);
  return selected;
}

function compactPaperCard(card) {
  return {
    id: compactReviewText(card.id, 64),
    title: compactReviewText(card.title, 160),
    authors: compactReviewText(card.authors, 80),
    year: compactReviewText(card.year, 12),
    journal: compactReviewText(card.journal, 80),
    topic: compactReviewText(card.topic, 100),
    theory: compactReviewText(card.theory, 120),
    method: compactReviewText(card.method, 140),
    data: compactReviewText(card.data, 120),
    variables: compactReviewText(card.variables, 120),
    hypothesis: compactReviewText(card.hypothesis, 160),
    finding: compactReviewText(card.finding, 220),
    contribution: compactReviewText(card.contribution, 180),
    limitation: compactReviewText(card.limitation, 160),
    explicitGap: compactReviewText(card.explicitGap, 160),
    future: compactReviewText(card.future, 140),
    evidenceCount: Number(card.evidenceCount || 0),
    qualityScore: Number(card.score || 0),
    reviewed: Boolean(card.reviewed),
    evidenceSnippets: (Array.isArray(card.evidenceCandidates) ? card.evidenceCandidates : []).slice(0, 1).map((candidate) => ({
      text: compactReviewText(candidate.text, 280),
      explanation: compactReviewText(candidate.explanation, 120),
      writingUse: compactReviewText(candidate.writingUse, 48),
      pageNumber: candidate.pageNumber ?? null,
    })),
  };
}

function compactThemeCluster(cluster) {
  return {
    label: compactReviewText(cluster.label, 120),
    paperCount: Array.isArray(cluster.papers) ? cluster.papers.length : Number(cluster.paperCount || 0),
    evidenceCount: Number(cluster.evidenceCount || 0),
    theories: compactList(cluster.theories, 2, 80),
    methods: compactList(cluster.methods, 2, 90),
    dataSources: compactList(cluster.dataSources, 2, 90),
    findings: compactList(cluster.findings, 1, 150),
    gaps: compactList(cluster.gaps, 1, 150),
    representativePapers: (Array.isArray(cluster.papers) ? cluster.papers : []).slice(0, 3).map((paper) => ({
      title: compactReviewText(paper.title, 120),
      year: compactReviewText(paper.year, 12),
    })),
  };
}

function compactLocalDraft(localPackage) {
  const analysis = localPackage.crossPaperAnalysis || {};
  return {
    thesis: compactObject(localPackage.thesis, {
      title: 160,
      centralArgument: 320,
      contributionAngle: 240,
      boundary: 220,
    }),
    researchGaps: (Array.isArray(localPackage.researchGaps) ? localPackage.researchGaps : []).slice(0, 2).map((gap) =>
      compactObject(gap, {
        title: 150,
        whyGap: 260,
        whyTopJournal: 220,
        suggestedQuestion: 220,
        feasibleDesign: 240,
        dataAndMethod: 220,
        risk: 160,
        evidenceSummary: 180,
        writableParagraph: 220,
        writability: 100,
        verificationAction: 160,
      }),
    ),
    writingDirections: (Array.isArray(localPackage.writingDirections) ? localPackage.writingDirections : []).slice(0, 2).map((direction) =>
      compactObject(direction, {
        title: 150,
        pitch: 220,
        targetStyle: 80,
        coreMechanism: 180,
        empiricalPath: 200,
        novelty: 180,
        warning: 140,
      }),
    ),
    warnings: compactList(localPackage.qualityWarnings, 4, 180),
    crossPaper: {
      summary: compactObject(analysis.summary, {
        statement: 240,
      }),
      consensus: compactAnalysisItems(analysis.consensus, 2),
      disputes: compactAnalysisItems(analysis.disputes, 2),
      boundaries: compactAnalysisItems(analysis.boundaries, 2),
      gaps: (Array.isArray(analysis.gaps) ? analysis.gaps : []).slice(0, 2).map((gap) =>
        compactObject(gap, {
          title: 150,
          type: 40,
          status: 60,
          whyCandidate: 240,
          suggestedQuestion: 220,
          contributionRoute: 180,
          evidenceBasis: 140,
          missingEvidence: 180,
        }),
      ),
    },
  };
}

function compactAnalysisItems(items, limit) {
  return (Array.isArray(items) ? items : []).slice(0, limit).map((item) => ({
    title: compactReviewText(item.title, 150),
    topic: compactReviewText(item.topic, 100),
    kind: compactReviewText(item.kind, 40),
    status: compactReviewText(item.status, 60),
    paperCount: Number(item.paperCount || 0),
    evidenceCount: Number(item.evidenceCount || 0),
    judgment: compactReviewText(item.judgment, 240),
    evidenceBoundary: compactReviewText(item.evidenceBoundary, 180),
    conflictAxes: compactList(item.conflictAxes, 3, 70),
    statements: compactList(item.statements, 2, 180),
    trace: compactObject(item.trace, {}),
  }));
}

function compactList(values, maxItems, maxChars) {
  return (Array.isArray(values) ? values : [])
    .map((value) => compactReviewText(value, maxChars))
    .filter(Boolean)
    .slice(0, maxItems);
}

function compactObject(value, textLimits) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (Array.isArray(entry)) {
      result[key] = compactList(entry, 3, 120);
    } else if (typeof entry === "string") {
      const limit = Object.prototype.hasOwnProperty.call(textLimits, key) ? textLimits[key] : 120;
      result[key] = compactReviewText(entry, limit);
    } else if (typeof entry === "number" || typeof entry === "boolean" || entry === null) {
      result[key] = entry;
    }
  }
  return result;
}

function serializedLength(value) {
  return JSON.stringify(value).length;
}
