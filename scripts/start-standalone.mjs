import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(projectRoot, ".next", "standalone", "server.js");

process.env.NODE_ENV = "production";
// Load local runtime-only secrets without copying .env into the deployable bundle.
// https://nextjs.org/docs/app/guides/environment-variables#loading-environment-variables-with-nextenv
loadEnvConfig(projectRoot, false);
process.env.HOSTNAME ||= "127.0.0.1";
process.env.PORT ||= "3000";
process.env.WORKBENCH_STORAGE_ROOT ||= path.join(projectRoot, "storage", "pdfs");

if (!process.env.DATABASE_URL || /^file:\.\/dev\.db$/i.test(process.env.DATABASE_URL.replaceAll('"', ""))) {
  process.env.DATABASE_URL = `file:${path.join(projectRoot, "prisma", "dev.db").replaceAll("\\", "/")}`;
}

await import(pathToFileURL(serverPath).href);
