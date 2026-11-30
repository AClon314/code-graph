/** Reusable success/error pulse for buttons and small action groups. */
export type FlashKind = "ok" | "error";

const FLASH_CLASSES = ["flash-ok", "flash-error"] as const;
const timers = new WeakMap<Element, number>();

/**
 * Restart a flash animation from zero even when the same action succeeds twice
 * in quick succession. The forced layout read is the important part: removing
 * and re-adding the class in one task would otherwise be a no-op.
 */
export function playFlash(
  target: Element | null | undefined,
  kind: FlashKind,
  durationMs = 1500,
): void {
  if (!target) return;
  const previous = timers.get(target);
  if (previous !== undefined) window.clearTimeout(previous);
  for (const name of FLASH_CLASSES) target.classList.remove(name);
  void target.getBoundingClientRect();
  const className = kind === "ok" ? "flash-ok" : "flash-error";
  target.classList.add(className);
  const timer = window.setTimeout(() => {
    target.classList.remove(className);
    timers.delete(target);
  }, durationMs);
  timers.set(target, timer);
}
