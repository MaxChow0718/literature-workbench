"use client";

import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Boxes,
  FileCheck2,
  FileSearch,
  FileText,
  GitBranch,
  Home,
  Library,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

type CommandItem = {
  id: string;
  title: string;
  description: string;
  group: "当前流程" | "深度整理" | "系统";
  href: string;
  icon: LucideIcon;
  keywords: string;
};

const commands: CommandItem[] = [
  {
    id: "home",
    title: "回到工作台",
    description: "查看当前最值得处理的一项任务",
    group: "当前流程",
    href: "/",
    icon: Home,
    keywords: "首页 工作台 下一步 home",
  },
  {
    id: "upload",
    title: "上传文献",
    description: "上传 PDF 或 ZIP，后台自动识别与解析",
    group: "当前流程",
    href: "/library?tab=upload",
    icon: Upload,
    keywords: "上传 导入 pdf zip upload",
  },
  {
    id: "organize",
    title: "整理文献库",
    description: "找回已上传文献，查看归档位置与处理状态",
    group: "当前流程",
    href: "/library?tab=organize",
    icon: Library,
    keywords: "文献库 整理 标签 文件夹 organize library",
  },
  {
    id: "review-metadata",
    title: "处理待确认文献",
    description: "集中确认题名、作者、期刊和 AI 建议",
    group: "当前流程",
    href: "/library?tab=review",
    icon: FileCheck2,
    keywords: "确认 题名 作者 期刊 元数据 review metadata",
  },
  {
    id: "reader",
    title: "阅读与摘录",
    description: "对照 PDF 和可读文本，保存原文证据",
    group: "当前流程",
    href: "/reader",
    icon: BookOpen,
    keywords: "阅读 pdf 摘录 翻译 reader excerpt",
  },
  {
    id: "evidence",
    title: "确认证据链",
    description: "逐条核对学术判断、原文、页码和来源",
    group: "当前流程",
    href: "/evidence",
    icon: GitBranch,
    keywords: "证据链 观点 原文 来源 claim evidence",
  },
  {
    id: "review",
    title: "生成综述材料",
    description: "选择文献，比较研究空白并形成可编辑草稿",
    group: "当前流程",
    href: "/review",
    icon: FileText,
    keywords: "综述 矩阵 研究空白 写作 review matrix",
  },
  {
    id: "knowledge",
    title: "打开知识网络",
    description: "查看主题、理论、方法、变量及其证据关系",
    group: "深度整理",
    href: "/knowledge",
    icon: Boxes,
    keywords: "知识网络 图谱 节点 理论 方法 network graph",
  },
  {
    id: "health",
    title: "修复低质量文献",
    description: "检查乱码、OCR、元数据和 AI 精读质量",
    group: "深度整理",
    href: "/health",
    icon: ShieldCheck,
    keywords: "体检 修复 乱码 ocr 质量 health repair",
  },
  {
    id: "settings",
    title: "配置 AI、OCR 与引用",
    description: "管理模型、术语表、引用样式和导出设置",
    group: "系统",
    href: "/settings",
    icon: Settings,
    keywords: "设置 api key deepseek ocr citation settings",
  },
];

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const normalized = normalize(query);
    const matches = normalized
      ? commands.filter((item) => normalize(`${item.title} ${item.description} ${item.keywords}`).includes(normalized))
      : commands;

    if (!normalized) return matches;
    return [
      {
        id: "search-library",
        title: `在文献库搜索“${query.trim()}”`,
        description: "检索题名、作者、摘要、全文、摘录和笔记",
        group: "当前流程" as const,
        href: `/library?tab=organize&q=${encodeURIComponent(query.trim())}`,
        icon: FileSearch,
        keywords: query,
      },
      ...matches,
    ];
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  function choose(item: CommandItem) {
    onOpenChange(false);
    router.push(item.href);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onOpenChange(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % Math.max(filtered.length, 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + Math.max(filtered.length, 1)) % Math.max(filtered.length, 1));
      return;
    }
    if (event.key === "Enter" && filtered[activeIndex]) {
      event.preventDefault();
      choose(filtered[activeIndex]);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-[#0b1714]/28 px-3 pt-[9vh] backdrop-blur-[2px]" onMouseDown={() => onOpenChange(false)}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="快速打开"
        className="w-full max-w-[680px] overflow-hidden rounded-lg border border-[var(--line-strong)] bg-white shadow-[0_28px_80px_rgba(20,32,29,0.22)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-4">
          <Search className="h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            className="h-14 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-[var(--foreground)] outline-none placeholder:text-[#96a29e]"
            placeholder="输入功能或文献关键词，例如：上传、证据链、数字农业"
            aria-label="搜索功能或文献"
            aria-activedescendant={filtered[activeIndex] ? `command-${filtered[activeIndex].id}` : undefined}
          />
          <button type="button" onClick={() => onOpenChange(false)} className="rounded-md p-2 text-[var(--muted)] hover:bg-[var(--panel-subtle)] hover:text-[var(--foreground)]" aria-label="关闭快速打开">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="thin-scrollbar max-h-[min(66vh,560px)] overflow-y-auto p-2" role="listbox" aria-label="可用命令">
          {filtered.length ? (
            filtered.map((item, index) => {
              const Icon = item.icon;
              const active = index === activeIndex;
              const startsGroup = index === 0 || filtered[index - 1]?.group !== item.group;
              return (
                <div key={item.id}>
                  {startsGroup ? <div className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase text-[var(--muted)]">{item.group}</div> : null}
                  <button
                    id={`command-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(item)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition ${active ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--panel-subtle)]"}`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${active ? "border-[#9fd8ce] bg-white text-[var(--accent)]" : "border-[var(--line)] bg-[var(--panel-subtle)] text-[var(--muted-strong)]"}`}>
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[var(--foreground)]">{item.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-[var(--muted)]">{item.description}</span>
                    </span>
                    {active ? <span className="hidden text-[11px] font-semibold text-[var(--accent)] sm:block">Enter 打开</span> : null}
                  </button>
                </div>
              );
            })
          ) : (
            <div className="px-5 py-12 text-center text-sm text-[var(--muted)]">没有匹配功能。换一个关键词，或直接搜索文献。</div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--panel-subtle)] px-4 py-2 text-[11px] text-[var(--muted)]">
          <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
          <span>全局快捷键 Ctrl/⌘ K</span>
        </footer>
      </section>
    </div>
  );
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}
