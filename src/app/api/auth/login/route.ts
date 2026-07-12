import { NextResponse } from "next/server";
import { authenticate, setSessionCookie } from "@/lib/auth";
import { ensureUserDefaults } from "@/lib/bootstrap";

export async function POST(request: Request) {
  const body = await request.json();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const user = await authenticate(email, password);

  if (!user) {
    return NextResponse.json({ error: "邮箱或密码不正确。" }, { status: 401 });
  }

  await ensureUserDefaults(user);
  await setSessionCookie(user.id);
  return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email } });
}
