"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { LogIn, UserPlus } from "lucide-react";
import { Button, Field, Input, PageHeader, Panel, PanelHeader } from "@/components/ui";

export function AuthClient({ mode }: { mode: "login" | "register" }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    const response = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (response.ok) {
      window.location.href = "/";
    } else {
      setError((await response.json()).error || "操作失败");
    }
  }

  return (
    <>
      <PageHeader eyebrow="Account" title={isRegister ? "注册账号" : "登录账号"} />
      <div className="mx-auto max-w-md">
        <Panel>
          <PanelHeader title={isRegister ? "创建个人文献库" : "进入个人文献库"} />
          <form onSubmit={submit} className="space-y-4 p-5">
            {isRegister ? (
              <Field label="姓名">
                <Input name="name" placeholder="你的名字" />
              </Field>
            ) : null}
            <Field label="邮箱">
              <Input name="email" type="email" required placeholder="you@example.edu" />
            </Field>
            <Field label="密码">
              <Input name="password" type="password" required minLength={6} />
            </Field>
            {error ? <div className="rounded-md bg-[#fee4e2] p-3 text-sm text-[#b42318]">{error}</div> : null}
            <Button disabled={busy} className="w-full">
              {isRegister ? <UserPlus className="h-4 w-4" aria-hidden /> : <LogIn className="h-4 w-4" aria-hidden />}
              {isRegister ? "注册并进入" : "登录"}
            </Button>
            <div className="text-center text-sm text-[#667085]">
              {isRegister ? (
                <Link href="/login" className="text-[#0f766e] hover:underline">
                  已有账号，去登录
                </Link>
              ) : (
                <Link href="/register" className="text-[#0f766e] hover:underline">
                  没有账号，去注册
                </Link>
              )}
            </div>
          </form>
        </Panel>
      </div>
    </>
  );
}
