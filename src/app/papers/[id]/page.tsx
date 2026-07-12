import { PaperDetailClient } from "@/components/papers/paper-detail-client";

type Props = { params: Promise<{ id: string }> };

export default async function PaperDetailPage({ params }: Props) {
  const { id } = await params;
  return <PaperDetailClient paperId={id} />;
}
