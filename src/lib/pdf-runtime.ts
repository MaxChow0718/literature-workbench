import { existsSync } from "node:fs";
import path from "node:path";

export function resolvePdfUtility(command: string, envName: "PDFTOTEXT_PATH" | "PDFTOPPM_PATH") {
  const configured = process.env[envName]?.trim();
  if (configured) return configured;

  const executableName = process.platform === "win32" ? `${command}.exe` : command;
  for (const directory of String(process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(directory.replace(/^"|"$/g, ""), executableName);
    if (existsSync(candidate)) return candidate;
  }

  return command;
}
