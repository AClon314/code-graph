/** Imperative camera/export surface of GraphView and OrchgraphView. */
export interface GraphViewHandle {
  fit(): void;
  center?(): void;
  panScreen?(dx: number, dy: number): void;
  zoomBy?(factor: number): void;
  focusNode?(id: string): void;
  snapshotSvg?(): SVGSVGElement | null | Promise<SVGSVGElement | null>;
  copy?(): Promise<void>;
}
