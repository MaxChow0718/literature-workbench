"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Boxes,
  ChevronRight,
  FileText,
  GitBranch,
  HardDrive,
  Library,
  LogIn,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { CommandPalette } from "@/components/layout/command-palette";
import { BackgroundTaskCenter } from "@/components/layout/background-task-center";

type NavItem = {
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  step?: number;
  tone?: "upload" | "read" | "evidence" | "review";
  matches?: string[];
};

const coreItems: NavItem[] = [
  { href: "/library", label: "上传整理", shortLabel: "上传", description: "导入、识别与找回文献", icon: Library, step: 1, tone: "upload", matches: ["/papers"] },
  { href: "/reader", label: "阅读摘录", shortLabel: "阅读", description: "对照 PDF，保存原文证据", icon: BookOpen, step: 2, tone: "read" },
  { href: "/evidence", label: "确认证据", shortLabel: "证据", description: "核对观点、原文与来源", icon: GitBranch, step: 3, tone: "evidence" },
  { href: "/review", label: "生成综述", shortLabel: "综述", description: "比较文献，形成写作材料", icon: FileText, step: 4, tone: "review" },
];

const researchItems: NavItem[] = [
  { href: "/knowledge", label: "知识网络", shortLabel: "网络", description: "主题、理论与方法关系", icon: Boxes },
  { href: "/health", label: "质量体检", shortLabel: "体检", description: "集中修复低质量文献", icon: ShieldCheck },
];

const settingsItem: NavItem = { href: "/settings", label: "设置", shortLabel: "设置", description: "AI、OCR、引用与导出", icon: Settings };

type CurrentUser = {
  id: string;
  name: string;
  email?: string | null;
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [isCoreVerificationContext, setIsCoreVerificationContext] = useState(false);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const currentItem = useMemo(
    () => [...coreItems, ...researchItems, settingsItem].find((item) => isShellItemActive(item, pathname, isCoreVerificationContext)),
    [isCoreVerificationContext, pathname],
  );
  const activeCoreIndex = coreItems.findIndex((item) => isShellItemActive(item, pathname, isCoreVerificationContext));

  useEffect(() => {
    const syncContext = () => {
      const searchParams = new URLSearchParams(window.location.search);
      setIsCoreVerificationContext(pathname.startsWith("/papers/") && searchParams.get("source") === "review-core");
    };
    const frame = window.requestAnimationFrame(syncContext);
    window.addEventListener("popstate", syncContext);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("popstate", syncContext);
    };
  }, [pathname]);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setAuthResolved(true));
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setSidebarCollapsed(window.localStorage.getItem("lw-sidebar-collapsed") === "true");
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function toggleSidebar() {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      window.localStorage.setItem("lw-sidebar-collapsed", String(next));
      return next;
    });
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="lw-shell" data-lw-shell>
      <aside className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--line)] bg-[#fbfcfd] transition-[width] duration-200 lg:flex ${sidebarCollapsed ? "w-[72px]" : "w-[236px]"}`}>
        <Brand collapsed={sidebarCollapsed} />

        <nav className={`thin-scrollbar flex-1 overflow-y-auto pb-5 pt-4 ${sidebarCollapsed ? "px-2" : "px-3"}`} aria-label="主导航">
          {!sidebarCollapsed ? <div className="mb-2 flex items-center justify-between px-2">
            <div className="lw-section-label">核心流程</div>
            <span className="text-[10px] font-semibold text-[var(--muted)]">一步一成果</span>
          </div> : null}
          <div className="relative space-y-1">
            {!sidebarCollapsed ? <div className="absolute bottom-6 left-[23px] top-6 w-px bg-[var(--line)]" aria-hidden /> : null}
            {coreItems.map((item) => (
              <CoreNavLink key={item.href} item={item} active={isShellItemActive(item, pathname, isCoreVerificationContext)} collapsed={sidebarCollapsed} />
            ))}
          </div>

          {!sidebarCollapsed ? (
            <div className="mb-2 mt-7 px-2">
              <div className="lw-section-label">深度整理</div>
            </div>
          ) : <div className="mx-2 my-4 border-t border-[var(--line)]" />}
          <div className="space-y-1">
            {researchItems.map((item) => (
              <CompactNavLink key={item.href} item={item} active={isItemActive(item, pathname)} collapsed={sidebarCollapsed} />
            ))}
          </div>
        </nav>

        <div className={`border-t border-[var(--line)] ${sidebarCollapsed ? "p-2" : "p-3"}`}>
          <CompactNavLink item={settingsItem} active={isItemActive(settingsItem, pathname)} collapsed={sidebarCollapsed} />
          {!sidebarCollapsed ? <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-[var(--panel-subtle)] px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--muted-strong)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_0_3px_rgba(0,137,122,0.12)]" />
                本地工作区
              </div>
              <div className="mt-1 truncate text-[11px] text-[var(--muted)]">
                {authResolved ? user?.name || "访客模式" : "正在连接本地工作区"}
              </div>
            </div>
            {!authResolved ? (
              <span className="h-4 w-4 animate-pulse rounded-full border border-[var(--line-strong)] bg-white" aria-label="正在连接工作区" />
            ) : user ? (
              <button type="button" onClick={logout} title="退出登录" className="rounded p-1.5 text-[var(--muted)] transition hover:bg-white hover:text-[var(--danger)]">
                <LogOut className="h-4 w-4" aria-hidden />
              </button>
            ) : (
              <Link href="/login" title="登录或注册" className="rounded p-1.5 text-[var(--accent)] transition hover:bg-white">
                <LogIn className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </div> : null}
        </div>
      </aside>

      <header className={`fixed inset-x-0 top-0 z-30 flex h-16 items-center border-b border-[var(--line)] bg-white/96 px-4 backdrop-blur-xl transition-[left] duration-200 lg:px-5 ${sidebarCollapsed ? "lg:left-[72px]" : "lg:left-[236px]"}`}>
        <button type="button" onClick={() => setMobileOpen(true)} className="mr-3 rounded-md p-2 text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)] lg:hidden" aria-label="打开导航">
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        <Link href="/" className="mr-4 text-sm font-bold text-[var(--accent)] lg:hidden">LW</Link>
        <button type="button" onClick={toggleSidebar} className="mr-3 hidden rounded-md p-2 text-[var(--muted)] hover:bg-[var(--panel-subtle)] hover:text-[var(--foreground)] lg:inline-flex" title={sidebarCollapsed ? "展开导航" : "收起导航"} aria-label={sidebarCollapsed ? "展开导航" : "收起导航"}>
          {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden /> : <PanelLeftClose className="h-4 w-4" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1 xl:max-w-[360px]">
          <div className="flex items-center gap-2 truncate text-sm font-semibold text-[var(--foreground)]">
            <span className="hidden text-[var(--muted)] sm:inline">文献工作台</span>
            <ChevronRight className="hidden h-3.5 w-3.5 text-[var(--line-strong)] sm:block" aria-hidden />
            <span className="truncate">{currentItem?.label || "今日工作台"}</span>
          </div>
          <div className="hidden truncate text-[11px] text-[var(--muted)] sm:block">{currentItem?.description || "从上传到综述，沿同一条路径完成"}</div>
        </div>
        <StageTrail activeIndex={activeCoreIndex} />
        <BackgroundTaskCenter />
        <button type="button" onClick={() => setCommandOpen(true)} className="mr-2 inline-flex min-h-9 items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--panel-subtle)] px-2.5 text-xs font-semibold text-[var(--muted-strong)] transition hover:border-[var(--line-strong)] hover:bg-white hover:text-[var(--foreground)]" aria-label="快速打开功能或搜索文献">
          <Search className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden />
          <span className="hidden sm:inline">快速打开</span>
          <kbd className="hidden rounded border border-[var(--line)] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)] xl:inline">Ctrl K</kbd>
        </button>
        <div className="hidden items-center gap-1.5 text-xs text-[var(--muted)] 2xl:flex" title="文献与笔记默认保存在当前电脑">
          <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden />
          本机存储
        </div>
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-black/20 lg:hidden" onClick={() => setMobileOpen(false)}>
          <aside className="h-full w-[282px] bg-white shadow-[var(--shadow-md)]" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--line)] pr-3">
              <Brand compact />
              <button type="button" onClick={() => setMobileOpen(false)} className="rounded-md p-2 text-[var(--muted)] hover:bg-[var(--panel-subtle)]" aria-label="关闭导航">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <nav className="space-y-1 p-3">
              {[...coreItems, ...researchItems, settingsItem].map((item) => (
                <CompactNavLink key={item.href} item={item} active={isShellItemActive(item, pathname, isCoreVerificationContext)} showDescription onNavigate={() => setMobileOpen(false)} />
              ))}
            </nav>
          </aside>
        </div>
      ) : null}

      <main className={`pt-16 transition-[padding] duration-200 ${sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-[236px]"}`}>
        <div className="lw-main-canvas">
          <div className="lw-page">{children}</div>
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-[var(--line)] bg-white/96 px-1 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur lg:hidden" aria-label="移动端主流程">
        {coreItems.map((item) => {
          const active = isShellItemActive(item, pathname, isCoreVerificationContext);
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} title={item.description} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-md text-[11px] font-semibold transition ${active ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--muted)]"}`}>
              <Icon className="h-4.5 w-4.5" aria-hidden />
              {item.shortLabel}
            </Link>
          );
        })}
      </nav>
      <CommandPalette key={commandOpen ? "open" : "closed"} open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}

function isShellItemActive(item: NavItem, pathname: string, isCoreVerificationContext: boolean) {
  if (isCoreVerificationContext) return item.href === "/review";
  return isItemActive(item, pathname);
}

function Brand({ compact = false, collapsed = false }: { compact?: boolean; collapsed?: boolean }) {
  return (
    <Link href="/" title="返回工作台首页" className={`flex h-16 items-center gap-3 border-b border-[var(--line)] ${collapsed ? "justify-center px-0" : "px-4"} ${compact ? "w-[220px]" : ""}`}>
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--foreground)] text-xs font-bold text-white shadow-[var(--shadow-xs)]">
        LW
        <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-sm border-2 border-white bg-[var(--accent)]" />
      </span>
      {!collapsed ? <span className="min-w-0">
        <span className="block text-[13px] font-bold text-[var(--foreground)]">Literature Workbench</span>
        <span className="mt-0.5 block text-[10px] font-medium text-[var(--muted)]">文献工作台 · Research OS</span>
      </span> : null}
    </Link>
  );
}

function CoreNavLink({ item, active, collapsed = false }: { item: NavItem; active: boolean; collapsed?: boolean }) {
  const Icon = item.icon;
  const toneClass = stageToneClass(item.tone);
  return (
    <Link href={item.href} title={`${item.label}：${item.description}`} aria-label={collapsed ? item.label : undefined} className={`group relative z-10 flex items-center rounded-md py-2 transition ${collapsed ? "min-h-12 justify-center px-1" : "min-h-[54px] gap-3 px-2"} ${active ? "border border-[var(--line)] bg-white text-[var(--foreground)] shadow-[var(--shadow-xs)]" : "border border-transparent text-[var(--muted-strong)] hover:bg-white hover:text-[var(--foreground)]"}`}>
      <span className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition ${active ? `${toneClass} border-current bg-white shadow-[var(--shadow-xs)]` : "border-[var(--line)] bg-white text-[var(--muted)] group-hover:border-[var(--line-strong)]"}`}>
        <Icon className="h-4 w-4" aria-hidden />
        <span className={`absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded border bg-white px-0.5 text-[9px] font-bold ${active ? toneClass : "border-[var(--line)] text-[var(--muted)]"}`}>{item.step}</span>
      </span>
      {!collapsed ? <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-5">{item.label}</span>
        <span className="block truncate text-[11px] leading-4 text-[var(--muted)]">{item.description}</span>
      </span> : null}
      {active && !collapsed ? <span className={`lw-stage-dot ${toneClass}`} aria-hidden /> : null}
    </Link>
  );
}

function CompactNavLink({
  item,
  active,
  showDescription = false,
  collapsed = false,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  showDescription?: boolean;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link href={item.href} onClick={onNavigate} title={`${item.label}：${item.description}`} aria-label={collapsed ? item.label : undefined} className={`flex min-h-11 items-center rounded-md py-2 transition ${collapsed ? "justify-center px-1" : "gap-3 px-3"} ${active ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "text-[var(--muted-strong)] hover:bg-[var(--panel-subtle)] hover:text-[var(--foreground)]"}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {!collapsed ? <span className="min-w-0 flex-1">
        <span className="block text-sm leading-5">{item.label}</span>
        {showDescription ? <span className="block truncate text-[11px] font-normal text-[var(--muted)]">{item.description}</span> : null}
      </span> : null}
    </Link>
  );
}

function isItemActive(item: NavItem, pathname: string) {
  if (pathname === item.href || pathname.startsWith(`${item.href}/`)) return true;
  return (item.matches || []).some((prefix) => pathname.startsWith(prefix));
}

function StageTrail({ activeIndex }: { activeIndex: number }) {
  return (
    <nav className="mx-5 hidden min-w-0 flex-1 items-center justify-center 2xl:flex" aria-label="科研流程进度">
      <div className="flex w-full max-w-[520px] items-center">
        {coreItems.map((item, index) => {
          const active = index === activeIndex;
          const passed = activeIndex >= 0 && index < activeIndex;
          const toneClass = stageToneClass(item.tone);
          return (
            <div key={item.href} className="flex min-w-0 flex-1 items-center">
              <Link href={item.href} title={`${item.label}：${item.description}`} className={`group flex min-w-0 items-center gap-2 ${active ? toneClass : passed ? "text-[var(--muted-strong)]" : "text-[var(--muted)]"}`}>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold ${active ? "border-current bg-white" : passed ? "border-[var(--line-strong)] bg-[var(--panel-subtle)]" : "border-[var(--line)] bg-white"}`}>{index + 1}</span>
                <span className={`truncate text-[11px] font-semibold ${active ? "text-[var(--foreground)]" : ""}`}>{item.shortLabel}</span>
              </Link>
              {index < coreItems.length - 1 ? <span className={`mx-2 h-px min-w-3 flex-1 ${passed ? "bg-[var(--line-strong)]" : "bg-[var(--line)]"}`} aria-hidden /> : null}
            </div>
          );
        })}
      </div>
    </nav>
  );
}

function stageToneClass(tone?: NavItem["tone"]) {
  return tone ? `lw-stage-${tone}` : "text-[var(--accent)]";
}
