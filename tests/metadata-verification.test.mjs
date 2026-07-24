import test from "node:test";
import assert from "node:assert/strict";
import {
  selectPreferredAuthorMetadata,
  shouldAcceptOpenMetadataCandidate,
  verifyMetadataCandidates,
} from "../src/lib/metadata-verification.mjs";

const crossref = {
  provider: "Crossref",
  title: "Digital Agriculture and Farmers' Income",
  authors: "Li Ming; Wang Hua",
  journal: "China Agricultural Economic Review",
  year: 2024,
  doi: "10.1000/example",
  confidence: 0.94,
  sources: {},
};

const semantic = {
  provider: "Semantic Scholar",
  title: "Digital Agriculture and Farmers' Income",
  authors: "Wang Hua; Li Ming",
  journal: "China Agricultural Economic Review",
  year: 2024,
  doi: "https://doi.org/10.1000/example",
  confidence: 0.9,
  sources: {},
};

test("metadata verification accepts independent source agreement", () => {
  const result = verifyMetadataCandidates(
    {
      title: crossref.title,
      authors: crossref.authors,
      journal: crossref.journal,
      year: 2024,
      doi: "10.1000/example",
    },
    [crossref, semantic],
    crossref,
  );
  assert.equal(result.status, "verified");
  assert.equal(result.citationReady, true);
  assert.equal(result.doi.status, "registered");
  assert.equal(result.fields.authors.status, "verified");
});

test("metadata verification exposes provider conflicts", () => {
  const result = verifyMetadataCandidates(
    { title: crossref.title, journal: "Wrong Journal", year: 2024 },
    [crossref, { ...semantic, journal: "Journal of Rural Studies" }],
    crossref,
  );
  assert.equal(result.status, "conflict");
  assert.ok(result.conflicts.includes("期刊"));
  assert.match(result.nextAction, /核对/);
});

test("a local DOI without registry evidence remains unverified", () => {
  const result = verifyMetadataCandidates({ title: "旧文献", doi: "10.9999/local-only" }, [], null);
  assert.equal(result.doi.status, "unverified");
  assert.equal(result.citationReady, false);
});

test("an exact DOI accepts a translated title but rejects a DOI conflict", () => {
  assert.equal(
    shouldAcceptOpenMetadataCandidate(
      { doi: "10.1093/wbro/lkh013", title: "农业推广：良好意图与艰难现实" },
      { doi: "10.1093/wbro/lkh013", title: "Agricultural Extension: Good Intentions and Hard Realities" },
    ),
    true,
  );
  assert.equal(
    shouldAcceptOpenMetadataCandidate(
      { doi: "10.1093/wbro/lkh013", title: "农业推广：良好意图与艰难现实" },
      { doi: "10.9999/wrong", title: "Agricultural Extension: Good Intentions and Hard Realities" },
    ),
    false,
  );
});

test("bibliographic formatting variants do not become false metadata conflicts", () => {
  const result = verifyMetadataCandidates(
    {
      title: "农业推广：良好意图与艰难现实",
      authors: "Jock R. Anderson; Gershon Feder",
      journal: "The World Bank Research Observer",
      year: 2004,
      doi: "10.1093/wbro/lkh013",
    },
    [
      {
        provider: "Crossref",
        title: "Agricultural Extension: Good Intentions and Hard Realities",
        authors: "J. R. Anderson",
        journal: "The World Bank Research Observer",
        year: 2004,
        doi: "10.1093/wbro/lkh013",
        confidence: 0.86,
        sources: {},
      },
      {
        provider: "Semantic Scholar",
        title: "Agricultural Extension: Good Intentions and Hard Realities",
        authors: "Jock R. Anderson; G. Feder",
        journal: "World Bank Research Observer",
        year: 2004,
        doi: "10.1093/WBRO/LKH013",
        confidence: 0.82,
        sources: {},
      },
    ],
    {
      title: "Agricultural Extension: Good Intentions and Hard Realities",
      authors: "Jock R. Anderson; G. Feder",
      journal: "World Bank Research Observer",
      year: 2004,
      doi: "10.1093/WBRO/LKH013",
    },
  );

  assert.equal(result.conflicts.length, 0);
  assert.equal(result.fields.authors.status, "matched");
  assert.equal(result.fields.journal.status, "verified");
  assert.equal(result.doi.status, "registered");
  assert.equal(result.citationReady, true);
});

test("different author surnames remain a blocking conflict", () => {
  const result = verifyMetadataCandidates(
    { title: crossref.title, authors: crossref.authors, year: 2024, doi: crossref.doi },
    [crossref, { ...semantic, authors: "Chen Wei; Zhao Lin" }],
    crossref,
  );

  assert.equal(result.fields.authors.status, "conflict");
});

test("an incomplete registry author list cannot overwrite a compatible complete list", () => {
  assert.equal(
    selectPreferredAuthorMetadata("J. R. Anderson", "Jock R. Anderson; Gershon Feder"),
    "Jock R. Anderson; Gershon Feder",
  );
  assert.equal(
    selectPreferredAuthorMetadata("Jock R. Anderson; G. Feder", "Jock R. Anderson; Gershon Feder"),
    "Jock R. Anderson; Gershon Feder",
  );
  assert.equal(
    selectPreferredAuthorMetadata("J. R. Anderson", "Completely Different"),
    "J. R. Anderson",
  );
});
