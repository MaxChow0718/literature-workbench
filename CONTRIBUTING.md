# Contributing

Literature Workbench is an evidence-first research tool. Contributions should
improve traceability, reading quality, metadata integrity, or workflow clarity
without inventing citations, DOI values, page numbers, or research findings.

## Development Setup

1. Install Node.js 20.9 or later.
2. Run `npm ci`.
3. Copy `.env.example` to `.env`.
4. Run `npm run db:generate` and `npm run db:init`.
5. Start the app with `npm run dev:local`.

Remote AI is optional. Keep provider keys only in `.env`.

## Pull Request Checks

Run these checks before opening a pull request:

```bash
npm test
npm run lint
npm run build
npm audit --audit-level=high
```

Add focused tests for behavior changes. Evidence, metadata, review, and export
changes should include a regression test for false positives or unsupported
output.

## Privacy And Copyright

Never commit:

- user databases, uploaded PDFs, extracted full text, or private notes;
- API keys or copied `.env` files;
- copyrighted sample papers without redistribution permission;
- absolute paths or filenames that identify a user.

Use synthetic or openly licensed fixtures. Keep fixtures minimal and document
their license.

## Academic Integrity

AI output is a candidate judgment until its source text, page, paper identity,
and human decision are recorded. A missing item in a local library is not, by
itself, an academic research gap.
