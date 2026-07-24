import { PrismaClient } from "@prisma/client";
import { isGenericEvidenceClaimTitle } from "../src/lib/evidence-suggestion-policy.mjs";
import { hasExactTag, splitTags } from "../src/lib/tag-state.mjs";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");

try {
  const claims = await prisma.claim.findMany({
    include: {
      evidences: { select: { id: true } },
      evidenceLinks: { select: { id: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const candidates = claims.filter(
    (claim) =>
      !hasExactTag(claim.tags, "用户确认") &&
      !hasExactTag(claim.tags, "不可采用") &&
      isGenericEvidenceClaimTitle(claim.title || claim.statement),
  );

  if (shouldFix) {
    for (const claim of candidates) {
      const tags = splitTags(claim.tags).filter((tag) => !["AI建议已采用", "候选证据"].includes(tag));
      tags.push("不可采用", "AI复核未通过", "泛化标题已隔离");
      await prisma.claim.update({
        where: { id: claim.id },
        data: {
          tags: Array.from(new Set(tags)).join(","),
          explanation:
            "历史候选只有主题名称，没有形成可核验的学术判断。原文证据予以保留，但本条不进入正式证据链、知识网络或综述。",
        },
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: shouldFix ? "fix" : "dry-run",
        checkedClaimCount: claims.length,
        isolatedClaimCount: candidates.length,
        isolatedPreview: candidates.slice(0, 20).map((claim) => ({
          id: claim.id,
          title: claim.title || claim.statement,
          evidenceCount: claim.evidences.length + claim.evidenceLinks.length,
        })),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}
