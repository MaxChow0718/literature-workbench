import crypto from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE = "lw_session";

const authSecret = process.env.AUTH_SECRET || "literature-workbench-local-dev-secret";

function signUserId(userId: string) {
  return crypto.createHmac("sha256", authSecret).update(userId).digest("base64url");
}

export function createSessionToken(userId: string) {
  return `${Buffer.from(userId).toString("base64url")}.${signUserId(userId)}`;
}

export function parseSessionToken(token?: string) {
  if (!token) return null;
  const [encodedUserId, signature] = token.split(".");
  if (!encodedUserId || !signature) return null;
  const userId = Buffer.from(encodedUserId, "base64url").toString("utf8");
  return signature === signUserId(userId) ? userId : null;
}

export async function getSessionUserId() {
  const cookieStore = await cookies();
  return parseSessionToken(cookieStore.get(SESSION_COOKIE)?.value);
}

export async function setSessionCookie(userId: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const hash = crypto.scryptSync(password, salt, 64).toString("base64url");
  return `${salt}.${hash}`;
}

export function verifyPassword(password: string, storedHash?: string | null) {
  if (!storedHash) return false;
  const [salt, hash] = storedHash.split(".");
  if (!salt || !hash) return false;
  const actual = Buffer.from(crypto.scryptSync(password, salt, 64).toString("base64url"));
  const expected = Buffer.from(hash);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !verifyPassword(password, user.passwordHash)) return null;
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return user;
}
