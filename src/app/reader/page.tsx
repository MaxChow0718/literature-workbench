import { ReaderClient } from "@/components/papers/reader-client";

type Props = { searchParams: Promise<{ paperId?: string; q?: string; gap?: string; source?: string; use?: string }> };

export default async function ReaderPage({ searchParams }: Props) {
  const { paperId, q, gap, source, use } = await searchParams;
  return <ReaderClient initialPaperId={paperId} initialQuery={q} initialVerification={{ gapTitle: gap, source, writingUse: use }} />;
}
