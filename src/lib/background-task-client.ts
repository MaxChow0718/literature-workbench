export type ClientBackgroundTaskKind =
  | "paper_import"
  | "ocr"
  | "ai_analysis"
  | "metadata_repair"
  | "knowledge_rebuild"
  | "review_generation";

export async function startBackgroundTask(input: {
  kind: ClientBackgroundTaskKind;
  title: string;
  paperId?: string;
  totalItems?: number;
  resultUrl?: string;
}) {
  try {
    const response = await fetch("/api/background-tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) return null;
    const data = await response.json();
    refreshBackgroundTasks();
    return typeof data.task?.id === "string" ? data.task.id : null;
  } catch {
    // Progress reporting must never block the underlying upload, OCR or AI action.
    return null;
  }
}

export function refreshBackgroundTasks() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("lw-background-tasks-refresh"));
}
