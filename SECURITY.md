# Security Policy

## Supported Version

Security fixes currently target the latest commit on the default branch. The
project has not published a stable release yet.

## Reporting A Vulnerability

Do not open a public issue for a vulnerability that could expose local papers,
database records, account information, or AI provider credentials. Report it
privately to the repository maintainer and include:

- affected version or commit;
- steps to reproduce;
- expected and observed behavior;
- potential impact;
- a minimal proof of concept without personal data.

## Local Data Boundary

Literature Workbench is local-first. The following files must never be
committed or attached to public issues:

- `.env` and API keys;
- `prisma/*.db`;
- `storage/` and uploaded PDF files;
- exports containing private notes or copyrighted full text;
- local logs that may contain filenames, prompts, or extracted text.

AI requests may send selected text to the configured provider. Users should
review the provider's data policy before enabling a remote model.

## Release Gate

Before publishing a release, maintainers must run:

```bash
npm ci
npm run db:generate
npm test
npm run lint
npm run build
npm audit --audit-level=high
npm run quality:audit-research-pipeline
```

The release package must be tested with an empty database and no `.env` file
from a maintainer machine.
