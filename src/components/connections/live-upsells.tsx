"use client";

import { useState, useTransition } from "react";
import { Banknote, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enableLiveUpsellsAction, recoverAfterSellsAction } from "@/lib/connections/actions";

export function LiveUpsells({ id, enabled }: { id: string; enabled: boolean }) {
  const [pending, start] = useTransition();
  const [active, setActive] = useState(enabled);
  const [error, setError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [progress, setProgress] = useState({ scanned: 0, verified: 0, absent: 0 });
  const [done, setDone] = useState(false);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  return <div className="pt-1">
    <Button variant="ghost" size="sm" className="h-7 px-0 text-xs text-muted-foreground" disabled={pending || active || recovering}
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
    {active && <div>
      <Button variant="ghost" size="sm" className="h-7 px-0 text-xs text-muted-foreground" disabled={recovering || pending}
        onClick={async () => {
          setRecovering(true); setError(""); setDone(false);
          let next = cursor, total = cursor ? progress : { scanned: 0, verified: 0, absent: 0 };
          setProgress(total);
          if (!cursor) setUnresolved([]);
          try {
            do {
              const result = await recoverAfterSellsAction(id, next);
              if (!("ok" in result)) { setError(result.error || "Não foi possível recuperar o histórico."); return; }
              total = { scanned: total.scanned + result.scanned, verified: total.verified + result.verified, absent: total.absent + result.absent };
              setProgress(total); next = result.cursor; setCursor(next);
              setUnresolved(previous => [...previous, ...result.unresolved]);
            } while (next);
            setDone(true);
          } catch { setError("Ligação interrompida. Continua a recuperação."); }
          finally { setRecovering(false); }
        }}>
        {recovering && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {recovering ? "A recuperar AfterSells…" : cursor ? "Continuar recuperação" : "Recuperar histórico AfterSell"}
      </Button>
      {(recovering || done || progress.scanned > 0) && <p role="status" className="text-xs text-muted-foreground">
        {done ? "Histórico verificado" : "A verificar"}: {progress.scanned} encomendas · {progress.verified - progress.absent} com AfterSell confirmado no RevFlow.
        {progress.absent > 0 && ` ${progress.absent} fora do histórico importado.`}
        {done && progress.scanned > progress.verified && ` ${progress.scanned - progress.verified} sem pagamento AfterSell confirmado.`}
      </p>}
      {done && unresolved.length > 0 && <details className="mt-1 max-w-sm text-xs text-muted-foreground">
        <summary className="cursor-pointer">Ver {unresolved.length} sem pagamento confirmado</summary>
        <ul className="mt-1 max-h-40 space-y-1 overflow-auto">{unresolved.map(item => <li key={item}>{item}</li>)}</ul>
      </details>}
    </div>}
    {error && <p role="status" className="text-xs text-destructive">{error}</p>}
  </div>;
}
