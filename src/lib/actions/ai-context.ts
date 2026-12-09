/** Clipboard actions for the MDjson context formats. */
import type { AiDocument } from "../ai-context";
import { writeClipboard } from "../clipboard";
import type { StatusState } from "../state/code-graph";

export async function copyAiContext(
  context: AiDocument | null,
  mode: "markdown" | "json",
  status: StatusState,
): Promise<boolean> {
  status.copy = "";
  status.copyError = "";
  if (!context) {
    status.copyError = "Select a symbol before copying MDjson context.";
    return false;
  }
  try {
    await writeClipboard(
      mode === "json" ? JSON.stringify(context.json, null, 2) : context.markdown,
    );
    status.copy = mode === "json" ? "Copied {MD} JSON" : "Copied {MD} Markdown";
    return true;
  } catch (cause) {
    status.copyError = `Copy failed: ${cause instanceof Error ? cause.message : String(cause)}`;
    return false;
  }
}
