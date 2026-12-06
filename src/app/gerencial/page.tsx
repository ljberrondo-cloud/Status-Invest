"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePortfolio } from "@/components/data";
import { ErrorState, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { usePrivacy } from "@/components/privacy";
import { useStandalone } from "@/components/standalone";
import { isoToBr } from "@/lib/dates";
import { fmtBRL, fmtPct, fmtTime, signClass } from "@/lib/format";
import {
  LATEST_REPORT,
  SINAL_LABEL,
  type AnaliseAtivo,
  type Sinal,
} from "@/lib/gerencial";
import { fundamentos } from "@/lib/fundamentos";
import type { Position } from "@/lib/types";

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

const SINAL_CLS: Record<Sinal, string> = {
  positivo: "bg-pos-bg text-pos",
  neutro: "bg-surface-2 text-ink-2",
  atencao: "bg-warn-bg text-warn",
  negativo: "bg-neg-bg text-neg",
};

/**
 * Resumen gerencial mensual: análisis cualitativo de cada activo (data/relatorios) combinado con
 * los valores en vivo de la cartera. Pensado para imprimir/guardar como PDF; con ?imprimir=1 abre el diálogo solo.
 */
export default function Gerencial() {
  const { data, error } = usePortfolio();
  const { hidden } = usePrivacy();
  const printed = useRef(false);
  const standalone = useStandalone();
  const r = LATEST_REPORT;
  const [ano, mes] = r.mes.split("-").map(Number);
  const mesLabel = `${MESES[mes - 1]} de ${ano}`;

  useEffect(() => {
    let prev = document.title;
    const before = () => {
      prev = document.title;
      document.title = `Resumo gerencial ${String(mes).padStart(2, "0")}-${ano}`;
    };
    const after = () => {
      document.title = prev;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [ano, mes]);

  useEffect(() => {
    if (!data || printed.current || standalone) return;
    if (new URLSearchParams(window.location.search).get("imprimir") !== "1")
      return;
    printed.current = true;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [data, standalone]);

  if (!data && error) return <ErrorState message={error.message} />;
  if (!data) return <Skeleton className="h-96" />;

  const byTicker = new Map(data.positions.map((p) => [p.asset.ticker, p]));
  const count = { positivo: 0, neutro: 0, atencao: 0, negativo: 0 } as Record<
    Sinal,
    number
  >;
  const weightBy = {
    positivo: 0,
    neutro: 0,
    atencao: 0,
    negativo: 0,
  } as Record<Sinal, number>;
  for (const a of r.ativos) {
    count[a.sinal]++;
    for (const t of a.tickers)
      weightBy[a.sinal] += byTicker.get(t)?.weight ?? 0;
  }

  // Agrupa los análisis por clase, en el orden de la cartera (mayor peso primero).
  const classOf = (a: AnaliseAtivo) =>
    a.tickers.map((t) => byTicker.get(t)?.asset.class).find(Boolean);
  const ORDER = ["acciones", "fiis", "etfs", "cripto", "tesouro", "renta_fija", "fondos", "otros"];
  const groups = [...data.byClass]
    .sort((x, y) => ORDER.indexOf(x.class) - ORDER.indexOf(y.class))
    .map((c) => ({
      ...c,
      label:
        c.class === "tesouro"
          ? "Renda fixa e Tesouro"
          : c.class === "fondos"
            ? "Previdência e FGTS"
            : c.label,
      items: r.ativos
        .filter((a) => classOf(a) === c.class)
        .map((a) => ({
          a,
          ps: a.tickers
            .map((t) => byTicker.get(t))
            .filter((p): p is Position => !!p),
        }))
        .sort((x, y) => sum(y.ps) - sum(x.ps)),
    }))
    .filter((g) => g.items.length > 0)
    // Grupos que juntan varias clases (renta fija + Tesouro, previdencia + FGTS): totales de sus ítems.
    .map((g) => ({
      ...g,
      value: g.items.reduce((s, i) => s + sum(i.ps), 0),
      weight: g.items.reduce(
        (s, i) => s + i.ps.reduce((w, p) => w + (p.weight ?? 0), 0),
        0,
      ),
    }));

  return (
    <div className="report mx-auto max-w-[1000px] text-[13px] print:max-w-none print:text-[10.5px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/ativos"
          className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink-2"
        >
          <Icon name="chevron" className="h-4 w-4 rotate-90" strokeWidth={2} />
          Voltar
        </Link>
        {standalone ? (
          <p className="max-w-[260px] text-right text-xs text-ink-3">
            No app instalado não dá para salvar em PDF. Use o PDF do email ou abra a página no navegador.
          </p>
        ) : (
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white shadow-[var(--shadow)] hover:opacity-90"
          >
            <Icon name="download" className="h-4 w-4" strokeWidth={2} />
            Salvar em PDF
          </button>
        )}
      </div>
      {hidden && (
        <p className="mb-4 rounded-xl bg-warn-bg px-4 py-2.5 text-sm text-warn print:hidden">
          O modo privado está ativo: os valores também saem ocultos no PDF.
          Desative o olho no Resumo para exportar com valores.
        </p>
      )}

      <header className="border-b border-line-strong pb-4">
        <div className="eyebrow">Resumo gerencial</div>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight print:text-[20px]">
            Análise da carteira · {mesLabel}
          </h1>
          <div className="num text-xs text-ink-3">
            Pesquisa até {isoToBr(r.dataBase)} · valores das{" "}
            {fmtTime(data.generatedAt)}
          </div>
        </div>
      </header>

      {/* Sumario ejecutivo */}
      <section className="avoid-break mt-5">
        <h2 className="report-h2">Sumário executivo</h2>
        <ul className="space-y-2 leading-relaxed text-ink-2">
          {r.sumario.map((s, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent print:mt-[5px]" />
              <span>{s}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
          {(Object.keys(SINAL_LABEL) as Sinal[]).map((s) => (
            <div key={s} className={`rounded-xl px-3 py-2.5 ${SINAL_CLS[s]}`}>
              <div className="text-[11px] font-medium uppercase tracking-wide opacity-80">
                {SINAL_LABEL[s]}
              </div>
              <div className="num mt-0.5 text-base font-semibold">
                {count[s]} {count[s] === 1 ? "análise" : "análises"}
              </div>
              <div className="num text-[11px] opacity-80">
                {fmtPct(weightBy[s], 1, false)} da carteira
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Macro */}
      <section className="avoid-break mt-7 grid gap-5 sm:grid-cols-[1.3fr_1fr] print:grid-cols-[1.3fr_1fr]">
        <div>
          <h2 className="report-h2">Cenário macro</h2>
          <p className="leading-relaxed text-ink-2">{r.macro.resumo}</p>
        </div>
        <div>
          <h2 className="report-h2">Projeções (Focus)</h2>
          <table className="report-table">
            <thead>
              <tr>
                <th>Indicador</th>
                <th className="text-right">2026</th>
                <th className="text-right">2027</th>
                <th className="text-right">2028</th>
              </tr>
            </thead>
            <tbody>
              {r.macro.indicadores.map((i) => (
                <tr key={i.label}>
                  <td>{i.label}</td>
                  <td className="num text-right">{i.a2026}</td>
                  <td className="num text-right">{i.a2027}</td>
                  <td className="num text-right">{i.a2028}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.macro.nota && (
            <p className="mt-1.5 text-[11px] text-ink-3">{r.macro.nota}</p>
          )}
          <Fontes fontes={r.macro.fontes} />
        </div>
      </section>

      {/* Análisis por clase y activo */}
      {groups.map((g) => (
        <section key={g.class} className="mt-8 print:break-before-auto">
          <div className="avoid-break">
            <h2 className="report-h2 flex items-baseline justify-between gap-3">
              <span>
                <span
                  className="mr-1.5 inline-block h-2 w-2 rounded-full"
                  style={{ background: `var(--c-${g.class})` }}
                />
                {g.label}
              </span>
              <span className="num text-[11px] font-normal normal-case tracking-normal text-ink-3">
                {fmtBRL(g.value)} · {fmtPct(g.weight, 1, false)}
              </span>
            </h2>
            {r.classes[g.class] && (
              <p className="mb-3 leading-relaxed text-ink-2">
                {r.classes[g.class]}
              </p>
            )}
            <AtivoCard a={g.items[0].a} ps={g.items[0].ps} />
          </div>
          <div className="mt-3 space-y-3">
            {g.items.slice(1).map(({ a, ps }) => (
              <AtivoCard key={a.tickers.join("-")} a={a} ps={ps} />
            ))}
          </div>
        </section>
      ))}

      {/* Para acompañar */}
      <section className="avoid-break mt-8">
        <h2 className="report-h2">Para acompanhar no próximo mês</h2>
        <ul className="grid gap-x-6 gap-y-1.5 text-ink-2 sm:grid-cols-2 print:grid-cols-2">
          {r.acompanhar.map((s, i) => (
            <li key={i} className="flex gap-2">
              <Icon
                name="check"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                strokeWidth={2.25}
              />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mt-8 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-3">
        {r.aviso}
      </footer>
    </div>
  );
}

function sum(ps: Position[]) {
  return ps.reduce((s, p) => s + (p.value ?? 0), 0);
}

function AtivoCard({ a, ps }: { a: AnaliseAtivo; ps: Position[] }) {
  const value = sum(ps);
  const weight = ps.reduce((s, p) => s + (p.weight ?? 0), 0);
  const single = ps.length === 1 ? ps[0] : null;
  const rows: [string, string | undefined][] = [
    ["Resultados", a.resultados],
    ["Composição", a.composicao],
    ["Vacância", a.vacancia],
    ["Alavancagem", a.alavancagem],
    ["2027/2028", a.perspectivas],
    ["Riscos", a.riscos],
  ];
  return (
    <article className="avoid-break rounded-xl border border-line bg-surface p-4 print:rounded-lg print:p-3">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold tracking-tight print:text-[12.5px]">
              {a.tickers.join(" · ")}
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-4 print:text-[9.5px] ${SINAL_CLS[a.sinal]}`}
            >
              {SINAL_LABEL[a.sinal]}
            </span>
          </div>
          <div className="text-xs text-ink-3">{a.setor}</div>
        </div>
        <div className="num text-right text-xs text-ink-3">
          <span className="font-medium text-ink">{fmtBRL(value)}</span> ·{" "}
          {fmtPct(weight, 1, false)}
          {single?.gainPct != null && (
            <>
              {" · "}
              <span className={signClass(single.gainPct)}>
                {fmtPct(single.gainPct, 1)}
              </span>
            </>
          )}
        </div>
      </header>
      <p className="mt-2 leading-relaxed text-ink-2">{a.tese}</p>
      {single && <CvmLine p={single} />}
      <dl className="mt-2.5 grid gap-x-4 gap-y-1.5 sm:grid-cols-[110px_1fr] print:grid-cols-[92px_1fr]">
        {rows
          .filter(([, v]) => !!v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="pt-px text-[11px] font-semibold uppercase tracking-wide text-ink-3 print:text-[9px]">
                {k}
              </dt>
              <dd className="leading-relaxed">{v}</dd>
            </div>
          ))}
      </dl>
      <Fontes fontes={a.fontes} />
    </article>
  );
}

const d = (n: number | null, dec = 1) => (n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec }));

/** Indicadores con el precio de hoy y el último balance/informe entregado a la CVM. */
function CvmLine({ p }: { p: Position }) {
  const f = fundamentos(p.asset.ticker, p.asset.class, p.price);
  if (!f) return null;
  const parts =
    f.tipo === "empresa"
      ? [`P/L ${d(f.pl)}`, `P/VP ${d(f.pvp, 2)}`, `ROE ${d(f.roe)}%`, ...(f.divPl != null ? [`Dív. líq./PL ${d(f.divPl, 2)}×`] : []), `balanço ${isoToBr(f.ref)}`]
      : [`P/VP ${d(f.pvp, 2)}`, `VP/cota R$ ${d(f.vpCota, 2)}`, ...(f.vacancia != null ? [`vacância ${d(f.vacancia)}%`] : []), `informe ${f.ref.slice(5)}/${f.ref.slice(0, 4)}`];
  return (
    <div className="num mt-2 rounded-md bg-surface-2 px-2.5 py-1.5 text-[11.5px] text-ink-2 print:text-[9.5px]">
      <span className="font-semibold text-ink-3">CVM hoje · </span>
      {parts.join(" · ")}
    </div>
  );
}

function Fontes({ fontes }: { fontes: { titulo: string; url: string }[] }) {
  if (!fontes.length) return null;
  return (
    <p className="mt-2 text-[11px] leading-relaxed text-ink-3 print:text-[8.5px]">
      Fontes:{" "}
      {fontes.map((f, i) => (
        <span key={f.url}>
          {i > 0 && " · "}
          <a
            href={f.url}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-2 hover:text-ink-2"
          >
            {f.titulo}
          </a>
        </span>
      ))}
    </p>
  );
}

