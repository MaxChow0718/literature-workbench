import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { assertShareChild, validatePackageName, validatePreferredPort } from "./share-package-boundaries.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const packageName = validatePackageName(process.argv[2] || "LiteratureWorkbench-FriendTrial");
const preferredPort = validatePreferredPort(process.argv[3] || "3000");
const shareDir = path.resolve(root, "share");
const finalPackageRoot = assertShareChild(shareDir, path.resolve(shareDir, packageName));
const zipPath = assertShareChild(shareDir, path.resolve(shareDir, `${packageName}.zip`));
const stagingRoot = assertShareChild(shareDir, path.resolve(shareDir, `.build-${process.pid}-${Date.now()}`));
const packageRoot = assertShareChild(shareDir, path.resolve(stagingRoot, packageName));
const standaloneDir = path.join(root, ".next", "standalone");
const popplerBinDir = findCommandDir("pdftoppm");

function info(message) {
  console.log(`[Share Package] ${message}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: false,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}`);
  }
}

function copyDir(source, target, filter = () => true) {
  cpSync(source, target, {
    recursive: true,
    force: true,
    dereference: true,
    filter,
  });
}

function standaloneFilter(source) {
  const relative = path.relative(standaloneDir, source);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts[0] === "storage") return false;
  const base = path.basename(source);
  if (base === ".env" || base.startsWith(".env.")) return false;
  if (/\.db(?:-(?:journal|wal|shm))?$/i.test(base)) return false;
  if (/\.(?:pem|key|p12|pfx)$/i.test(base)) return false;
  if (/\.tmp/i.test(base)) return false;
  return true;
}

function writeUtf8Bom(filePath, content) {
  writeFileSync(filePath, `\uFEFF${content}`, "utf8");
}

function findCommandDir(command) {
  const result = spawnSync("where.exe", [command], {
    encoding: "utf8",
    shell: false,
  });
  if (result.status !== 0 || !result.stdout) return "";
  const first = result.stdout
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean);
  return first ? path.dirname(first) : "";
}

function nodeModulePath(baseDir, packageName) {
  if (packageName.startsWith("@")) {
    const [scope, name] = packageName.split("/");
    return path.join(baseDir, "node_modules", scope, name);
  }
  return path.join(baseDir, "node_modules", packageName);
}

function copyNodePackageWithDeps(packageName, copied = new Set()) {
  if (copied.has(packageName)) return;
  copied.add(packageName);
  const source = nodeModulePath(root, packageName);
  const target = nodeModulePath(packageRoot, packageName);
  const packageJson = path.join(source, "package.json");
  if (!existsSync(packageJson)) {
    info(`Skipping missing package: ${packageName}`);
    return;
  }
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true, force: true, dereference: true });
  const metadata = JSON.parse(readFileSync(packageJson, "utf8"));
  for (const dependency of Object.keys(metadata.dependencies ?? {})) {
    copyNodePackageWithDeps(dependency, copied);
  }
}

function walkFilesSync(directory) {
  if (!existsSync(directory)) return [];
  const files = [];
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile()) files.push(fullPath);
    }
  }
  return files;
}

function isSanitizableTextFile(file) {
  return /\.(?:js|mjs|cjs|json|html|css|map|txt|md|xml|prisma|ps1|cmd|bat|yml|yaml)$/i.test(file);
}

function identityVariants(value) {
  const raw = path.resolve(value);
  const forward = raw.replaceAll("\\", "/");
  return [...new Set([raw, raw.replaceAll("\\", "\\\\"), forward, encodeURI(forward)])].sort(
    (left, right) => right.length - left.length,
  );
}

function sanitizeBuildMetadata(directory) {
  const replacements = [
    ...identityVariants(root).map((needle) => [needle, "."]),
    ...identityVariants(homedir()).map((needle) => [needle, "."]),
  ];
  let changed = 0;
  for (const file of walkFilesSync(directory).filter(isSanitizableTextFile)) {
    let content = readFileSync(file, "utf8");
    const original = content;
    for (const [needle, replacement] of replacements) content = content.replaceAll(needle, replacement);
    if (content !== original) {
      writeFileSync(file, content, "utf8");
      changed += 1;
    }
  }
  info(`Removed local path metadata from ${changed} copied files.`);
}

mkdirSync(shareDir, { recursive: true });
// A failed rebuild must never leave an older zip looking current.
rmSync(zipPath, { force: true });
if (!existsSync(standaloneDir)) {
  throw new Error("Standalone build not found. Run npm run build first.");
}
rmSync(stagingRoot, { recursive: true, force: true });
mkdirSync(packageRoot, { recursive: true });

try {

info("Copying standalone app without local data...");
copyDir(standaloneDir, packageRoot, standaloneFilter);

info("Copying static assets...");
copyDir(path.join(root, ".next", "static"), path.join(packageRoot, ".next", "static"));
if (existsSync(path.join(root, "public"))) {
  copyDir(path.join(root, "public"), path.join(packageRoot, "public"));
}

mkdirSync(path.join(packageRoot, "prisma"), { recursive: true });
cpSync(path.join(root, "prisma", "schema.prisma"), path.join(packageRoot, "prisma", "schema.prisma"), { force: true });
mkdirSync(path.join(packageRoot, "storage", "pdfs"), { recursive: true });
mkdirSync(path.join(packageRoot, "tmp", "logs"), { recursive: true });
mkdirSync(path.join(packageRoot, "scripts"), { recursive: true });
mkdirSync(path.join(packageRoot, "tools"), { recursive: true });
mkdirSync(path.join(packageRoot, "tessdata"), { recursive: true });

info("Writing safe .env...");
writeFileSync(
  path.join(packageRoot, ".env"),
  `DATABASE_URL="file:./dev.db"
AUTH_SECRET="friend-trial-local-secret-change-me"

AI_SERVICE_PROVIDER="mock"
AI_API_KEY=""
AI_BASE_URL=""
AI_MODEL=""
AI_TIMEOUT_MS="60000"
AI_MAX_INPUT_CHARS="18000"

OPENAI_API_KEY=""
OPENAI_MODEL="gpt-4.1-mini"
OPENAI_BASE_URL="https://api.openai.com/v1"

DEEPSEEK_API_KEY=""
DEEPSEEK_MODEL="deepseek-chat"
DEEPSEEK_BASE_URL="https://api.deepseek.com/v1"

QWEN_API_KEY=""
QWEN_MODEL="qwen-plus"
QWEN_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"

ZHIPU_API_KEY=""
ZHIPU_MODEL="glm-4-flash"
ZHIPU_BASE_URL="https://open.bigmodel.cn/api/paas/v4"

OCR_LANGUAGE="eng+chi_sim"
OCR_MAX_PAGES="10"
OCR_DPI="180"
OCR_AUTO_ON_UPLOAD="false"
`,
  "utf8",
);

info("Creating clean SQLite database from current schema...");
const sourceDbPath = path.join(root, "prisma", "dev.db");
const packageDbPath = path.join(packageRoot, "prisma", "dev.db");
if (!existsSync(sourceDbPath)) {
  throw new Error(`Current database not found: ${sourceDbPath}`);
}
cpSync(sourceDbPath, packageDbPath, { force: true });
const db = new DatabaseSync(packageDbPath);
try {
  db.exec("PRAGMA foreign_keys = OFF;");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations'")
    .all()
    .map((row) => String(row.name));
  for (const table of tables) {
    db.exec(`DELETE FROM "${table.replaceAll('"', '""')}";`);
  }
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("VACUUM;");
} finally {
  db.close();
}

info("Bundling Windows node runtime...");
mkdirSync(path.join(packageRoot, "node"), { recursive: true });
cpSync(process.execPath, path.join(packageRoot, "node", "node.exe"), { force: true });

info("Bundling OCR worker and local OCR dependencies...");
cpSync(path.join(root, "scripts", "ocr-title-worker.mjs"), path.join(packageRoot, "scripts", "ocr-title-worker.mjs"), { force: true });
for (const languageFile of ["eng.traineddata", "chi_sim.traineddata"]) {
  const source = path.join(root, languageFile);
  if (existsSync(source)) cpSync(source, path.join(packageRoot, "tessdata", languageFile), { force: true });
}
copyNodePackageWithDeps("tesseract.js");
if (popplerBinDir && existsSync(popplerBinDir)) {
  info(`Bundling Poppler from ${popplerBinDir}`);
  copyDir(popplerBinDir, path.join(packageRoot, "tools", "poppler", "bin"));
} else {
  info("Poppler pdftoppm was not found locally; OCR will ask the user to install Poppler if needed.");
}

sanitizeBuildMetadata(packageRoot);

writeUtf8Bom(
  path.join(packageRoot, "scripts", "start-share.ps1"),
  String.raw`param(
  [ValidateRange(1, 65525)]
  [int]$PreferredPort = 3000,
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $PSScriptRoot
$BundledNode = Join-Path $Root "node\node.exe"
if (Test-Path -LiteralPath $BundledNode -PathType Leaf) {
  $Node = (Resolve-Path -LiteralPath $BundledNode).Path
} else {
  $Node = (Get-Command "node.exe" -ErrorAction Stop).Source
}
$Server = (Resolve-Path -LiteralPath (Join-Path $Root "server.js")).Path
$PopplerBin = Join-Path $Root "tools\poppler\bin"
if (Test-Path $PopplerBin) {
  $env:PATH = "$PopplerBin;$env:PATH"
}
$Tessdata = Join-Path $Root "tessdata"
if (Test-Path $Tessdata) {
  $env:TESSDATA_PREFIX = $Tessdata
}
$LogDir = Join-Path $Root "tmp\logs"
$OutLog = Join-Path $LogDir "server.out.log"
$ErrLog = Join-Path $LogDir "server.err.log"
$PidFile = Join-Path $LogDir "server.pid"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Root "storage\pdfs") | Out-Null

function Test-Health([int]$TargetPort) {
  try {
    $result = Invoke-RestMethod -Uri "http://127.0.0.1:$TargetPort/api/health" -TimeoutSec 2
    return [bool]$result.ok
  } catch {
    return $false
  }
}

function Test-PortBusy([int]$TargetPort) {
  try {
    $connections = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
    return [bool]$connections
  } catch {
    return $false
  }
}

$Port = $PreferredPort
for ($candidate = $PreferredPort; $candidate -le ($PreferredPort + 10); $candidate++) {
  if (Test-Health $candidate) {
    $Port = $candidate
    $Url = "http://127.0.0.1:$Port"
    Write-Host "文献工作台已经在运行：$Url" -ForegroundColor Cyan
    if (-not $NoBrowser) { Start-Process $Url }
    exit 0
  }
  if (-not (Test-PortBusy $candidate)) {
    $Port = $candidate
    break
  }
}

$env:NODE_ENV = "production"
$env:NEXT_TELEMETRY_DISABLED = "1"
$env:HOSTNAME = "127.0.0.1"
$env:PORT = "$Port"
$Url = "http://127.0.0.1:$Port"

Write-Host "正在启动文献工作台..." -ForegroundColor Cyan
Write-Host "地址：$Url" -ForegroundColor Cyan

$ServerArgument = '"' + $Server + '"'
$process = Start-Process -FilePath $Node -ArgumentList @($ServerArgument) -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
$process.Refresh()
$processState = [ordered]@{
  Pid = $process.Id
  Port = $Port
  ExecutablePath = [System.IO.Path]::GetFullPath($Node)
  ServerPath = [System.IO.Path]::GetFullPath($Server)
  StartedAtUtc = $process.StartTime.ToUniversalTime().ToString("o")
}
$processState | ConvertTo-Json -Compress | Set-Content -LiteralPath $PidFile -Encoding UTF8

$deadline = (Get-Date).AddSeconds(60)
do {
  Start-Sleep -Seconds 1
  $process.Refresh()
  if ($process.HasExited) { break }
  if (Test-Health $Port) {
    if ($NoBrowser) {
      Write-Host "启动成功。" -ForegroundColor Green
    } else {
      Write-Host "启动成功，正在打开浏览器。" -ForegroundColor Green
      Start-Process $Url
    }
    Write-Host "关闭时请双击：停止服务.bat" -ForegroundColor Yellow
    exit 0
  }
} while ((Get-Date) -lt $deadline)

if (-not $process.HasExited) {
  Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
}
Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
Write-Host "启动失败，请查看日志：" -ForegroundColor Red
Write-Host $OutLog
Write-Host $ErrLog
exit 1
`,
);

writeUtf8Bom(
  path.join(packageRoot, "scripts", "stop-share.ps1"),
  String.raw`$ErrorActionPreference = "SilentlyContinue"
$Root = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $Root "tmp\logs\server.pid"
$ExpectedNode = [System.IO.Path]::GetFullPath((Join-Path $Root "node\node.exe"))
$ExpectedServer = [System.IO.Path]::GetFullPath((Join-Path $Root "server.js"))
if (Test-Path $PidFile) {
  try {
    $state = Get-Content -LiteralPath $PidFile -Raw | ConvertFrom-Json -ErrorAction Stop
    $pidValue = 0
    if (-not [int]::TryParse([string]$state.Pid, [ref]$pidValue)) { throw "invalid pid" }

    $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $pidValue" -ErrorAction SilentlyContinue
    if (-not $processInfo) {
      Remove-Item -LiteralPath $PidFile -Force
      Write-Host "服务已经停止，陈旧状态文件已清理。" -ForegroundColor Yellow
      exit 0
    }

    $recordedNode = [System.IO.Path]::GetFullPath([string]$state.ExecutablePath)
    $recordedServer = [System.IO.Path]::GetFullPath([string]$state.ServerPath)
    $actualNode = [System.IO.Path]::GetFullPath([string]$processInfo.ExecutablePath)
    $commandLine = [string]$processInfo.CommandLine
    $expectedStart = [DateTime]::Parse(
      [string]$state.StartedAtUtc,
      [System.Globalization.CultureInfo]::InvariantCulture,
      [System.Globalization.DateTimeStyles]::RoundtripKind
    ).ToUniversalTime()
    $actualStart = (Get-Process -Id $pidValue -ErrorAction Stop).StartTime.ToUniversalTime()

    $nodeMatches = $recordedNode.Equals($ExpectedNode, [System.StringComparison]::OrdinalIgnoreCase) -and $actualNode.Equals($ExpectedNode, [System.StringComparison]::OrdinalIgnoreCase)
    $serverMatches = $recordedServer.Equals($ExpectedServer, [System.StringComparison]::OrdinalIgnoreCase) -and $commandLine.IndexOf($ExpectedServer, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    $startMatches = [Math]::Abs(($actualStart - $expectedStart).TotalSeconds) -lt 5
    if (-not ($nodeMatches -and $serverMatches -and $startMatches)) { throw "process identity mismatch" }

    Stop-Process -Id $pidValue -Force -ErrorAction Stop
    Remove-Item -LiteralPath $PidFile -Force
    Write-Host "文献工作台服务已停止。" -ForegroundColor Green
    exit 0
  } catch {
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host "拒绝停止：状态文件对应的进程身份不匹配，已仅清理陈旧状态。" -ForegroundColor Red
    exit 1
  }
}
Write-Host "没有找到正在运行的文献工作台服务。" -ForegroundColor Yellow
`,
);

writeUtf8Bom(
  path.join(packageRoot, "scripts", "configure-deepseek.ps1"),
  String.raw`param(
  [string]$Key = "",
  [switch]$Mock
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root ".env"

function Ensure-EnvFile {
  if (Test-Path $EnvFile) { return }
  @'
DATABASE_URL="file:./dev.db"
AUTH_SECRET="friend-trial-local-secret-change-me"
AI_SERVICE_PROVIDER="mock"
AI_API_KEY=""
AI_BASE_URL=""
AI_MODEL=""
AI_TIMEOUT_MS="60000"
AI_MAX_INPUT_CHARS="18000"
DEEPSEEK_API_KEY=""
DEEPSEEK_MODEL="deepseek-chat"
DEEPSEEK_BASE_URL="https://api.deepseek.com/v1"
OCR_LANGUAGE="eng+chi_sim"
OCR_MAX_PAGES="10"
OCR_DPI="180"
OCR_AUTO_ON_UPLOAD="false"
'@ | Set-Content -LiteralPath $EnvFile -Encoding UTF8
}

function Set-EnvValue([string]$Name, [string]$Value) {
  Ensure-EnvFile
  $lines = @(Get-Content -LiteralPath $EnvFile -Encoding UTF8)
  $escaped = $Value.Replace('\', '\\').Replace('"', '\"')
  $line = $Name + '="' + $escaped + '"'
  $found = $false
  $next = foreach ($item in $lines) {
    if ($item -match ('^' + [regex]::Escape($Name) + '=')) {
      $found = $true
      $line
    } else {
      $item
    }
  }
  if (-not $found) { $next += $line }
  $next | Set-Content -LiteralPath $EnvFile -Encoding UTF8
}

Ensure-EnvFile

if (-not $Mock -and [string]::IsNullOrWhiteSpace($Key)) {
  Write-Host ""
  Write-Host "请输入 DeepSeek API Key。留空则保持 mock 模式。" -ForegroundColor Cyan
  $Key = Read-Host "DeepSeek API Key"
}

if ($Mock -or [string]::IsNullOrWhiteSpace($Key)) {
  Set-EnvValue "AI_SERVICE_PROVIDER" "mock"
  Set-EnvValue "AI_API_KEY" ""
  Set-EnvValue "AI_BASE_URL" ""
  Set-EnvValue "AI_MODEL" ""
  Set-EnvValue "DEEPSEEK_API_KEY" ""
  Write-Host "已切换为 mock 模式。AI 功能可演示，但不会调用真实模型。" -ForegroundColor Yellow
  exit 0
}

Set-EnvValue "AI_SERVICE_PROVIDER" "deepseek"
Set-EnvValue "AI_API_KEY" $Key.Trim()
Set-EnvValue "AI_BASE_URL" "https://api.deepseek.com/v1"
Set-EnvValue "AI_MODEL" "deepseek-chat"
Set-EnvValue "DEEPSEEK_API_KEY" $Key.Trim()
Set-EnvValue "DEEPSEEK_BASE_URL" "https://api.deepseek.com/v1"
Set-EnvValue "DEEPSEEK_MODEL" "deepseek-chat"
Set-EnvValue "AI_TIMEOUT_MS" "60000"
Set-EnvValue "AI_MAX_INPUT_CHARS" "18000"

Write-Host "DeepSeek 已配置完成。重新启动文献工作台后生效。" -ForegroundColor Green
`,
);

writeUtf8Bom(
  path.join(packageRoot, "scripts", "install-share.ps1"),
  String.raw`param(
  [string]$InstallDir = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$SourceRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($InstallDir)) {
  $InstallDir = Join-Path $env:LOCALAPPDATA "LiteratureWorkbench"
}
$TargetRoot = [System.IO.Path]::GetFullPath($InstallDir)
$SourceFull = [System.IO.Path]::GetFullPath($SourceRoot)

Write-Host "文献工作台安装程序" -ForegroundColor Cyan
Write-Host "安装目录：$TargetRoot" -ForegroundColor Cyan

function Copy-AppContent([string]$Source, [string]$Target) {
  New-Item -ItemType Directory -Force -Path $Target | Out-Null
  $hasExistingData = Test-Path (Join-Path $Target "prisma\dev.db")
  foreach ($item in Get-ChildItem -LiteralPath $Source -Force) {
    if ($item.Name -in @("tmp", "share")) { continue }
    if ($hasExistingData -and $item.Name -eq ".env" -and (Test-Path (Join-Path $Target ".env"))) { continue }
    if ($hasExistingData -and $item.Name -eq "storage" -and (Test-Path (Join-Path $Target "storage"))) { continue }
    if ($hasExistingData -and $item.Name -eq "prisma") {
      New-Item -ItemType Directory -Force -Path (Join-Path $Target "prisma") | Out-Null
      Copy-Item -LiteralPath (Join-Path $Source "prisma\schema.prisma") -Destination (Join-Path $Target "prisma\schema.prisma") -Force
      continue
    }
    Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $Target $item.Name) -Recurse -Force
  }
}

if ($SourceFull -ne $TargetRoot) {
  Copy-AppContent $SourceFull $TargetRoot
} else {
  Write-Host "当前已经在安装目录内，跳过复制。" -ForegroundColor Yellow
}

$Desktop = [Environment]::GetFolderPath("Desktop")
$Shell = New-Object -ComObject WScript.Shell
function New-Shortcut([string]$Name, [string]$Target) {
  $ShortcutPath = Join-Path $Desktop $Name
  $Shortcut = $Shell.CreateShortcut($ShortcutPath)
  $Shortcut.TargetPath = $Target
  $Shortcut.WorkingDirectory = $TargetRoot
  $Shortcut.Save()
}

New-Shortcut "文献工作台-启动.lnk" (Join-Path $TargetRoot "一键启动.bat")
New-Shortcut "文献工作台-配置DeepSeek.lnk" (Join-Path $TargetRoot "配置DeepSeek Key.bat")

Write-Host "已创建桌面快捷方式：文献工作台-启动、文献工作台-配置DeepSeek" -ForegroundColor Green

$answer = Read-Host "是否现在配置 DeepSeek API Key？输入 y 配置，直接回车跳过"
if ($answer -match "^(y|Y|yes|YES|是)$") {
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $TargetRoot "scripts\configure-deepseek.ps1")
}

$launch = Read-Host "是否立即启动文献工作台？直接回车启动，输入 n 跳过"
if ($launch -notmatch "^(n|N|no|NO|否)$") {
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $TargetRoot "scripts\start-share.ps1")
}
`,
);

writeFileSync(
  path.join(packageRoot, "一键启动.bat"),
  `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\start-share.ps1" -PreferredPort ${preferredPort}\r\npause\r\n`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "安装并启动.bat"),
  `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\install-share.ps1"\r\npause\r\n`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "配置DeepSeek Key.bat"),
  `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\configure-deepseek.ps1"\r\npause\r\n`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "切换为Mock模式.bat"),
  `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\configure-deepseek.ps1" -Mock\r\npause\r\n`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "停止服务.bat"),
  `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\stop-share.ps1"\r\npause\r\n`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "使用说明-发给朋友.md"),
  `# 文献工作台同门试用版

这是一个干净的本地安装包，不包含原作者上传过的文献、PDF、数据库记录或 API Key。

适用系统：Windows 10 / Windows 11 x64。

## 最简单安装方式

1. 解压整个文件夹。
2. 双击 \`安装并启动.bat\`。
3. 程序会安装到 \`%LOCALAPPDATA%\\LiteratureWorkbench\`，并创建桌面快捷方式。
4. 安装过程中可以选择是否填写 DeepSeek API Key。
5. 浏览器会自动打开 \`http://127.0.0.1:3000\`。如果 3000 被占用，会自动尝试 3001-3010。

## 不安装，直接运行

如果只想临时试用，也可以直接双击 \`一键启动.bat\`。

## 配置真实 AI

双击 \`配置DeepSeek Key.bat\`，粘贴自己的 DeepSeek API Key。

配置后会启用：

- AI 精读
- 摘要和关键内容提取
- 翻译
- 学术改写
- 证据链建议
- 知识网络建议
- 综述素材生成

如果不配置 Key，系统会使用 mock 模式，可以演示流程，但 AI 结果不是完整真实模型输出。

## 试用账号

可以直接使用本地默认用户，也可以在页面里注册一个自己的测试账号。所有数据只保存在这个文件夹里的本地 SQLite 数据库和 \`storage/pdfs\` 文件夹。

## 第一次试用建议流程

1. 进入首页，上传 1-3 篇 PDF。
2. 在“上传与确认”里检查题名、作者、期刊、年份、摘要。
3. 打开阅读页，切换“原文对照”或“可读文本”。
4. 选中一句有价值的原文，保存为证据。
5. 进入“证据链”，看系统如何把证据变成观点。
6. 进入“知识网络”，看主题、理论、方法、变量和证据之间的关系。
7. 进入“综述素材”，生成矩阵和可编辑综述素材。

## 重要说明

- 本包默认不带任何私人文献或私人 API Key。
- 内置 Node 运行时，不要求电脑提前安装 Node.js。
- 内置 Poppler 和 OCR worker；扫描 PDF 可手动运行 OCR，但速度取决于电脑性能。
- OCR 自动识别默认关闭，避免批量上传时占用太多资源。
- 支持上传 PDF、编辑基础信息、阅读、摘录、知识树、证据链和矩阵流程。
- 不提供绕过数据库、期刊平台或付费墙的下载功能。
- 文献和 PDF 都保存在本机，不会自动上传云端。

## 反馈建议

建议重点反馈：

- 上传后的标题、作者、期刊、年份识别是否准确。
- 可读文本是否顺眼、能不能选句。
- 三步整理流程是否知道下一步做什么。
- 知识树、证据链、文献矩阵是否真的帮助理解文章。
- 真实 AI 是否能给出像“导师精读”的判断，而不是只摘原文。
`,
  "utf8",
);

writeFileSync(
  path.join(packageRoot, "安装说明.md"),
  `# 安装说明

## 方式一：推荐安装

双击 \`安装并启动.bat\`。

安装脚本会完成：

- 复制程序到本机用户目录；
- 创建桌面快捷方式；
- 初始化空数据库；
- 可选配置 DeepSeek API Key；
- 启动本地服务并打开浏览器。

## 方式二：便携运行

双击 \`一键启动.bat\`，会直接在当前文件夹运行。

## DeepSeek Key 怎么填

双击 \`配置DeepSeek Key.bat\`，把 DeepSeek 平台生成的 Key 粘贴进去即可。

不想使用真实 AI 时，双击 \`切换为Mock模式.bat\`。

## 怎么关闭

双击 \`停止服务.bat\`。

## 数据在哪里

- 数据库：\`prisma/dev.db\`
- PDF：\`storage/pdfs\`
- 日志：\`tmp/logs\`

如果要完全卸载，先停止服务，再删除安装目录即可。
`,
  "utf8",
);

info("Auditing package for private data and missing runtime assets...");
run(process.execPath, [path.join(root, "scripts", "audit-share-package.mjs"), packageRoot], { cwd: root });

assertShareChild(shareDir, finalPackageRoot);
rmSync(finalPackageRoot, { recursive: true, force: true });
renameSync(packageRoot, finalPackageRoot);
info("Compressing package...");
run(
  "powershell.exe",
  [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(root, "scripts", "compress-share.ps1"),
    "-Source",
    finalPackageRoot,
    "-Destination",
    zipPath,
  ],
  { cwd: root },
);

info("Done.");
console.log(`Folder: ${finalPackageRoot}`);
console.log(`Zip:    ${zipPath}`);
} finally {
  if (existsSync(stagingRoot) && statSync(stagingRoot).isDirectory()) {
    rmSync(stagingRoot, { recursive: true, force: true });
  }
}
