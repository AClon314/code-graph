/** Copy-target resolution and the short success animation shared by toolbar/keys. */
import type { AiDocument, AiRankingOptions, CopyMode } from "../ai-context";
import { buildAiContext, buildRankingContext } from "../ai-context";
import { bundleFromGraph } from "../graph/neighborhood";
import type { GraphViewData, GraphViewNode, SymbolBundle } from "../graph/types";
import type { GraphViewHandle } from "../graph/view-handle";
import type { StatusState } from "../state/code-graph";
import { activeJumpRow, type JumpRow } from "./symbol";
import { copyToolbar } from "./toolbar";

export interface CopyTarget {
  row: JumpRow | null;
  context: AiDocument | null;
}

/** Use the selection, or rank the graph when no node is active. */
export function copyTargetFor(
  graph: GraphViewData | null,
  selectedNode: GraphViewNode | null,
  selectionBundle: SymbolBundle | null,
  workspaceRoot: string,
  project: string,
  ranking: AiRankingOptions = {},
): CopyTarget {
  const rootNode = graph?.nodes.find((node) => node.id === graph.root) ?? graph?.nodes[0] ?? null;
  const node = selectedNode ?? rootNode;
  const bundle =
    selectionBundle ??
    (selectedNode && graph && node ? (bundleFromGraph(graph, node.id) ?? null) : null);
  return {
    row: activeJumpRow(node, bundle),
    context: selectedNode
      ? buildAiContext(bundle, selectedNode, workspaceRoot, project)
      : buildRankingContext(graph, workspaceRoot, project, ranking),
  };
}

export interface CopyFlash {
  success(): void;
}

/** Increment a token; the capsule restarts its CSS animation per token. */
export function createCopyFlash(onFlash: () => void): CopyFlash {
  return {
    success() {
      onFlash();
    },
  };
}

interface CopyModeOptions {
  mode: CopyMode;
  /** `{MD}` follows the MDjson panel: JSON when the panel is in JSON mode. */
  aiFormat?: "markdown" | "json";
  view: GraphViewHandle | undefined;
  renderer: string;
  target: CopyTarget;
  workspaceRoot: string;
  status: StatusState;
  flash: CopyFlash;
}

export async function copyGraphMode({
  mode,
  aiFormat = "markdown",
  view,
  renderer,
  target,
  workspaceRoot,
  status,
  flash,
}: CopyModeOptions): Promise<boolean> {
  const copied = await copyToolbar({
    mode,
    aiFormat,
    view,
    renderer,
    row: target.row,
    workspaceRoot,
    context: target.context,
    status,
  });
  if (copied) flash.success();
  return copied;
}
