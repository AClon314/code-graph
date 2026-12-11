/**
 * Renderer-independent graph actions.
 *
 * Cameras differ per runtime (D3 transform, terminal offset/scale, Fresh text
 * viewport), but the user's intent must not. Keep the edge click contract here
 * so web and terminal adapters cannot drift into separate behaviours.
 */
export interface EdgeClick {
  /** Edge that is active after the click. */
  selectedEdgeId: string;
  /** First click activates; a second click on the same edge reveals an endpoint. */
  reveal: boolean;
}

export function clickEdge(selectedEdgeId: string, edgeId: string): EdgeClick {
  return {
    selectedEdgeId: edgeId,
    reveal: selectedEdgeId === edgeId,
  };
}

export type EdgeEndpoint = "source" | "target";

/** Pick the endpoint that an edge click selected after camera reveal. */
export function revealedEndpoint(
  edge: { source: string; target: string },
  endpoint: EdgeEndpoint,
): string {
  return endpoint === "source" ? edge.source : edge.target;
}
