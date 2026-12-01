/**
 * The revenue figure's presentation hold.
 *
 * A sale that crosses 5 000, 10 000 or 20 000 is stored and counted like any other. Only what
 * the screen draws waits: the figure stays on the picture from before that sale while the
 * milestone sequence plays, and returns to the real total (including whatever arrived meanwhile)
 * when the sequence ends. Nothing here touches orders, totals or the network.
 */
export type HeldPicture = { rev: number; byStore: Record<string, { rev: number; n: number }>; roas: number | null; aov: number | null };

export function createPresentationHold(now: () => number = () => Date.now()) {
  let picture: HeldPicture | null = null, until = 0;
  return {
    get active() { if (picture && now() > until) picture = null; return picture !== null; },
    /** Freeze on `before`. A watchdog releases it by itself: the counters can never stay stuck. */
    begin(before: HeldPicture, maxMs: number) { if (!picture) { picture = before; until = now() + maxMs; } },
    /** What to draw for the real picture. */
    shown<T extends HeldPicture>(real: T): T { return this.active ? { ...real, ...picture! } : real; },
    release(): boolean { const was = picture !== null; picture = null; return was; },
  };
}
