import assert from "node:assert/strict";
import test from "node:test";
import {
  containsStandaloneIdentityPath,
  sanitizeStandaloneText,
} from "../scripts/standalone-safety.mjs";

test("standalone server config removes the build machine project path", () => {
  const projectRoot = "C:\\Users\\researcher\\Documents\\literature-workbench";
  const serializedRoot = JSON.stringify(projectRoot);
  const source =
    `const nextConfig = {"outputFileTracingRoot":${serializedRoot},` +
    `"turbopack":{"root":${serializedRoot}}};`;

  const result = sanitizeStandaloneText(source, projectRoot);

  assert.equal(result.replacements, 2);
  assert.equal(containsStandaloneIdentityPath(result.content, projectRoot), false);
  assert.match(result.content, /"outputFileTracingRoot":"\."/);
  assert.match(result.content, /"root":"\."/);
});

test("standalone sanitization handles project-root prefixes inside generated paths", () => {
  const projectRoot = "C:\\Users\\researcher\\Documents\\literature-workbench";
  const source =
    `"sourceFilePath":${JSON.stringify(`${projectRoot}\\prisma\\schema.prisma`)}`;

  const result = sanitizeStandaloneText(source, projectRoot);

  assert.equal(result.replacements, 1);
  assert.equal(result.content, '"sourceFilePath":".\\\\prisma\\\\schema.prisma"');
  assert.equal(containsStandaloneIdentityPath(result.content, projectRoot), false);
});

test("standalone path scan detects escaped and forward-slash build paths", () => {
  const projectRoot = "C:\\Users\\researcher\\Documents\\literature-workbench";

  assert.equal(
    containsStandaloneIdentityPath(`root=${JSON.stringify(projectRoot)}`, projectRoot),
    true,
  );
  assert.equal(
    containsStandaloneIdentityPath(
      "root=C:/Users/researcher/Documents/literature-workbench",
      projectRoot,
    ),
    true,
  );
});
