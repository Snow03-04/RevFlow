import { Suspense } from "react";
import Link from "next/link";
import { ArrowUpRight, Globe2, MessagesSquare, Trophy, Users } from "lucide-react";
import { AdminGlobe } from "@/components/admin/admin-globe";
import globeStyles from "@/components/admin/admin-globe.module.css";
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
  await requireAdmin();
  const result = await readRanking(createAdminClient(), period).catch(() => null);
  return result ? <RankingBoard data={result} /> : <RankingError />;
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ view?: string; period?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const management = params.view === "gestao" || params.view === "apoio";
  const globe = params.view === "globo";
  const period = rankingPeriod(params.period);
  const periodQuery = period === "today" ? "" : "period=" + period;
  const withPeriod = periodQuery ? "&" + periodQuery : "";
  return <div className={globe ? globeStyles.shell : styles.shell}>
    <header className={styles.header + " " + globeStyles.tabs}>
      <div>
        <Link href="/dashboard" aria-label="RevFlow" className={styles.wordmark} prefetch={false}><Logo /></Link>
        <nav aria-label="Administração">
          <Link href={periodQuery ? "/admin?"+periodQuery : "/admin"} prefetch={false} aria-current={!management && !globe ? "page" : undefined}>
            <Trophy size={15}/>Classificação
          </Link>
          <Link href={"/admin?view=gestao"+withPeriod} prefetch={false} aria-current={params.view === "gestao" ? "page" : undefined}>
            <Users size={16}/>Utilizadores
          </Link>
          <Link href={"/admin?view=apoio"+withPeriod} prefetch={false} aria-current={params.view === "apoio" ? "page" : undefined}>
            <MessagesSquare size={16}/>Apoio
          </Link>
          <Link href={"/admin?view=globo"+withPeriod} prefetch={false} aria-current={globe ? "page" : undefined}>
            <Globe2 size={16}/>Globo Priv
          </Link>
        </nav>
        <Link href="/dashboard" prefetch={false} aria-label="Dashboard" className={styles.back}><span>Dashboard</span><ArrowUpRight size={15}/></Link>
      </div>
    </header>
    {globe ? <AdminGlobe /> : management ? <Management support={params.view === "apoio"} /> :
      <Suspense key={period} fallback={<RankingLoading />}><Results period={period} /></Suspense>}
  </div>;
}
