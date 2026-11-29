"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { savePnlMonthOverride } from "@/lib/trackers/actions";
import { PctCell } from "./cells";

type AgencyFees = { feeFb: number; feeGoogle: number };
const validFees = (fees: AgencyFees) => Object.values(fees).every(value => Number.isFinite(value) && value >= 0 && value <= 1);

/** Preview synchronously, coalesce typing, and serialize writes to avoid stale saves. */
export function PnlAgencyFees({ year, month, feeFb, feeGoogle, overrideFb, overrideGoogle, onChange }: {
  year: number; month: number; feeFb: number; feeGoogle: number;
  overrideFb: number | null; overrideGoogle: number | null;
  onChange: (fees: AgencyFees) => void;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState({ feeFb, feeGoogle });
  const [status, setStatus] = useState("Guardado automaticamente.");
  const [error, setError] = useState(false);
  const state = useRef({
    draft: { feeFb, feeGoogle }, baseline: { feeFb, feeGoogle, overrideFb, overrideGoogle },
    revision: 0, savedRevision: 0, inFlight: false, mounted: true, awaitingRefresh: false,
    timer: null as ReturnType<typeof setTimeout> | null,
  });
  const saveRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    const s = state.current;
    if (s.inFlight || s.revision !== s.savedRevision) return;
    // A refresh started by an older save must not roll back a newer edit.
    if (s.awaitingRefresh && (feeFb !== s.baseline.feeFb || feeGoogle !== s.baseline.feeGoogle)) return;
    s.awaitingRefresh = false;
    s.draft = { feeFb, feeGoogle };
    s.baseline = { feeFb, feeGoogle, overrideFb, overrideGoogle };
    setDraft(s.draft);
    onChange(s.draft);
  }, [feeFb, feeGoogle, overrideFb, overrideGoogle, onChange]);

  useEffect(() => {
    const s = state.current;
    s.mounted = true;
    return () => {
      s.mounted = false;
      if (s.timer) clearTimeout(s.timer);
      s.timer = null;
      // Leaving the month must not discard the final debounced edit.
      void saveRef.current();
    };
  }, []);

  async function save() {
    const s = state.current;
    if (s.inFlight || s.revision === s.savedRevision || !validFees(s.draft)) return;
    const revision = s.revision;
    const snapshot = { ...s.draft };
    const values = {
      year, month,
      agency_fee_fb: snapshot.feeFb === s.baseline.feeFb ? s.baseline.overrideFb : snapshot.feeFb,
      agency_fee_google: snapshot.feeGoogle === s.baseline.feeGoogle ? s.baseline.overrideGoogle : snapshot.feeGoogle,
    };
    s.inFlight = true;
    if (s.mounted) { setStatus("A guardar…"); setError(false); }
    try {
      const result = await savePnlMonthOverride(values);
      if (!result.ok) throw new Error(result.error ?? "Não foi possível guardar as taxas.");
      s.savedRevision = revision;
      s.baseline = { ...snapshot, overrideFb: values.agency_fee_fb, overrideGoogle: values.agency_fee_google };
      s.awaitingRefresh = true;
      if (s.mounted && s.revision === revision) {
        setStatus("Guardado automaticamente.");
        router.refresh();
      }
    } catch (failure) {
      if (s.mounted && s.revision === revision) {
        setStatus(failure instanceof Error ? failure.message : "Não foi possível guardar as taxas.");
        setError(true);
      }
    } finally {
      s.inFlight = false;
      if (s.revision !== revision && !s.timer) void saveRef.current();
    }
  }
  saveRef.current = save;

  function change(patch: Partial<AgencyFees>) {
    const s = state.current;
    s.draft = { ...s.draft, ...patch };
    s.revision++;
    setDraft(s.draft);
    setError(false);
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    if (!validFees(s.draft)) { setStatus("Indica taxas entre 0% e 100%."); return; }
    onChange(s.draft);
    setStatus("A guardar…");
    s.timer = setTimeout(() => { s.timer = null; void saveRef.current(); }, 700);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Agency Fee FB
        <PctCell value={draft.feeFb} step="0.01" onChange={value => change({ feeFb: value })} />
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Agency Fee Google
        <PctCell value={draft.feeGoogle} step="0.01" onChange={value => change({ feeGoogle: value })} />
      </label>
      <span className="text-xs text-muted-foreground">Aplicam-se a todas as lojas neste mês.</span>
      <span role="status" className="text-xs text-muted-foreground">{status}</span>
      {error && <button type="button" className="text-xs text-primary underline" onClick={() => void save()}>Tentar novamente</button>}
    </div>
  );
}
