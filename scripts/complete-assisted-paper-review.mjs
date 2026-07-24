import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const shouldFix = process.argv.includes("--fix");
const baseUrl = process.env.WORKBENCH_BASE_URL || "http://127.0.0.1:3000";

async function main() {
  const response = await fetch(`${baseUrl}/api/research/health`);
  if (!response.ok) throw new Error(`无法读取体检结果：HTTP ${response.status}`);
  const payload = await response.json();
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const report = {
    mode: shouldFix ? "fixed" : "audit_only",
    paperCount: items.length,
    alreadyReviewed: 0,
    newlyReviewed: 0,
    reviewedWithoutGap: 0,
    reviewedWithGaps: 0,
    criticalIssuePapers: 0,
    issueCounts: {},
    criticalExamples: [],
  };

  for (const item of items) {
    const checks = Array.isArray(item?.health?.checks) ? item.health.checks : [];
    const reviewCheck = checks.find((check) => check.id === "reviewed");
    const issues = checks.filter((check) => !check.ok && check.id !== "reviewed");
    const critical = issues.filter((check) => ["title", "authors", "sourceMatch", "text"].includes(check.id));
    if (reviewCheck?.ok) report.alreadyReviewed += 1;
    else report.newlyReviewed += 1;
    if (issues.length) report.reviewedWithGaps += 1;
    else report.reviewedWithoutGap += 1;
    if (critical.length) {
      report.criticalIssuePapers += 1;
      if (report.criticalExamples.length < 12) {
        report.criticalExamples.push({ id: item.paper.id, title: item.paper.title, issues: critical.map((check) => check.label) });
      }
    }
    for (const issue of issues) report.issueCounts[issue.label] = (report.issueCounts[issue.label] || 0) + 1;

    if (shouldFix && !reviewCheck?.ok) {
      await prisma.paper.update({
        where: { id: item.paper.id },
        data: {
          status: "read",
          readingStatus: "reviewed",
          updatedAt: item.paper.updatedAt ? new Date(item.paper.updatedAt) : undefined,
        },
      });
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
