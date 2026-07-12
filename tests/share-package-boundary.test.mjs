import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertShareChild,
  validatePackageName,
  validatePreferredPort,
} from "../scripts/share-package-boundaries.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("share package boundary validation rejects traversal without touching the filesystem", () => {
  const shareRoot = path.join(projectRoot, "share");
  assert.throws(() => validatePackageName(".."), /Package name may contain only/);
  assert.throws(() => validatePackageName("nested/package"), /Package name may contain only/);
  assert.throws(() => assertShareChild(shareRoot, shareRoot), /Refusing unsafe share target/);
  assert.throws(() => assertShareChild(shareRoot, projectRoot), /Refusing unsafe share target/);
  assert.equal(assertShareChild(shareRoot, path.join(shareRoot, "Safe-Package")), path.join(shareRoot, "Safe-Package"));
});

test("share package rejects command-like port input through a pure validator", () => {
  assert.throws(() => validatePreferredPort("3000;Remove-Item"), /Preferred port must be an integer/);
});

test("share package caps the preferred port so its fallback range cannot overflow", () => {
  assert.equal(validatePreferredPort("65525"), 65525);
  assert.throws(() => validatePreferredPort("65526"), /between 1 and 65525/);
  assert.throws(() => validatePreferredPort("65535"), /between 1 and 65525/);
});

test("share audit defaults to the standard package path and never the project root", async () => {
  const source = await import("node:fs/promises").then(({ readFile }) =>
    readFile(path.join(projectRoot, "scripts", "audit-share-package.mjs"), "utf8"),
  );
  assert.match(source, /LiteratureWorkbench-FriendTrial/);
  assert.match(source, /packageRoot === path\.resolve\(shareRoot\)/);
});

test("generated stop script verifies process identity before stopping a stale PID", async () => {
  const source = await import("node:fs/promises").then(({ readFile }) =>
    readFile(path.join(projectRoot, "scripts", "create-share-package.mjs"), "utf8"),
  );
  assert.match(source, /StartedAtUtc/);
  assert.match(source, /Get-CimInstance Win32_Process/);
  assert.match(source, /actualNode\.Equals\(\$ExpectedNode/);
  assert.match(source, /commandLine\.IndexOf\(\$ExpectedServer/);
  assert.match(source, /if \(-not \(\$nodeMatches -and \$serverMatches -and \$startMatches\)\)/);
});
