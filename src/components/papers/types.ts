export type AuthorLink = {
  author: { name: string };
};

export type TagLink = {
  tag: { name: string; color: string };
};

export type Paper = {
  id: string;
  title: string;
  abstract?: string | null;
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  publisher?: string | null;
  url?: string | null;
  keywords?: string | null;
  sourceType?: string | null;
  sourceUrl?: string | null;
  openAccessUrl?: string | null;
  externalDatabaseUrl?: string | null;
  databaseUrl?: string | null;
  language?: string | null;
  status: string;
  readingStatus?: string | null;
  isFavorite: boolean;
  isCore: boolean;
  researchArea?: string | null;
  researchMethod?: string | null;
  researchRegion?: string | null;
  fileName?: string | null;
  storageKey?: string | null;
  pdfText?: string | null;
  extractedText?: string | null;
  pageTexts?: PaperPageText[];
  ocrStatus?: string | null;
  researchTopic?: string | null;
  researchObject?: string | null;
  dataSources?: string | null;
  theoreticalBases?: string | null;
  coreVariables?: string | null;
  researchHypotheses?: string | null;
  mainArguments?: string | null;
  secondaryArguments?: string | null;
  mainFindings?: string | null;
  academicContribution?: string | null;
  researchGaps?: string | null;
  futureDirections?: string | null;
  innovations?: string | null;
  limitations?: string | null;
  quotableStatements?: string | null;
  relevanceToUser?: string | null;
  createdAt: string;
  updatedAt: string;
  authorNames?: string[];
  tagNames?: string[];
  authors?: AuthorLink[];
  tags?: TagLink[];
  folder?: { id: string; name: string } | null;
  notes?: Note[];
  excerpts?: Excerpt[];
  translations?: Translation[];
  rewrites?: Rewrite[];
  keyInfoExtractions?: KeyInfoExtraction[];
  knowledgeNodes?: { node: KnowledgeNode }[];
  _count?: {
    pageTexts?: number;
    excerpts?: number;
    evidenceLinks?: number;
    evidences?: number;
    knowledgeNodes?: number;
  };
};

export type PaperPageText = {
  pageNumber: number;
  content: string;
};

export type Note = {
  id: string;
  title?: string | null;
  content: string;
  pageNumber?: number | null;
  noteType: string;
  createdAt: string;
};

export type Excerpt = {
  id: string;
  content: string;
  pageNumber?: number | null;
  sourceSection?: string | null;
  comment?: string | null;
  tagText?: string | null;
  writingUse?: string | null;
  isKeySentence: boolean;
  createdAt: string;
};

export type Translation = {
  id: string;
  sourceText: string;
  translatedText: string;
  glossaryApplied?: string | null;
  createdAt: string;
};

export type Rewrite = {
  id: string;
  sourceText: string;
  rewrittenText: string;
  mode: string;
  sourceCitation?: string | null;
  reason?: string | null;
  reviewStatus?: string | null;
  createdAt: string;
};

export type KeyInfoExtraction = {
  id: string;
  resultJson: string;
  status: string;
  aiGenerated: boolean;
  createdAt: string;
};

export type KnowledgeNode = {
  id: string;
  title: string;
  type: string;
  status: string;
  evidenceCount: number;
  paperCount: number;
  aiSuggested?: boolean;
  confirmedByUser?: boolean;
};

export type Folder = {
  id: string;
  name: string;
  color: string;
  _count?: { papers: number };
};

export type Tag = {
  id: string;
  name: string;
  color: string;
  _count?: { papers: number };
};
