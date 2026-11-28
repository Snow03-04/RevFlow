"use client";

import { useState, useTransition } from "react";
import { Banknote, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enableLiveUpsellsAction } from "@/lib/connections/actions";

export function LiveUpsells({ id, enabled }: { id: string; enabled: boolean }) {
  const [pending, start] = useTransition();
  const [active, setActive] = useState(enabled);
  const [error, setError] = useState("");
  return <div className="pt-1">
    <Button variant="ghost" size="sm" className="h-7 px-0 text-xs text-muted-foreground" disabled={pending || active}
      onClick={() => start(async () => {
        setError("");
        try {
          const result = await enableLiveUpsellsAction(id);
          if (result.ok) setActive(true); else setError(result.error || "Tenta novamente.");
        } catch { setError("Não foi possível ativar. Tenta novamente."); }
      })}>
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Banknote className="h-3.5 w-3.5" />}
      {active ? "Upsells ao vivo ativos" : "Ativar upsells ao vivo"}
    </Button>
    {error && <p role="status" className="text-xs text-destructive">{error}</p>}
  </div>;
}
