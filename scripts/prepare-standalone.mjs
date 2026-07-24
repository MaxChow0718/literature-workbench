import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { containsStandaloneIdentityPath, sanitizeStandaloneServerSource } from "./standalone-safety.mjs";

const { loadEnvConfig } = nextEnv;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standaloneRoot = path.join(projectRoot, ".next", "standalone");
const standaloneStatic = path.join(standaloneRoot, ".next", "static");

assertInsideProject(standaloneRoot);
await stat(path.join(standaloneRoot, "server.js"));

for (const entry of await readdir(standaloneRoot, { withFileTypes: true })) {
  if (entry.isFile() && (entry.name === ".env" || entry.name.startsWith(".env."))) {
    await rmInsideStandalone(path.join(standaloneRoot, entry.name));
  }
}
await rmInsideStandalone(path.join(standaloneRoot, "storage"), { recursive: true });

// Next.js intentionally omits these from standalone output; copy them as documented.
// https://nextjs.org/docs/app/api-reference/config/next-config-js/output#automatically-copying-traced-files
await rmInsideStandalone(standaloneStatic, { recursive: true });
await mkdir(path.dirname(standaloneStatic), { recursive: true });
await cp(path.join(projectRoot, ".next", "static"), standaloneStatic, { recursive: true, force: true });

const publicSource = path.join(projectRoot, "public");
if (await exists(publicSource)) {
  const publicTarget = path.join(standaloneRoot, "public");
  await rmInsideStandalone(publicTarget, { recursive: true });
  await cp(publicSource, publicTarget, { recursive: true, force: true });
}

const standaloneServer = path.join(standaloneRoot, "server.js");
const serverSource = await readFile(standaloneServer, "utf8");
const sanitizedServer = sanitizeStandaloneServerSource(serverSource, projectRoot);
if (sanitizedServer.content !== serverSource) {
  await writeFile(standaloneServer, sanitizedServer.content, "utf8");
}

const files = await walkFiles(standaloneRoot);
const forbidden = files.filter((file) => isForbiddenDeploymentFile(path.relative(standaloneRoot, file).replaceAll("\\", "/")));
if (forbidden.length) {
  throw new Error(`Standalone bundle still contains protected files: ${forbidden.map((file) => path.relative(standaloneRoot, file)).join(", ")}`);
}

const envKeys = await readSensitiveEnvKeys(projectRoot);
loadEnvConfig(projectRoot, false);
const secrets = envKeys
  .map((key) => ({ key, value: process.env[key] }))
  .filter((item) => item.value && item.value.length >= 8 && !/replace-with|example|changeme|your[-_]/i.test(item.value));
const textFiles = files.filter(isTextDeploymentFile);
const leaked = [];
const identityLeaks = [];
for (const file of textFiles) {
  const content = await readFile(file);
  if (containsStandaloneIdentityPath(content.toString("utf8"), projectRoot)) {
    identityLeaks.push(path.relative(standaloneRoot, file));
  }
  for (const secret of secrets) {
    if (content.includes(Buffer.from(secret.value))) leaked.push({ key: secret.key, file: path.relative(standaloneRoot, file) });
  }
}
if (identityLeaks.length) {
  throw new Error(`Standalone bundle contains local project paths: ${identityLeaks.join(", ")}`);
}
if (leaked.length) {
  throw new Error(`Standalone bundle contains runtime secret values: ${leaked.map((item) => `${item.key}@${item.file}`).join(", ")}`);
}

console.log(
  JSON.stringify(
    {
      standaloneRoot,
      files: files.length,
      staticFiles: (await walkFiles(standaloneStatic)).length,
      protectedFiles: 0,
      embeddedRuntimeSecrets: 0,
      embeddedLocalIdentityPaths: 0,
      sanitizedServerPaths: sanitizedServer.replacements,
    },
    null,
    2,
  ),
);

function assertInsideProject(target) {
  const resolved = path.resolve(target);
  if (resolved !== projectRoot && !resolved.startsWith(projectRoot + path.sep)) throw new Error(`Refusing to operate outside project: ${resolved}`);
}

async function rmInsideStandalone(target, options = {}) {
  const resolved = path.resolve(target);
  if (resolved === standaloneRoot || !resolved.startsWith(standaloneRoot + path.sep)) throw new Error(`Refusing unsafe standalone cleanup: ${resolved}`);
  await rm(resolved, { force: true, ...options });
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function walkFiles(root) {
  if (!(await exists(root))) return [];
  const files = [];
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile()) files.push(fullPath);
    }
  }
  return files;
}

function isForbiddenDeploymentFile(relativePath) {
  const lower = relativePath.toLowerCase();
  const name = path.posix.basename(lower);
  if (lower.startsWith("storage/pdfs/")) return true;
  if (name === ".env" || name.startsWith(".env.")) return true;
  if (/\.(?:pem|key|p12|pfx)$/.test(name)) return true;
  if (/\.(?:db|sqlite|sqlite3)(?:-(?:wal|shm|journal))?$/.test(name)) return true;
  return false;
}

function isTextDeploymentFile(file) {
  return /\.(?:js|mjs|cjs|json|html|css|map|txt|md|xml|prisma|yml|yaml)$/i.test(file);
}

async function readSensitiveEnvKeys(root) {
  const keys = new Set();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isFile() || !(entry.name === ".env" || entry.name.startsWith(".env."))) continue;
    const content = await readFile(path.join(root, entry.name), "utf8");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      if (match && /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH)/i.test(match[1])) keys.add(match[1]);
    }
  }
  return [...keys];
}
