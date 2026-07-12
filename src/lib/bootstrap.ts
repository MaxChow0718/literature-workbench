import { prisma } from "@/lib/prisma";
import { getSessionUserId } from "@/lib/auth";

const DEFAULT_EMAIL = "local@literature-workbench.local";

const defaultTags = [
  ["理论基础", "#7c3aed"],
  ["研究方法", "#0f766e"],
  ["实证研究", "#2563eb"],
  ["综述文献", "#d97706"],
  ["核心文献", "#dc2626"],
] as const;

const defaultFolders = [
  ["待读文献", "#0f766e"],
  ["论文综述", "#7c3aed"],
  ["理论机制", "#d97706"],
] as const;

const defaultStyles = [
  ["APA", "apa", "{{authors}} ({{year}}). {{title}}. {{journal}}."],
  ["MLA", "mla", "{{authors}}. \"{{title}}.\" {{journal}}, {{year}}."],
  ["Chicago", "chicago", "{{authors}}. {{year}}. \"{{title}}.\" {{journal}}."],
  ["GB/T 7714", "gbt7714", "{{authors}}. {{title}}[J]. {{journal}}, {{year}}."],
] as const;

export async function ensureUserDefaults(user: { id: string; name: string; defaultWorkspaceId?: string | null }) {
  let workspace = user.defaultWorkspaceId
    ? await prisma.workspace.findUnique({ where: { id: user.defaultWorkspaceId } })
    : null;

  if (!workspace) {
    workspace =
      (await prisma.workspace.findFirst({
        where: { ownerId: user.id, name: "个人工作区" },
      })) ??
      (await prisma.workspace.create({
        data: {
          ownerId: user.id,
          name: "个人工作区",
          description: "MVP 默认个人文献库，后续可扩展为课题组协作空间。",
        },
      }));
    await prisma.user.update({ where: { id: user.id }, data: { defaultWorkspaceId: workspace.id } });
  }

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
    update: { role: "owner" },
    create: { workspaceId: workspace.id, userId: user.id, role: "owner" },
  });

  await Promise.all([
    ...defaultTags.map(([name, color]) =>
      prisma.tag.upsert({
        where: { userId_name: { userId: user.id, name } },
        update: { workspaceId: workspace.id },
        create: { userId: user.id, workspaceId: workspace.id, name, color },
      }),
    ),
    ...defaultStyles.map(([name, styleType, template], index) =>
      prisma.citationStyle.upsert({
        where: { userId_name: { userId: user.id, name } },
        update: {},
        create: {
          userId: user.id,
          name,
          styleType,
          template,
          isDefault: index === 0,
        },
      }),
    ),
    prisma.glossaryTerm.upsert({
      where: {
        userId_sourceTerm_targetLang: {
          userId: user.id,
          sourceTerm: "urban spatial structure",
          targetLang: "zh",
        },
      },
      update: {},
      create: {
        userId: user.id,
        sourceTerm: "urban spatial structure",
        targetTerm: "城市空间结构",
        sourceLang: "en",
        targetLang: "zh",
      },
    }),
  ]);

  for (const [name, color] of defaultFolders) {
    const existing = await prisma.folder.findFirst({
      where: { userId: user.id, parentId: null, name },
    });
    if (existing) {
      await prisma.folder.update({ where: { id: existing.id }, data: { workspaceId: workspace.id } });
    } else {
      await prisma.folder.create({ data: { userId: user.id, workspaceId: workspace.id, name, color } });
    }
  }

  return workspace;
}

export async function getDefaultUser() {
  const user = await prisma.user.upsert({
    where: { email: DEFAULT_EMAIL },
    update: {},
    create: {
      name: "本地科研用户",
      email: DEFAULT_EMAIL,
    },
  });

  await ensureUserDefaults(user);
  return user;
}

export async function getCurrentUser() {
  const sessionUserId = await getSessionUserId();
  if (sessionUserId) {
    const sessionUser = await prisma.user.findUnique({ where: { id: sessionUserId } });
    if (sessionUser) {
      await ensureUserDefaults(sessionUser);
      return sessionUser;
    }
  }
  return getDefaultUser();
}

export async function getDefaultUserId() {
  const user = await getCurrentUser();
  return user.id;
}

export async function getCurrentWorkspaceId() {
  const user = await getCurrentUser();
  const workspace = await ensureUserDefaults(user);
  return workspace.id;
}
