import { LibraryClient } from "@/components/papers/library-client";

const tabs = new Set(["upload", "organize", "review", "recent", "advanced"]);

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string }> }) {
  const params = await searchParams;
  const initialTab = tabs.has(params.tab || "") ? params.tab as "upload" | "organize" | "review" | "recent" | "advanced" : "upload";
  const initialQuery = (params.q || "").slice(0, 240);
  return <LibraryClient key={`${initialTab}:${initialQuery}`} initialTab={initialTab} initialQuery={initialQuery} />;
}
