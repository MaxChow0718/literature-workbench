import { PrismaClient } from "@prisma/client";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const prisma = new PrismaClient();
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "..");
const pdfDir = path.join(projectRoot, "storage", "pdfs");
const backupRoot = path.resolve(projectRoot, "..", "literature-workbench-backups");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const backupDir = path.join(backupRoot, `core-pdfs-${stamp}`);

function isPdf(fileName) {
  return /\.pdf$/i.test(fileName);
}

function isSamplePdf(fileName) {
  return /sample-paper/i.test(fileName);
}

async function backupPdfs() {
  await mkdir(backupDir, { recursive: true });
  const files = await readdir(pdfDir).catch(() => []);
  const copied = [];

  for (const file of files.filter(isPdf).filter((file) => !isSamplePdf(file))) {
    await copyFile(path.join(pdfDir, file), path.join(backupDir, file));
    copied.push(file);
  }

  return copied;
}

async function clearDatabase() {
  await prisma.$transaction([
    prisma.exportRecord.deleteMany(),
    prisma.importRecord.deleteMany(),
    prisma.aiSuggestion.deleteMany(),
    prisma.knowledgeEdge.deleteMany(),
    prisma.paperKnowledgeNode.deleteMany(),
    prisma.excerptKnowledgeNode.deleteMany(),
    prisma.evidence.deleteMany(),
    prisma.evidenceLink.deleteMany(),
    prisma.claim.deleteMany(),
    prisma.keyInfoExtraction.deleteMany(),
    prisma.rewrite.deleteMany(),
    prisma.translation.deleteMany(),
    prisma.excerpt.deleteMany(),
    prisma.note.deleteMany(),
    prisma.paperTheory.deleteMany(),
    prisma.theory.deleteMany(),
    prisma.paperTag.deleteMany(),
    prisma.paperAuthor.deleteMany(),
    prisma.paperPageText.deleteMany(),
    prisma.paper.deleteMany(),
    prisma.author.deleteMany(),
    prisma.knowledgeNode.deleteMany(),
    prisma.folder.deleteMany(),
    prisma.tag.deleteMany(),
    prisma.glossaryTerm.deleteMany(),
  ]);
}

async function clearPdfStorage() {
  const files = await readdir(pdfDir).catch(() => []);
  await Promise.all(files.filter(isPdf).map((file) => rm(path.join(pdfDir, file), { force: true })));
}

try {
  const copied = await backupPdfs();
  await clearDatabase();
  await clearPdfStorage();
  console.log(
    JSON.stringify(
      {
        ok: true,
        backupDir,
        backedUpPdfs: copied.length,
        message: "已备份核心 PDF，并清空文献、笔记、摘录、证据链、知识节点、标签、文件夹和上传文件。",
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}
