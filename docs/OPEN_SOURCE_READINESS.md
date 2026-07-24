# Open Source Readiness

This document defines the conditions for publishing Literature Workbench on
GitHub. Passing the software tests alone is not enough: a public repository
must also protect user data, respect document copyright, and describe the
limits of AI-generated academic judgments.

## Current Position

- Apache-2.0 has been selected and the repository now contains `LICENSE` and
  `NOTICE`.
- The source version is `0.1.0-alpha`, a research preview rather than a stable
  release.
- Application code can be published only after the remaining release gates
  pass.
- Local PDF files, SQLite databases, logs, exports, and `.env` files are
  excluded by `.gitignore`.
- Evidence outputs preserve claim, source text, paper, and page-level trace
  where available.
- Model, skill, workflow, prompt, token, duration, success, correction, and
  cost fields are recorded for new AI tasks.
- No repository, tag, release, or public push is authorized by this document.

## Non-Negotiable Release Gates

1. `npm test`, lint, production build, and smoke checks pass.
2. `npm audit --audit-level=high` reports no high-severity vulnerability.
3. A clean checkout starts with an empty SQLite database.
4. No real API key, PDF, SQLite database, extracted full text, or personal path
   exists in tracked files or Git history.
5. The share package starts on another Windows account without relying on the
   maintainer's local paths.
6. AI features clearly distinguish original evidence, model judgment, Chinese
   explanation, and suggested writing location.
7. Research gaps are labeled as candidates unless supported by explicit
   disagreement or boundary evidence from multiple papers.

## License Decision

The project uses **Apache-2.0** to support broad academic and institutional
adoption, including commercial reuse, with patent protection and attribution.
Changing the license is a separate maintainer decision and must not happen as
part of routine release preparation.

## Verified Candidate Status

The current working tree has passed unit tests, data audits, lint, TypeScript,
production build, dependency audit, standalone runtime scanning, and local
smoke checks. It is still blocked from public release until all of the
following are completed against one frozen source revision:

1. Build and inspect a clean source archive.
2. Verify the launcher and first-run empty-library experience on another
   Windows account or machine.
3. Create and verify a private backup and restore point.
4. Run an independent review of the exact frozen candidate.
5. Receive explicit approval for the GitHub owner, repository name, public
   visibility, and one-time initial push.

## Public Repository Checklist

- [x] Add the selected `LICENSE`.
- [x] Add `NOTICE` and an alpha-version changelog.
- Create a clean release branch from the audited source state.
- Run the release gate from a clean checkout.
- Publish only synthetic or openly licensed examples.
- Enable GitHub secret scanning and Dependabot.
- Require CI checks before merging.
- Document AI provider data handling and approximate task cost.
- Mark OCR, metadata lookup, and AI judgments with confidence and provenance.

## Scope Of Claims

The project should be described as a research workflow assistant, not an
autonomous author or a guarantee of publication. It can organize evidence,
surface candidate disagreements and boundaries, and draft constrained review
material. Final interpretation, citation verification, and manuscript claims
remain the researcher's responsibility.
