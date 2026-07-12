import { readFile, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shareRoot = path.join(projectRoot, "share");
const packageRoot = path.resolve(process.argv[2] || path.join(shareRoot, "LiteratureWorkbench-FriendTrial"));
if (packageRoot === path.resolve(shareRoot) || !packageRoot.startsWith(path.resolve(shareRoot) + path.sep)) {
  throw new Error("Pass a package directory located under the project share directory");
}

const files = await walkFiles(packageRoot);
const relativeFiles = files.map((file) => path.relative(packageRoot, file).replaceAll("\\", "/"));
const required = [
  "server.js",
  "package.json",
  ".env",
  "prisma/dev.db",
  "prisma/schema.prisma",
  "scripts/ocr-title-worker.mjs",
  "scripts/start-share.ps1",
  "scripts/stop-share.ps1",
  "scripts/install-share.ps1",
  "scripts/configure-deepseek.ps1",
  "node/node.exe",
  "tessdata/eng.traineddata",
  "tessdata/chi_sim.traineddata",
  "一键启动.bat",
  "安装并启动.bat",
  "使用说明-发给朋友.md",
];
for (const relative of required) {
  if (!relativeFiles.includes(relative)) throw new Error(`Share package is missing required file: ${relative}`);
}
if (!relativeFiles.some((relative) => relative.startsWith(".next/static/") && /\.(?:js|css)$/i.test(relative))) {
  throw new Error("Share package has no browser JavaScript/CSS assets");
}

const userPdfs = relativeFiles.filter((relative) => relative.toLowerCase().endsWith(".pdf"));
if (userPdfs.length) throw new Error(`Share package contains ${userPdfs.length} PDF files: ${userPdfs.join(", ")}`);
const certificates = relativeFiles.filter((relative) => /\.(?:pem|key|p12|pfx)$/i.test(relative));
if (certificates.length) throw new Error(`Share package contains certificate/private-key files: ${certificates.join(", ")}`);
const databaseFiles = relativeFiles.filter((relative) => /\.(?:db|sqlite|sqlite3)(?:-(?:journal|wal|shm))?$/i.test(relative));
if (databaseFiles.length !== 1 || databaseFiles[0] !== "prisma/dev.db") {
  throw new Error(`Share package must contain only the clean prisma/dev.db database: ${databaseFiles.join(", ")}`);
}
const envFiles = relativeFiles.filter((relative) => {
  const name = path.posix.basename(relative).toLowerCase();
  return name === ".env" || name.startsWith(".env.");
});
if (envFiles.length !== 1 || envFiles[0] !== ".env") {
  throw new Error(`Share package must contain only the root mock .env file: ${envFiles.join(", ")}`);
}

const packageEnvPath = path.join(packageRoot, ".env");
const packageEnv = await readFile(packageEnvPath, "utf8");
if (!/AI_SERVICE_PROVIDER\s*=\s*["']?mock["']?/i.test(packageEnv)) throw new Error("Share package must default to mock AI mode");
for (const [key, value] of parseEnv(packageEnv)) {
  if (!/(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH)/i.test(key)) continue;
  if (!value) continue;
  if (key === "AUTH_SECRET" && value === "friend-trial-local-secret-change-me") continue;
  throw new Error(`Share package contains a non-empty credential field: ${key}`);
}

const sourceEnvPath = path.join(projectRoot, ".env");
const sourceEnv = await readFile(sourceEnvPath, "utf8");
const runtimeSecrets = [...parseEnv(sourceEnv)]
  .filter(([key, value]) => /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH)/i.test(key) && value.length >= 8)
  .map(([key, value]) => ({ key, value }));
const leaked = [];
for (const file of files) {
  const content = await readFile(file);
  for (const secret of runtimeSecrets) {
    if (content.includes(Buffer.from(secret.value))) leaked.push({ key: secret.key, file: path.relative(packageRoot, file) });
  }
}
if (leaked.length) throw new Error(`Share package contains local runtime secrets: ${leaked.map((item) => `${item.key}@${item.file}`).join(", ")}`);

const username = process.env.USERNAME || path.basename(homedir());
const identityNeedles = [...new Set([
  ...pathVariants(projectRoot),
  ...pathVariants(homedir()),
  username,
])]
  .flatMap((value) => [value, value.toLowerCase(), value.toUpperCase()])
  .filter((value, index, values) => value && value.length >= 3 && values.indexOf(value) === index);
const identityLeaks = [];
for (const file of files) {
  const content = await readFile(file);
  for (const needle of identityNeedles) {
    const utf8Match = content.includes(Buffer.from(needle, "utf8"));
    const utf16Match = content.includes(Buffer.from(needle, "utf16le"));
    if (utf8Match || utf16Match) {
      identityLeaks.push({ identity: needle, file: path.relative(packageRoot, file) });
      break;
    }
  }
}
if (identityLeaks.length) {
  throw new Error(`Share package contains local path identity: ${identityLeaks.map((item) => item.file).join(", ")}`);
}

const database = new DatabaseSync(path.join(packageRoot, "prisma", "dev.db"), { readOnly: true });
const integrity = database.prepare("PRAGMA integrity_check").get().integrity_check;
const businessTables = database
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations' ORDER BY name")
  .all()
  .map((row) => String(row.name));
const tableCounts = Object.fromEntries(
  businessTables.map((table) => [
    table,
    Number(database.prepare(`SELECT COUNT(*) AS count FROM "${table.replaceAll('"', '""')}"`).get().count),
  ]),
);
database.close();
const nonEmptyTables = Object.entries(tableCounts).filter(([, count]) => count !== 0);
if (integrity !== "ok" || nonEmptyTables.length) {
  throw new Error(`Share database is not clean: integrity=${integrity}, nonEmpty=${JSON.stringify(nonEmptyTables)}`);
}

console.log(
  JSON.stringify(
    {
      packageRoot,
      files: files.length,
      staticAssets: relativeFiles.filter((relative) => relative.startsWith(".next/static/") && /\.(?:js|css)$/i.test(relative)).length,
      userPdfs: 0,
      embeddedRuntimeSecrets: 0,
      embeddedLocalIdentity: 0,
      database: { integrity, tablesChecked: businessTables.length, nonEmptyTables: 0 },
      ocrWorker: true,
    },
    null,
    2,
  ),
);

async function walkFiles(root) {
  await stat(root);
  const files = [];
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Share package contains a symbolic link or junction: ${path.relative(root, fullPath)}`);
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile()) files.push(fullPath);
      else throw new Error(`Share package contains an unsupported filesystem entry: ${path.relative(root, fullPath)}`);
    }
  }
  return files;
}

function parseEnv(content) {
  const entries = [];
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted ?? "");
    entries.push([match[1], value]);
  }
  return entries;
}

function pathVariants(value) {
  const raw = path.resolve(value);
  const forward = raw.replaceAll("\\", "/");
  return [raw, raw.replaceAll("\\", "\\\\"), forward, encodeURI(forward)];
}
