/**
 * Held-key camera input. Arrow keys pan and +/- zoom at a constant rate while
 * the key remains down; the browser's key-repeat is deliberately ignored.
 *
 * The module owns the frame loops so App.svelte only routes key events and the
 * camera callbacks. Scheduling is injectable so the timing rules stay unit
 * testable without a DOM or real animation frames.
 */

export interface ViewportInputOptions {
  panScreen: (dx: number, dy: number) => void;
  zoomBy: (factor: number) => void;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
}

export interface ViewportInput {
  isPanAction(action: string): boolean;
  startPan(key: string): void;
  startZoom(action: string): boolean;
  endKey(key: string): void;
  clear(): void;
}

interface HeldLoop {
  start(): void;
  stop(): void;
}

interface HeldLoopOptions {
  active(): boolean;
  step(dt: number): void;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (handle: number) => void;
}

const PAN_SPEED = 480; // screen pixels per second
const ZOOM_SPEED = 1.5; // exponential zoom factor per second
const MAX_FRAME_GAP = 0.05; // seconds; prevents a background-tab teleport

export function createViewportInput(options: ViewportInputOptions): ViewportInput {
  const heldPanKeys = new Set<string>();
  const heldZoomKeys = new Set<"in" | "out">();
  const requestFrame = options.requestFrame ?? defaultRequestFrame;
  const cancelFrame = options.cancelFrame ?? defaultCancelFrame;

  const panLoop = createHeldLoop({
    active: () => heldPanKeys.size > 0,
    step: (dt) => panHeld(heldPanKeys, dt, options.panScreen),
    requestFrame,
    cancelFrame,
  });
  const zoomLoop = createHeldLoop({
    active: () => heldZoomKeys.size > 0,
    step: (dt) => zoomHeld(heldZoomKeys, dt, options.zoomBy),
    requestFrame,
    cancelFrame,
  });

  function startPan(key: string): void {
    heldPanKeys.add(key);
    panLoop.start();
  }

  function startZoom(action: string): boolean {
    const direction = zoomDirectionFor(action);
    if (!direction) return false;
    heldZoomKeys.add(direction);
    zoomLoop.start();
    return true;
  }

  function endKey(key: string): void {
    if (key.startsWith("Arrow")) {
      heldPanKeys.delete(key);
      if (heldPanKeys.size === 0) panLoop.stop();
      return;
    }
    const zoom = zoomDirectionForKey(key);
    if (!zoom) return;
    heldZoomKeys.delete(zoom);
    if (heldZoomKeys.size === 0) zoomLoop.stop();
  }

  function clear(): void {
    heldPanKeys.clear();
    heldZoomKeys.clear();
    panLoop.stop();
    zoomLoop.stop();
  }

  return {
    isPanAction,
    startPan,
    startZoom,
    endKey,
    clear,
  };
}

/**
 * One rAF loop for a set of held inputs. The first frame only establishes the
 * clock; the keydown-to-frame delay must never become a one-off camera jump.
 */
function createHeldLoop({ active, step, requestFrame, cancelFrame }: HeldLoopOptions): HeldLoop {
  let frame = 0;
  let last = 0;

  function tick(now: number): void {
    if (!active()) {
      frame = 0;
      last = 0;
      return;
    }
    if (last === 0) {
      last = now;
      frame = requestFrame(tick);
      return;
    }
    const dt = Math.min((now - last) / 1000, MAX_FRAME_GAP);
    last = now;
    step(dt);
    frame = requestFrame(tick);
  }

  return {
    start() {
      if (!frame) frame = requestFrame(tick);
    },
    stop() {
      if (frame) cancelFrame(frame);
      frame = 0;
      last = 0;
    },
  };
}

function panHeld(
  keys: ReadonlySet<string>,
  dt: number,
  panScreen: ViewportInputOptions["panScreen"],
): void {
  const distance = PAN_SPEED * dt;
  const dx = (keys.has("ArrowLeft") ? distance : 0) + (keys.has("ArrowRight") ? -distance : 0);
  const dy = (keys.has("ArrowUp") ? distance : 0) + (keys.has("ArrowDown") ? -distance : 0);
  if (dx !== 0 || dy !== 0) panScreen(dx, dy);
}

function zoomHeld(
  keys: ReadonlySet<"in" | "out">,
  dt: number,
  zoomBy: ViewportInputOptions["zoomBy"],
): void {
  const direction = (keys.has("in") ? 1 : 0) + (keys.has("out") ? -1 : 0);
  if (direction !== 0) zoomBy(Math.exp(direction * ZOOM_SPEED * dt));
}

export function isPanAction(action: string): boolean {
  return (
    action === "pan-up" || action === "pan-down" || action === "pan-left" || action === "pan-right"
  );
}

export function zoomDirectionFor(action: string): "in" | "out" | null {
  if (action === "zoom-in") return "in";
  if (action === "zoom-out") return "out";
  return null;
}

function zoomDirectionForKey(key: string): "in" | "out" | null {
  if (key === "+" || key === "=") return "in";
  if (key === "-" || key === "_") return "out";
  return null;
}

function defaultRequestFrame(callback: FrameRequestCallback): number {
  if (typeof requestAnimationFrame !== "function") return 0;
  return requestAnimationFrame(callback);
}

function defaultCancelFrame(handle: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
}
