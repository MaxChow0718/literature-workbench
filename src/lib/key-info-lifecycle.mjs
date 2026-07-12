export const OPEN_KEY_INFO_DRAFT_STATUSES = ["pending", "needs_review"];
export const REPLACEABLE_KEY_INFO_STATUSES = ["confirmed", ...OPEN_KEY_INFO_DRAFT_STATUSES];

export class KeyInfoLifecycleConflict extends Error {
  constructor(message = "KeyInfo draft is no longer open") {
    super(message);
    this.name = "KeyInfoLifecycleConflict";
    this.code = "KEY_INFO_LIFECYCLE_CONFLICT";
  }
}

export async function replaceOpenKeyInfoDraft(prisma, input) {
  return prisma.$transaction((tx) => replaceOpenKeyInfoDraftInTransaction(tx, input));
}

export async function replaceOpenKeyInfoDraftInTransaction(tx, input) {
  const statusesToSupersede = input.supersedeConfirmed ? REPLACEABLE_KEY_INFO_STATUSES : OPEN_KEY_INFO_DRAFT_STATUSES;
  await tx.keyInfoExtraction.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      status: { in: statusesToSupersede },
    },
    data: { status: "superseded" },
  });

  await tx.aiSuggestion.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      type: "key_info_extraction",
      status: "pending",
    },
    data: { status: "superseded" },
  });

  if (input.mutate) await input.mutate(tx);

  const extraction = await tx.keyInfoExtraction.create({
    data: {
      userId: input.userId,
      workspaceId: input.workspaceId ?? null,
      paperId: input.paperId,
      resultJson: input.resultJson,
      status: input.status === "needs_review" ? "needs_review" : "pending",
      aiGenerated: input.aiGenerated !== false,
    },
  });

  const suggestionInput = input.suggestion ?? {};
  const suggestion = await tx.aiSuggestion.create({
    data: {
      userId: input.userId,
      workspaceId: input.workspaceId ?? null,
      paperId: input.paperId,
      type: "key_info_extraction",
      content: suggestionInput.content ?? input.resultJson,
      reason: suggestionInput.reason ?? "新生成的 KeyInfo 待审草稿，请核对原文后再确认。",
      sourceText: suggestionInput.sourceText ?? null,
      status: "pending",
    },
  });

  return { extraction, suggestion };
}

export async function invalidateKeyInfoForPaperInTransaction(tx, input) {
  const statusesToSupersede = input.supersedeConfirmed === false ? OPEN_KEY_INFO_DRAFT_STATUSES : REPLACEABLE_KEY_INFO_STATUSES;
  const extractions = await tx.keyInfoExtraction.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      status: { in: statusesToSupersede },
    },
    data: { status: "superseded" },
  });

  const suggestions = await tx.aiSuggestion.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      type: "key_info_extraction",
      status: "pending",
    },
    data: { status: "superseded" },
  });

  if (input.mutate) await input.mutate(tx);
  return { extractions, suggestions };
}

export async function rejectOpenKeyInfoDraftsInTransaction(tx, input) {
  const extractions = await tx.keyInfoExtraction.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      status: { in: OPEN_KEY_INFO_DRAFT_STATUSES },
    },
    data: { status: "rejected" },
  });

  const suggestions = await tx.aiSuggestion.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      type: "key_info_extraction",
      status: "pending",
    },
    data: { status: "rejected" },
  });

  return { extractions, suggestions };
}

export async function rejectOpenKeyInfoSuggestion(prisma, input) {
  return prisma.$transaction((tx) => rejectOpenKeyInfoSuggestionInTransaction(tx, input));
}

export async function rejectOpenKeyInfoSuggestionInTransaction(tx, input) {
  const suggestion = await tx.aiSuggestion.findFirst({
    where: {
      id: input.suggestionId,
      userId: input.userId,
      type: "key_info_extraction",
      status: "pending",
    },
  });

  if (!suggestion?.paperId) {
    throw new KeyInfoLifecycleConflict("KeyInfo suggestion is missing, detached, or no longer pending");
  }

  const extraction = await tx.keyInfoExtraction.findFirst({
    where: {
      paperId: suggestion.paperId,
      userId: input.userId,
      status: { in: OPEN_KEY_INFO_DRAFT_STATUSES },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!extraction) {
    throw new KeyInfoLifecycleConflict("The pending KeyInfo suggestion no longer has an open draft");
  }

  const claimedSuggestion = await tx.aiSuggestion.updateMany({
    where: {
      id: suggestion.id,
      userId: input.userId,
      type: "key_info_extraction",
      status: "pending",
    },
    data: { status: "rejected" },
  });
  if (claimedSuggestion.count !== 1) throw new KeyInfoLifecycleConflict("KeyInfo suggestion changed while it was being rejected");

  const claimedExtraction = await tx.keyInfoExtraction.updateMany({
    where: {
      id: extraction.id,
      paperId: suggestion.paperId,
      userId: input.userId,
      status: { in: OPEN_KEY_INFO_DRAFT_STATUSES },
    },
    data: { status: "rejected" },
  });
  if (claimedExtraction.count !== 1) throw new KeyInfoLifecycleConflict("KeyInfo draft changed while it was being rejected");

  // Reconcile any pre-existing duplicate open rows while the same transaction owns the claim.
  await rejectOpenKeyInfoDraftsInTransaction(tx, {
    userId: input.userId,
    paperId: suggestion.paperId,
  });

  return {
    suggestion: { ...suggestion, status: "rejected" },
    extraction: { ...extraction, status: "rejected" },
  };
}

export async function confirmKeyInfoVersionInTransaction(tx, input) {
  const allowedStatuses = input.allowedStatuses ?? REPLACEABLE_KEY_INFO_STATUSES;
  const extraction = await tx.keyInfoExtraction.findFirst({
    where: {
      id: input.extractionId,
      paperId: input.paperId,
      userId: input.userId,
      status: { in: allowedStatuses },
    },
  });

  if (!extraction) throw new KeyInfoLifecycleConflict("KeyInfo version is no longer eligible for confirmation");

  const claimed = await tx.keyInfoExtraction.updateMany({
    where: {
      id: extraction.id,
      paperId: input.paperId,
      userId: input.userId,
      status: { in: allowedStatuses },
    },
    data: {
      status: "confirmed",
      confirmedAt: input.confirmedAt ?? new Date(),
      ...(input.resultJson === undefined ? {} : { resultJson: input.resultJson }),
    },
  });
  if (claimed.count !== 1) throw new KeyInfoLifecycleConflict("KeyInfo version changed while it was being confirmed");

  await tx.keyInfoExtraction.updateMany({
    where: {
      paperId: input.paperId,
      userId: input.userId,
      id: { not: extraction.id },
      status: { in: REPLACEABLE_KEY_INFO_STATUSES },
    },
    data: { status: "superseded" },
  });

  if (input.acceptSuggestions !== false) {
    await tx.aiSuggestion.updateMany({
      where: {
        userId: input.userId,
        paperId: input.paperId,
        type: "key_info_extraction",
        status: "pending",
      },
      data: { status: "accepted" },
    });
  }

  return { ...extraction, status: "confirmed", resultJson: input.resultJson ?? extraction.resultJson };
}

export async function confirmOpenKeyInfoDraft(prisma, input) {
  return prisma.$transaction(async (tx) => {
    const extraction = await tx.keyInfoExtraction.findFirst({
      where: {
        paperId: input.paperId,
        userId: input.userId,
        status: { in: OPEN_KEY_INFO_DRAFT_STATUSES },
        ...(input.extractionId ? { id: input.extractionId } : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    if (!extraction) {
      throw new KeyInfoLifecycleConflict("KeyInfo draft is missing, rejected, superseded, or already confirmed");
    }

    const prepared = input.prepare(extraction);
    const confirmedExtraction = await confirmKeyInfoVersionInTransaction(tx, {
      userId: input.userId,
      paperId: input.paperId,
      extractionId: extraction.id,
      confirmedAt: input.confirmedAt,
      allowedStatuses: OPEN_KEY_INFO_DRAFT_STATUSES,
    });

    const paper = await tx.paper.update({
      where: { id: input.paperId },
      data: prepared.paperData,
    });

    return { paper, extraction: confirmedExtraction, prepared };
  });
}
