import { readFileSync, existsSync, unlinkSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = process.cwd();
const dbPath = path.join(root, "prisma", "dev.db");
const sqlPath = path.join(root, "prisma", "init.sql");

mkdirSync(path.dirname(dbPath), { recursive: true });

if (existsSync(dbPath)) {
  unlinkSync(dbPath);
}

const sql = readFileSync(sqlPath, "utf8");
const db = new DatabaseSync(dbPath);
db.exec("PRAGMA foreign_keys = ON;");
db.exec(sql);
db.close();

console.log(`Initialized SQLite database at ${dbPath}`);
