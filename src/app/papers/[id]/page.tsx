import { PaperDetailClient } from "@/components/papers/paper-detail-client";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ source?: string; returnTo?: string; task?: string }>;
};

export default async function PaperDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const returnTo = typeof query.returnTo === "string" && query.returnTo.startsWith("/review") ? query.returnTo : "/review#core-verification";
  return <PaperDetailClient paperId={id} workflowSource={query.source} workflowTask={query.task} returnTo={returnTo} />;
}
