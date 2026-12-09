import { expect, test } from "bun:test";

import {
  createViewportInput,
  isPanAction,
  zoomDirectionFor,
} from "../src/lib/actions/viewport-input";

function fakeFrames() {
  let next = 1;
  const pending = new Map<number, FrameRequestCallback>();
  return {
    requestFrame(callback: FrameRequestCallback): number {
      const id = next++;
      pending.set(id, callback);
      return id;
    },
    cancelFrame(id: number): void {
      pending.delete(id);
    },
    run(now: number): void {
      const first = pending.entries().next().value as
        | [number, FrameRequestCallback]
        | undefined;
      if (!first) throw new Error("no pending frame");
      pending.delete(first[0]);
      first[1](now);
    },
    get size(): number {
      return pending.size;
    },
  };
}

test("held arrows pan after the clock-establishing frame", () => {
  const frames = fakeFrames();
  const panned: Array<[number, number]> = [];
  const input = createViewportInput({
    panScreen: (dx, dy) => panned.push([dx, dy]),
    zoomBy: () => {},
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  });

  input.startPan("ArrowLeft");
  frames.run(1_000);
  expect(panned).toEqual([]);
  frames.run(1_100);
  expect(panned).toEqual([[24, 0]]);
  frames.run(1_200);
  expect(panned).toEqual([
    [24, 0],
    [24, 0],
  ]);
});

test("orthogonal held arrows combine into a diagonal pan", () => {
  const frames = fakeFrames();
  const panned: Array<[number, number]> = [];
  const input = createViewportInput({
    panScreen: (dx, dy) => panned.push([dx, dy]),
    zoomBy: () => {},
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  });

  input.startPan("ArrowLeft");
  input.startPan("ArrowDown");
  frames.run(1_000);
  frames.run(1_100);
  expect(panned).toEqual([[24, -24]]);
});

test("held zoom keys scale continuously and release stops the loop", () => {
  const frames = fakeFrames();
  const zoomed: number[] = [];
  const input = createViewportInput({
    panScreen: () => {},
    zoomBy: (factor) => zoomed.push(factor),
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
  });

  expect(input.startZoom("zoom-in")).toBe(true);
  frames.run(1_000);
  frames.run(1_100);
  expect(zoomed[0]).toBeCloseTo(Math.exp(0.075), 6);
  input.endKey("+");
  expect(frames.size).toBe(0);
  expect(input.startZoom("fit")).toBe(false);
});

test("pan and zoom action helpers stay explicit", () => {
  expect(isPanAction("pan-up")).toBe(true);
  expect(isPanAction("zoom-in")).toBe(false);
  expect(zoomDirectionFor("zoom-in")).toBe("in");
  expect(zoomDirectionFor("zoom-out")).toBe("out");
  expect(zoomDirectionFor("fit")).toBeNull();
});
