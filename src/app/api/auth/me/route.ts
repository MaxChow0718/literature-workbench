import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentWorkspaceId } from "@/lib/bootstrap";

export async function GET() {
  const user = await getCurrentUser();
  const workspaceId = await getCurrentWorkspaceId();
  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email },
    workspaceId,
  });
}
