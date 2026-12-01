/** Daily revenue milestones, expressed in the currency displayed by the view. */
/** The three daily totals that get a cinematic sequence instead of the regular celebration. */
export type RevenueScene = "boat" | "city" | "forest";
export type RevenueMilestone = { amount: number; major: boolean; energy: number; scene?: RevenueScene };
const SCENES: Record<number, RevenueScene> = { 5000: "boat", 10000: "city", 20000: "forest" };
export const REVENUE_MILESTONE_KEY = "revflow.revenue-milestones.v1";
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function revenueMilestone(amount: number): RevenueMilestone {
  const major = amount <= 10_000 || amount % 5_000 === 0;
  const scene = SCENES[amount];
  return { amount, major, energy: major ? Math.min(16, amount <= 10_000 ? amount / 1000 : 10 + (amount - 10_000) / 5000) : 3, ...(scene ? { scene } : {}) };
}

export function revenueMilestoneScope(account: string, day: string, currency: string, stores: string[], basis = "total") {
  return JSON.stringify([account, day, currency, [...stores].sort(), basis]);
}

/** Seed on entry/filter changes; never celebrate historical totals or a refund's recovery twice.
 * Only compact high-water marks live on this device. No requests, timers or database writes. */
export function createRevenueMilestoneTracker(storage?: Storage) {
  let scope = "", high = 0;
  const memory = new Map<string, number>();
  function read(): Record<string, number> {
    try {
      const saved = JSON.parse(storage?.getItem(REVENUE_MILESTONE_KEY) || "{}");
      if (!saved || Array.isArray(saved) || typeof saved !== "object") return {};
      return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value % 1000 === 0)) as Record<string, number>;
    } catch { return {}; }
  }
  function save(key: string, value: number, saved: Record<string, number>) {
    memory.set(key, value);
    if (memory.size > 80) memory.delete(memory.keys().next().value!);
    if (saved[key] === value) return;
    delete saved[key];
    const entries = Object.entries(saved).slice(-79);
    try { storage?.setItem(REVENUE_MILESTONE_KEY, JSON.stringify(Object.fromEntries([...entries, [key, value]]))); } catch { /* Private browsing: memory still deduplicates. */ }
  }
  return {
    reset() { scope = ""; },
    observe(key: string, value: number, visible = true): RevenueMilestone[] {
      if (!key || !Number.isFinite(value)) { scope = ""; return []; }
      const reached = Math.floor(Math.max(0, value) / 1000) * 1000;
      const saved = read();
      const previous = Math.max(high, memory.get(key) || 0, saved[key] || 0);
      if (scope !== key) {
        scope = key; high = Math.max(reached, memory.get(key) || 0, saved[key] || 0);
        save(key, high, saved);
        return [];
      }
      high = Math.max(previous, reached);
      save(key, high, saved);
      if (!visible || reached <= previous) return [];
      // Normal crossings all get their moment. A large reconciliation is coalesced to its
      // strongest milestone instead of blocking the screen with minutes of old celebrations.
      if ((reached - previous) / 1000 > 20) {
        const major = Math.floor(reached / 5000) * 5000;
        return [revenueMilestone(major > previous ? major : reached)];
      }
      return Array.from({ length: (reached - previous) / 1000 }, (_, i) => revenueMilestone(previous + (i + 1) * 1000));
    },
  };
}

/** Several thresholds crossed by one event: a cinematic sequence prevails over the regular
 * celebrations around it, so one sale never plays two moments on top of each other. */
export function prevailingMilestones(moments: RevenueMilestone[]): RevenueMilestone[] {
  const scenes = moments.filter(moment => moment.scene);
  return scenes.length ? [scenes[scenes.length - 1]] : moments;
}

/** The next cinematic total above `value`, to prepare its sound and scene ahead of the sale. */
export function nextRevenueScene(value: number): number | null {
  for (const amount of Object.keys(SCENES).map(Number).sort((a, b) => a - b)) if (amount > value) return amount;
  return null;
}
