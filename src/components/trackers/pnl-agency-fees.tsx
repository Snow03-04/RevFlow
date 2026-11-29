"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { savePnlMonthOverride } from "@/lib/trackers/actions";
import { Button } from "@/components/ui/button";
import { PctCell } from "./cells";

/** Agency assumptions stay editable while imported sales remain read-only. */
export function PnlAgencyFees({ year, month, feeFb, feeGoogle, overrideFb, overrideGoogle }: {
  year: number;
  month: number;
  feeFb: number;
  feeGoogle: number;
  overrideFb: number | null;
  overrideGoogle: number | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState({ feeFb, feeGoogle });
  const edited = useRef(false);
  const [saving, startSave] = useTransition();
  const [message, setMessage] = useState("");
  const dirty = draft.feeFb !== feeFb || draft.feeGoogle !== feeGoogle;
  const valid = [draft.feeFb, draft.feeGoogle].every(value => Number.isFinite(value) && value >= 0 && value <= 1);

  useEffect(() => {
    if (!edited.current) setDraft({ feeFb, feeGoogle });
  }, [feeFb, feeGoogle]);

  function change(patch: Partial<typeof draft>) {
    const next = { ...draft, ...patch };
    edited.current = next.feeFb !== feeFb || next.feeGoogle !== feeGoogle;
    setDraft(next);
    setMessage("");
  }

  function save() {
    if (!valid || !dirty || saving) return;
    setMessage("");
    startSave(async () => {
      try {
        const result = await savePnlMonthOverride({
          year, month,
          // Preserve inheritance for the agency the merchant did not change.
          agency_fee_fb: draft.feeFb === feeFb ? overrideFb : draft.feeFb,
          agency_fee_google: draft.feeGoogle === feeGoogle ? overrideGoogle : draft.feeGoogle,
        });
        if (!result.ok) {
          setMessage(result.error ?? "Não foi possível guardar as taxas.");
          return;
        }
        edited.current = false;
        setMessage("Taxas guardadas. Mês recalculado.");
        // Participation totals are calculated per store on the server. Refresh
        // those amounts too; changing only the visible percentages is not enough.
        router.refresh();
      } catch {
        setMessage("Não foi possível guardar as taxas. Tenta novamente.");
      }
    });
  }

  return (
    <form onSubmit={event => { event.preventDefault(); save(); }} className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <fieldset disabled={saving} className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Agency Fee FB
          <PctCell value={draft.feeFb} step="0.01" onChange={value => change({ feeFb: value })} />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Agency Fee Google
          <PctCell value={draft.feeGoogle} step="0.01" onChange={value => change({ feeGoogle: value })} />
        </label>
        <Button type="submit" variant="outline" size="sm" disabled={!dirty || !valid || saving}>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {saving ? "A guardar…" : "Guardar taxas"}
        </Button>
      </fieldset>
      <span className="text-xs text-muted-foreground">Aplicam-se a todas as lojas neste mês.</span>
      <span role="status" className="text-xs text-muted-foreground">
        {!valid ? "Indica taxas entre 0% e 100%." : message}
      </span>
    </form>
  );
}
