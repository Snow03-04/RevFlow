"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Store } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ALL = "all";

/**
 * Global store picker (lives in the dashboard header). Selecting a store — or
 * "Todas as lojas" — writes `?store=<id>` to the URL and pushes a client-side
 * navigation, so the dashboard's keyed <Suspense> swaps to a skeleton and
 * streams the fresh numbers in WITHOUT a full page reload. The selection is read
 * back from the URL, so it survives refreshes and shareable links.
 */
export function StoreSwitcher({
  stores: sourceStores,
  reportingStores,
}: {
  stores: { id: string; label: string }[];
  reportingStores?: { id: string; label: string; sourceIds: string[] }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const reporting = ["/dashboard", "/pnl"].includes(pathname);
  const stores = reporting && reportingStores ? reportingStores : sourceStores;

  // Nothing to switch between until a store is connected.
  if (stores.length === 0) return null;

  const overview = pathname === "/dashboard" && searchParams.get("view") === "stores";
  const selected = searchParams.get("store") ?? ALL;
  const current = overview ? ALL : reporting ? reportingStores?.find(s => s.sourceIds.includes(selected))?.id ?? selected : selected;

  function change(value: string) {
    if (value === current) return;
    const params = new URLSearchParams(searchParams.toString());
    if (overview) params.delete("view");
    if (value === ALL) params.delete("store");
    else params.set("store", value);
    if (pathname.startsWith("/finance/")) { params.delete("campaign"); params.delete("collection"); }
    const qs = params.toString();
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname));
  }

  return (
    <Select value={current} onValueChange={change}>
      <SelectTrigger
        aria-label="Selecionar loja"
        className="h-9 w-[clamp(132px,40vw,190px)] min-w-0 gap-1.5 text-xs data-[pending]:opacity-60 sm:text-sm"
        data-pending={isPending ? "" : undefined}
      >
        <Store className="h-4 w-4 shrink-0 opacity-70" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Todas as lojas</SelectItem>
        {stores.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
