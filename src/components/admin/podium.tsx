import type { CSSProperties } from "react";
import type { RankedAccount } from "@/lib/admin/ranking";
import s from "./ranking.module.css";

const metals = [
  ["#fff7ce", "#ffcf63", "#a2671c", "#432902"],
  ["#f3fcff", "#c3dbf9", "#647da2", "#18273f"],
  ["#ffdbc4", "#fc9d71", "#9d4929", "#3b190e"],
];

// Each face, beveled rim and pair of laurel branches shares one material.
function Medal({ place }: { place: number }) {
  const [light, mid, deep, dark] = metals[place - 1];
  const id = "medal-" + place;
  const chrome = "url(#" + id + ")";
  const face = "url(#" + id + "-face)";
  return <svg viewBox="0 0 220 166" aria-hidden="true" className={s.medal}>
    <defs>
      <linearGradient id={id} x1="0" x2=".8" y1="0" y2="1">
        {[deep, light, mid, deep, light, mid, deep].map((c, i) => <stop key={i} offset={i / 6} stopColor={c}/>)}
      </linearGradient>
      <radialGradient id={id+"-face"} cx=".37" cy=".21" r=".86">
        <stop stopColor={mid} stopOpacity=".42"/><stop offset=".62" stopColor={dark}/><stop offset="1" stopColor={deep}/>
      </radialGradient>
      <g id={id+"-laurel"} stroke={mid} strokeWidth=".65" fill={chrome}>
        <path d="M101 154Q28 143 33 65" fill="none" strokeWidth="1.7"/>
        {Array.from({ length: 9 }, (_, i) => {
          const t = i / 9;
          const x = 101*(1-t)**2 + 56*t*(1-t) + 33*t*t;
          const y = 154*(1-t)**2 + 286*t*(1-t) + 65*t*t;
          const angle = -79 + 84*t;
          return <g key={i} transform={"translate("+x+" "+y+") rotate("+angle+") scale("+(1-i*.03)+")"}>
            <path d="M0 0Q-16 -5 -18 -23Q-4 -18 0 0Z"/>
            <path d="M0 -3Q2 -19 13 -25Q13 -12 0 -3Z" opacity=".92"/>
          </g>;
        })}
        <path d="M33 76Q25 57 40 42Q43 60 33 76Z"/>
      </g>
    </defs>
    <use href={"#"+id+"-laurel"}/><use href={"#"+id+"-laurel"} transform="translate(220 0) scale(-1 1)"/>
    <circle cx="110" cy="87" r="55" fill={dark} stroke={chrome} strokeWidth="6"/>
    <circle cx="110" cy="87" r="49" fill={face} stroke={light} strokeWidth=".9"/>
    <circle cx="110" cy="87" r="45" stroke={mid} strokeDasharray="1 3.4" strokeWidth="2" fill="none" opacity=".75"/>
    <text x="110" y="111" textAnchor="middle" fill={chrome} stroke={light} strokeWidth=".65" fontFamily="Georgia,serif" fontSize="76" fontWeight="bold">{place}</text>
    {place === 1 && <g fill={chrome} stroke={light} strokeWidth="1">
      <path d="M83 11L98 21L110 4L122 21L137 11L131 34H89Z"/>
      <path d="M89 37H131V41H89Z"/>
      <circle cx="83" cy="10" r="2.7"/><circle cx="110" cy="4" r="3"/><circle cx="137" cy="10" r="2.7"/>
    </g>}
    <path d="M151 35L154 51L169 54L154 57L151 73L148 57L132 54L148 51Z" fill={light} className={s.glint}/>
  </svg>;
}

export function Podium({ accounts, format, onPick, hidden }: {
  accounts: RankedAccount[]; format: (n: number) => string; onPick: (row: RankedAccount) => void; hidden: boolean;
}) {
  const winners = accounts.filter(row => row.place && row.place <= 3);
  return <section className={s.stage} aria-label="Pódio de faturação">
    <div className={s.orbits} aria-hidden="true"><i/><i/><i/></div>
    <div className={s.dust} aria-hidden="true">{Array.from({ length: 54 }, (_, i) =>
      <i key={i} style={{ left: (i * 37.43 % 100)+"%", top: (i * i * 4.77 % 100)+"%",
        animationDelay: -(i % 13)*.45+"s", animationDuration: 4+i%5+"s" }}/>)}</div>
    {winners.length > 0 ? <div className={s.winners} data-count={winners.length}>
      {winners.map(row => {
        const place = row.place!;
        return <button type="button" key={place} data-place={place} className={s.winner}
          aria-label={place+"º lugar, "+row.name+". "+(hidden ? "" : "Faturação "+format(row.figures!.revenue)+", lucro "+format(row.figures!.profit)+". ")+"Ver lojas"} onClick={() => onPick(row)}
          style={{ "--metal": metals[place-1][1], "--shade": metals[place-1][2] } as CSSProperties}>
          <div className={s.insignia}><Medal place={place} /></div>
          <span className={s.winnerName}>{row.name}</span>
          <strong className={s.amount} data-long={!hidden && row.figures!.revenue >= 10000}>{format(row.figures!.revenue)}</strong>
          <span className={s.podiumProfit} data-tone={hidden || !row.figures!.profit ? undefined : row.figures!.profit>0?"gain":"loss"}>
            <span>Lucro</span><strong>{format(row.figures!.profit)}</strong>
          </span>
          <span className={s.plinth} aria-hidden="true"><i/><b/></span>
        </button>;
      })}
    </div> : <div className={s.noPodium}>{accounts.some(a => a.figures) ? "Ainda não há faturação positiva neste período." : "Sem dados para classificar neste período."}</div>}
    {!hidden && winners.length > 0 && <span className={s.stageLabel} aria-hidden="true">Top {winners.length}</span>}
  </section>;
}
