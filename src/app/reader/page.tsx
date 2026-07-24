import { ReaderClient } from "@/components/papers/reader-client";

type Props = { searchParams: Promise<{ paperId?: string; q?: string; page?: string; gap?: string; claim?: string; source?: string; use?: string; returnTo?: string }> };

export default async function ReaderPage({ searchParams }: Props) {
  const { paperId, q, page, gap, claim, source, use, returnTo } = await searchParams;
  const safeReturnTo =
    typeof returnTo === "string" && (returnTo.startsWith("/papers/") || returnTo.startsWith("/review"))
      ? returnTo
      : undefined;
  const initialPageNumber = Number.isInteger(Number(page)) && Number(page) > 0 ? Number(page) : undefined;
  return <ReaderClient initialPaperId={paperId} initialQuery={q} initialPageNumber={initialPageNumber} initialVerification={{ gapTitle: gap, claimTitle: claim, source, writingUse: use }} initialReturnTo={safeReturnTo} />;
}
