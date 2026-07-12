import assert from "node:assert/strict";
import { test } from "node:test";
import {
  KeyInfoLifecycleConflict,
  confirmKeyInfoVersionInTransaction,
  confirmOpenKeyInfoDraft,
  invalidateKeyInfoForPaperInTransaction,
  rejectOpenKeyInfoSuggestion,
  replaceOpenKeyInfoDraft,
} from "../src/lib/key-info-lifecycle.mjs";

class FakePrisma {
  constructor(seed = {}) {
    this.state = structuredClone({
      keyInfoExtractions: seed.keyInfoExtractions ?? [],
      aiSuggestions: seed.aiSuggestions ?? [],
      papers: seed.papers ?? [],
    });
    this.nextId = 1;
    this.failNextConfirmClaim = false;
  }

  async $transaction(operation) {
    const working = structuredClone(this.state);
    const tx = createTransactionClient(working, this);
    const result = await operation(tx);
    this.state = working;
    return result;
  }
}

function createTransactionClient(state, owner) {
  return {
    keyInfoExtraction: {
      findFirst: async ({ where, orderBy }) => {
        const matches = state.keyInfoExtractions.filter((item) => matchesWhere(item, where));
        if (orderBy?.createdAt === "desc") matches.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return matches[0] ? structuredClone(matches[0]) : null;
      },
      updateMany: async ({ where, data }) => {
        if (owner.failNextConfirmClaim && data.status === "confirmed") {
          owner.failNextConfirmClaim = false;
          return { count: 0 };
        }
        let count = 0;
        for (const item of state.keyInfoExtractions) {
          if (!matchesWhere(item, where)) continue;
          Object.assign(item, structuredClone(data));
          count += 1;
        }
        return { count };
      },
      create: async ({ data }) => {
        const item = {
          id: `generated-key-info-${owner.nextId++}`,
          confirmedAt: null,
          createdAt: `2026-07-12T00:00:${String(owner.nextId).padStart(2, "0")}.000Z`,
          ...structuredClone(data),
        };
        state.keyInfoExtractions.push(item);
        return structuredClone(item);
      },
    },
    aiSuggestion: {
      findFirst: async ({ where, orderBy }) => {
        const matches = state.aiSuggestions.filter((item) => matchesWhere(item, where));
        if (orderBy?.createdAt === "desc") matches.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return matches[0] ? structuredClone(matches[0]) : null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const item of state.aiSuggestions) {
          if (!matchesWhere(item, where)) continue;
          Object.assign(item, structuredClone(data));
          count += 1;
        }
        return { count };
      },
      create: async ({ data }) => {
        const item = {
          id: `generated-suggestion-${owner.nextId++}`,
          createdAt: `2026-07-12T00:01:${String(owner.nextId).padStart(2, "0")}.000Z`,
          ...structuredClone(data),
        };
        state.aiSuggestions.push(item);
        return structuredClone(item);
      },
    },
    paper: {
      update: async ({ where, data }) => {
        const paper = state.papers.find((item) => matchesWhere(item, where));
        if (!paper) throw new Error("Paper not found");
        Object.assign(paper, structuredClone(data));
        return structuredClone(paper);
      },
    },
  };
}

function matchesWhere(item, where = {}) {
  return Object.entries(where).every(([field, expected]) => {
    const actual = item[field];
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if (Array.isArray(expected.in) && !expected.in.includes(actual)) return false;
      if (Array.isArray(expected.notIn) && expected.notIn.includes(actual)) return false;
      if (Object.hasOwn(expected, "not") && actual === expected.not) return false;
      return true;
    }
    return actual === expected;
  });
}

function baseState() {
  return {
    papers: [{ id: "paper-1", title: "Original title", mainFindings: null }],
    keyInfoExtractions: [
      {
        id: "confirmed-1",
        userId: "user-1",
        workspaceId: "workspace-1",
        paperId: "paper-1",
        resultJson: JSON.stringify({ mainFindings: "confirmed finding" }),
        status: "confirmed",
        createdAt: "2026-07-10T00:00:00.000Z",
      },
      {
        id: "draft-1",
        userId: "user-1",
        workspaceId: "workspace-1",
        paperId: "paper-1",
        resultJson: JSON.stringify({ mainFindings: "old draft" }),
        status: "needs_review",
        createdAt: "2026-07-11T00:00:00.000Z",
      },
    ],
    aiSuggestions: [
      {
        id: "suggestion-1",
        userId: "user-1",
        paperId: "paper-1",
        type: "key_info_extraction",
        content: "old draft",
        status: "pending",
      },
    ],
  };
}

test("replacing a draft preserves the confirmed version and leaves one open draft", async () => {
  const prisma = new FakePrisma(baseState());
  const first = await replaceOpenKeyInfoDraft(prisma, {
    userId: "user-1",
    workspaceId: "workspace-1",
    paperId: "paper-1",
    resultJson: JSON.stringify({ mainFindings: "new draft" }),
    suggestion: { reason: "regenerated" },
  });

  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "confirmed-1").status, "confirmed");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").status, "superseded");
  assert.deepEqual(
    prisma.state.keyInfoExtractions.filter((item) => ["pending", "needs_review"].includes(item.status)).map((item) => item.id),
    [first.extraction.id],
  );
  assert.equal(prisma.state.aiSuggestions.find((item) => item.id === "suggestion-1").status, "superseded");
  assert.equal(first.suggestion.status, "pending");

  const second = await replaceOpenKeyInfoDraft(prisma, {
    userId: "user-1",
    workspaceId: "workspace-1",
    paperId: "paper-1",
    resultJson: JSON.stringify({ mainFindings: "newest draft" }),
  });
  assert.deepEqual(
    prisma.state.keyInfoExtractions.filter((item) => ["pending", "needs_review"].includes(item.status)).map((item) => item.id),
    [second.extraction.id],
  );
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === first.extraction.id).status, "superseded");
  assert.deepEqual(
    prisma.state.aiSuggestions.filter((item) => item.status === "pending").map((item) => item.id),
    [second.suggestion.id],
  );
  assert.equal(second.suggestion.content, JSON.stringify({ mainFindings: "newest draft" }));
});

test("confirming an open draft atomically supersedes the old confirmed version", async () => {
  const prisma = new FakePrisma(baseState());
  const confirmation = await confirmOpenKeyInfoDraft(prisma, {
    userId: "user-1",
    paperId: "paper-1",
    extractionId: "draft-1",
    confirmedAt: new Date("2026-07-12T08:00:00.000Z"),
    prepare(extraction) {
      const payload = JSON.parse(extraction.resultJson);
      return { paperData: { mainFindings: payload.mainFindings }, marker: "prepared-inside-transaction" };
    },
  });

  assert.equal(confirmation.extraction.id, "draft-1");
  assert.equal(confirmation.prepared.marker, "prepared-inside-transaction");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").status, "confirmed");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "confirmed-1").status, "superseded");
  assert.equal(prisma.state.papers[0].mainFindings, "old draft");
  assert.equal(prisma.state.aiSuggestions[0].status, "accepted");
});

test("rejecting a KeyInfo suggestion atomically rejects the open draft and preserves confirmed data", async () => {
  const prisma = new FakePrisma(baseState());
  const rejected = await rejectOpenKeyInfoSuggestion(prisma, {
    userId: "user-1",
    suggestionId: "suggestion-1",
  });

  assert.equal(rejected.suggestion.status, "rejected");
  assert.equal(rejected.extraction.id, "draft-1");
  assert.equal(prisma.state.aiSuggestions.find((item) => item.id === "suggestion-1").status, "rejected");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").status, "rejected");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "confirmed-1").status, "confirmed");
  assert.equal(prisma.state.papers[0].mainFindings, null);
});

test("cleanup invalidation supersedes every replaceable KeyInfo slot and its pending suggestion in one transaction", async () => {
  const prisma = new FakePrisma(baseState());
  await prisma.$transaction((tx) =>
    invalidateKeyInfoForPaperInTransaction(tx, {
      userId: "user-1",
      paperId: "paper-1",
      supersedeConfirmed: true,
      mutate: (lifecycleTx) => lifecycleTx.paper.update({ where: { id: "paper-1" }, data: { mainFindings: null } }),
    }),
  );

  assert.deepEqual(
    prisma.state.keyInfoExtractions.map((item) => item.status),
    ["superseded", "superseded"],
  );
  assert.equal(prisma.state.aiSuggestions[0].status, "superseded");
  assert.equal(prisma.state.papers[0].mainFindings, null);
});

test("safety repair can invalidate a contaminated confirmed slot and create one review draft", async () => {
  const prisma = new FakePrisma(baseState());
  const replacement = await replaceOpenKeyInfoDraft(prisma, {
    userId: "user-1",
    workspaceId: "workspace-1",
    paperId: "paper-1",
    resultJson: JSON.stringify({ mainFindings: "repaired candidate" }),
    status: "needs_review",
    supersedeConfirmed: true,
    mutate: (tx) => tx.paper.update({ where: { id: "paper-1" }, data: { mainFindings: null } }),
  });

  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "confirmed-1").status, "superseded");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").status, "superseded");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === replacement.extraction.id).status, "needs_review");
  assert.equal(prisma.state.papers[0].mainFindings, null);
});

test("maintenance confirmation uses the same one-confirmed-version rule", async () => {
  const prisma = new FakePrisma(baseState());
  await prisma.$transaction((tx) =>
    confirmKeyInfoVersionInTransaction(tx, {
      userId: "user-1",
      paperId: "paper-1",
      extractionId: "draft-1",
      resultJson: JSON.stringify({ mainFindings: "maintained finding" }),
    }),
  );

  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").status, "confirmed");
  assert.equal(prisma.state.keyInfoExtractions.find((item) => item.id === "confirmed-1").status, "superseded");
  assert.equal(JSON.parse(prisma.state.keyInfoExtractions.find((item) => item.id === "draft-1").resultJson).mainFindings, "maintained finding");
});

test("historical, rejected, and missing versions cannot be confirmed", async () => {
  for (const status of ["superseded", "rejected", "confirmed"]) {
    const seed = baseState();
    seed.keyInfoExtractions.find((item) => item.id === "draft-1").status = status;
    const prisma = new FakePrisma(seed);
    await assert.rejects(
      confirmOpenKeyInfoDraft(prisma, {
        userId: "user-1",
        paperId: "paper-1",
        extractionId: "draft-1",
        prepare: () => ({ paperData: {} }),
      }),
      KeyInfoLifecycleConflict,
    );
    assert.deepEqual(prisma.state, structuredClone(seed));
  }
});

test("an already handled KeyInfo suggestion cannot reject a draft and rolls back", async () => {
  const seed = baseState();
  seed.aiSuggestions[0].status = "accepted";
  const prisma = new FakePrisma(seed);

  await assert.rejects(
    rejectOpenKeyInfoSuggestion(prisma, { userId: "user-1", suggestionId: "suggestion-1" }),
    KeyInfoLifecycleConflict,
  );
  assert.deepEqual(prisma.state, structuredClone(seed));
});

test("a stale draft claim returns a conflict and rolls back the transaction", async () => {
  const seed = baseState();
  const prisma = new FakePrisma(seed);
  prisma.failNextConfirmClaim = true;

  await assert.rejects(
    confirmOpenKeyInfoDraft(prisma, {
      userId: "user-1",
      paperId: "paper-1",
      extractionId: "draft-1",
      prepare: () => ({ paperData: { mainFindings: "must not be saved" } }),
    }),
    KeyInfoLifecycleConflict,
  );
  assert.deepEqual(prisma.state, structuredClone(seed));
});
