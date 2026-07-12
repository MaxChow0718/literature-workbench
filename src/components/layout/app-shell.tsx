"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { BookOpen, Boxes, ChevronDown, FileText, FlaskConical, GitBranch, Library, LogIn, LogOut, Settings, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type NavItem = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
};

const mainFlowItems: NavItem[] = [
  { href: "/library", label: "1 上传整理", description: "上传、识别、找回文献", icon: Library },
  { href: "/reader", label: "2 阅读摘录", description: "读 PDF，保存原文证据", icon: BookOpen },
  { href: "/evidence", label: "3 确认证据", description: "观点、原文、来源核对", icon: GitBranch },
  { href: "/review", label: "4 生成综述", description: "矩阵、空白、写作材料", icon: FileText },
];

const deepWorkItems: NavItem[] = [
  { href: "/health", label: "体检修复", description: "检查缺口和错误", icon: ShieldCheck },
  { href: "/knowledge", label: "知识网络", description: "主题、理论、方法图谱", icon: Boxes },
];

const settingsNavItem: NavItem = { href: "/settings", label: "设置", description: "AI、OCR、引用和导出", icon: Settings };

const navItems = [...mainFlowItems] as const;

type CurrentUser = {
  id: string;
  name: string;
  email?: string | null;
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data) => setUser(data.user));
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="min-h-screen bg-[#f7f7f4] text-[#1f2933]">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-[#d9ded7] bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-[#d9ded7] px-5">
          <Link href="/" title="返回首页" className="block">
            <div className="text-sm font-semibold tracking-wide text-[#0f766e]">Literature Workbench</div>
            <div className="text-xs text-[#667085]">文献工作台</div>
          </Link>
        </div>
        <div className="mx-3 mt-4 rounded-md border border-[#b7e2d4] bg-[#eefaf5] px-3 py-2 text-xs leading-5 text-[#0f766e]">
          新手只走四步：上传整理 → 阅读摘录 → 确认证据 → 生成综述。知识网络、体检修复和设置已放进高级功能里，需要时再展开。
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4 pb-6">
          <NavGroup title="新手极简模式" items={mainFlowItems} pathname={pathname} />
          <CollapsedNavGroup title="高级功能" description="体检、知识网络和深度修复" items={deepWorkItems} pathname={pathname} />
          <CollapsedNavGroup title="系统设置" description="AI、OCR、Zotero、引用和导出" items={[settingsNavItem]} pathname={pathname} />
        </nav>
        <div className="border-t border-[#d9ded7] p-4">
          <div className="mb-3 flex items-center gap-2 text-xs text-[#667085]">
            <FlaskConical className="h-4 w-4 text-[#b45309]" aria-hidden />
            <span>MVP 本地版</span>
          </div>
          {user ? (
            <div className="space-y-2">
              <div className="truncate text-xs text-[#344054]">{user.name}</div>
              <button onClick={logout} title="退出当前账号" className="flex items-center gap-2 text-xs text-[#667085] hover:text-[#b42318]">
                <LogOut className="h-3.5 w-3.5" aria-hidden />
                退出登录
              </button>
            </div>
          ) : (
            <Link href="/login" title="登录或注册账号" className="flex items-center gap-2 text-xs text-[#0f766e]">
              <LogIn className="h-3.5 w-3.5" aria-hidden />
              登录 / 注册
            </Link>
          )}
        </div>
      </aside>

      <header className="sticky top-0 z-20 border-b border-[#d9ded7] bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" title="返回首页" className="text-sm font-semibold text-[#0f766e]">
            文献工作台
          </Link>
          <div className="flex gap-2 overflow-x-auto">
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} title={item.description} className="shrink-0 rounded-md border border-[#d9ded7] px-2 py-1 text-xs">
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </header>

      <main className="lg:pl-64">
        <div className="mx-auto min-h-screen max-w-[1680px] px-4 py-5 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}

function NavGroup({ title, items, pathname }: { title: string; items: readonly NavItem[]; pathname: string }) {
  return (
    <div>
      <div className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wide text-[#98a2b3]">{title}</div>
      <div className="space-y-1">
        {items.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.description}
              className={`flex min-h-12 items-center gap-3 rounded-md px-3 py-2 text-sm transition ${
                active ? "bg-[#e7f4ef] font-medium text-[#0f766e]" : "text-[#344054] hover:bg-[#f0f2ee]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="block leading-5">{item.label}</span>
                <span className={`block truncate text-xs font-normal leading-5 ${active ? "text-[#0f766e]" : "text-[#667085]"}`}>{item.description}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function CollapsedNavGroup({ title, description, items, pathname }: { title: string; description: string; items: readonly NavItem[]; pathname: string }) {
  const hasActiveItem = items.some((item) => pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href)));
  return (
    <details className="group rounded-md border border-[#e4e7e2] bg-[#fbfcfa]" open={hasActiveItem}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-medium text-[#344054]">
        <span>
          <span className="block">{title}</span>
          <span className="block text-xs font-normal leading-5 text-[#667085]">{description}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[#667085] transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-1 border-t border-[#e4e7e2] p-2">
        {items.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.description}
              className={`flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm transition ${
                active ? "bg-[#e7f4ef] font-medium text-[#0f766e]" : "text-[#344054] hover:bg-[#f0f2ee]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="block leading-5">{item.label}</span>
                <span className={`block truncate text-xs font-normal leading-5 ${active ? "text-[#0f766e]" : "text-[#667085]"}`}>{item.description}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </details>
  );
}
