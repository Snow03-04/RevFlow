import { Suspense } from "react";
import Link from "next/link";
import { ArrowUpRight, Settings2, Trophy } from "lucide-react";
import { Logo } from "@/components/brand";
import { requireAdmin } from "@/lib/billing/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rankingPeriod, type Period } from "@/lib/admin/ranking";
import { readRanking } from "@/lib/admin/ranking-server";
import { RankingBoard, RankingLoading, RankingError } from "@/components/admin/ranking-board";
import { Management } from "./management";
import styles from "@/components/admin/ranking.module.css";

export const metadata = { title: "Administração RevFlow", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

async function Results({ period }: { period: Period }) {
  const result = await readRanking(createAdminClient(), period).catch(() => null);
  return result ? <RankingBoard data={result} /> : <RankingError />;
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ view?: string; period?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const management = params.view === "gestao";
  const period = rankingPeriod(params.period);
  return <div className={management ? styles.management : styles.shell}>
    <header className={styles.header}>
      <div>
        <Link href="/dashboard" className={styles.wordmark}><Logo /></Link>
        <nav aria-label="Administração">
          <Link href="/admin" prefetch={false} aria-current={!management ? "page" : undefined}><Trophy size={15}/>Classificação</Link>
          <Link href="/admin?view=gestao" prefetch={false} aria-current={management ? "page" : undefined}><Settings2 size={16}/>Gestão</Link>
        </nav>
        <Link href="/dashboard" className={styles.back}>Dashboard <ArrowUpRight size={15}/></Link>
      </div>
    </header>
    {management ? <Management /> :
      <Suspense key={period} fallback={<RankingLoading />}><Results period={period} /></Suspense>}
  </div>;
}
