<script lang="ts">
  import { onMount } from "svelte";

  import type { LaidOutEdge } from "../graph/layout";

  interface Props {
    edges: LaidOutEdge[];
    transform: { x: number; y: number; k: number };
    dimmed?: boolean;
  }

  let { edges, transform, dimmed = false }: Props = $props();
  let canvas = $state<HTMLCanvasElement | null>(null);
  let frame = 0;

  function cssNumber(name: string, fallback: number): number {
    const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
    return Number.isFinite(value) ? value : fallback;
  }

  function cssColor(name: string, fallback: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  function draw(): void {
    const element = canvas;
    if (!element) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width <= 0 || height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (element.width !== pixelWidth || element.height !== pixelHeight) {
      element.width = pixelWidth;
      element.height = pixelHeight;
    }
    const context = element.getContext("2d");
    if (!context) return;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, element.width, element.height);
    context.setTransform(
      dpr * transform.k,
      0,
      0,
      dpr * transform.k,
      dpr * transform.x,
      dpr * transform.y,
    );
    context.strokeStyle = cssColor("--cg-edge", "#697585");
    context.fillStyle = context.strokeStyle;
    context.lineWidth = cssNumber("--cg-edge-width", 1.5);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalAlpha = dimmed ? cssNumber("--cg-edge-unrelated-opacity", 0.13) : 1;

    for (const edge of edges) {
      if (edge.points.length < 2) continue;
      context.beginPath();
      context.moveTo(edge.points[0].x, edge.points[0].y);
      for (let index = 1; index < edge.points.length; index += 1) {
        context.lineTo(edge.points[index].x, edge.points[index].y);
      }
      context.stroke();

      const end = edge.points[edge.points.length - 1];
      const previous = edge.points[edge.points.length - 2];
      const dx = end.x - previous.x;
      const dy = end.y - previous.y;
      const length = Math.hypot(dx, dy);
      if (length === 0) continue;
      const ux = dx / length;
      const uy = dy / length;
      const px = -uy * 5;
      const py = ux * 5;
      context.beginPath();
      context.moveTo(end.x, end.y);
      context.lineTo(end.x - ux * 10 + px, end.y - uy * 10 + py);
      context.lineTo(end.x - ux * 10 - px, end.y - uy * 10 - py);
      context.closePath();
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function schedule(): void {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }

  $effect(() => {
    // Read every input so panning, zooming, selection and resize redraw.
    void edges;
    void transform.x;
    void transform.y;
    void transform.k;
    void dimmed;
    schedule();
  });

  onMount(() => {
    const observer = new ResizeObserver(schedule);
    if (canvas) observer.observe(canvas);
    const themeObserver = new MutationObserver(schedule);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-code-graph-theme", "data-theme", "class", "style"],
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      themeObserver.disconnect();
    };
  });
</script>

<canvas
  bind:this={canvas}
  class="code-graph-canvas-edges"
  aria-hidden="true"
></canvas>
