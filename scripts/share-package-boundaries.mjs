import path from "node:path";

export function validatePackageName(value) {
  const name = String(value).trim();
  if (!name || name === "." || name === ".." || !/^[\p{L}\p{N}._ -]+$/u.test(name) || /[. ]$/.test(name)) {
    throw new Error("Package name may contain only letters, numbers, spaces, dots, underscores, and hyphens");
  }
  return name;
}

export function validatePreferredPort(value) {
  if (!/^\d{1,5}$/.test(String(value))) throw new Error("Preferred port must be an integer between 1 and 65525");
  const port = Number(value);
  if (port < 1 || port > 65525) throw new Error("Preferred port must be an integer between 1 and 65525");
  return port;
}

export function assertShareChild(shareDirectory, target) {
  const shareRoot = path.resolve(shareDirectory);
  const resolved = path.resolve(target);
  if (resolved === shareRoot || !resolved.startsWith(`${shareRoot}${path.sep}`)) {
    throw new Error(`Refusing unsafe share target: ${resolved}`);
  }
  return resolved;
}
