"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useJson, usePortfolio } from "@/components/data";
import { ErrorState, Skeleton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { usePrivacy } from "@/components/privacy";
import { useStandalone } from "@/components/standalone";
import { ACCOUNTS } from "@/lib/accounts";
import type { BemValue } from "@/lib/bens";
import { summarizeByAccount } from "@/lib/by-account";
import { isoDateSP, isoToBr } from "@/lib/dates";
import { fmtBRL, fmtMoneyInt, fmtPct, fmtPrice, fmtQty, fmtSignedBRL, fmtTime, signClass } from "@/lib/format";
import type { ReceivedSummary } from "@/lib/received";
import type { Position } from "@/lib/types";

/**
 * Informe de la cartera completa pensado para imprimir o guardar como PDF (diálogo del navegador).
 * Con ?imprimir=1 abre el diálogo solo, apenas cargan los datos.
 */
export default function Relatorio() {
  const { data, error } = usePortfolio();
  const bens = useJson<{ asOf: string | null; items: BemValue[] }>("/api/bens");
  const received = useJson<{ imported: boolean; summary?: ReceivedSummary }>("/api/received");
  const { hidden } = usePrivacy();
  const printed = useRef(false);
  const standalone = useStandalone();
  const today = isoDateSP();

  // Nombre del archivo al guardar: el navegador usa el título de la página al momento de imprimir.
  useEffect(() => {
    let prev = document.title;
    const before = () => {
      prev = document.title;
      document.title = `Carteira ${isoToBr(today).replaceAll("/", "-")}`;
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
  }, [today]);

  const ready = !!data && !bens.isLoading && !received.isLoading;
  useEffect(() => {
    if (!ready || printed.current || standalone) return;
    if (new URLSearchParams(window.location.search).get("imprimir") !== "1") return;
    printed.current = true;
    // Deja pintar la página (y cargar las fuentes) antes de abrir el diálogo.
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [ready, standalone]);

  if (!data && error) return <ErrorState message={error.message} />;
  if (!data) return <Skeleton className="h-96" />;

  const usd = data.indicators.find((i) => i.id === "usd" && i.value > 0);
  const ars = data.indicators.find((i) => i.id === "brlArs" && i.value > 0);
  const accounts = summarizeByAccount(data.positions, ACCOUNTS);
  const bensItems = bens.data?.items ?? [];
  const bensTotal = bensItems.reduce((s, b) => s + b.value, 0);
  const summary = received.data?.summary;

  const byClass = data.byClass.map((c) => ({
    ...c,
    positions: data.positions.filter((p) => p.asset.class === c.class).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
  }));

  return (
    <div className="report mx-auto max-w-[1000px] text-[13px] print:max-w-none print:text-[10.5px]">
      {/* Acciones (no salen en el PDF) */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/ativos" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink-2">
          <Icon name="chevron" className="h-4 w-4 rotate-90" strokeWidth={2} />
          Voltar
        </Link>
        {standalone ? (
          <p className="max-w-[260px] text-right text-xs text-ink-3">
            No app instalado não dá para salvar em PDF. Abra esta página no navegador para exportar.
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
          O modo privado está ativo: os valores também saem ocultos no PDF. Desative o olho no Resumo para exportar com valores.
        </p>
      )}

      {/* Encabezado */}
      <header className="border-b border-line-strong pb-4">
        <div className="eyebrow">Relatório da carteira</div>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight print:text-[20px]">Carteira de investimentos</h1>
          <div className="num text-xs text-ink-3">
            {isoToBr(today)} · cotações das {fmtTime(data.generatedAt)}
          </div>
        </div>
      </header>

      {/* Resumen */}
      <section className="avoid-break mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Kpi label="Valor atual" value={fmtBRL(data.total)} sub={[usd && fmtMoneyInt("US$", data.total / usd.value), ars && fmtMoneyInt("AR$", data.total * ars.value)].filter(Boolean).join(" · ")} />
        <Kpi label="Investido" value={fmtBRL(data.invested)} />
        <Kpi label="Ganho de capital" value={fmtSignedBRL(data.gain)} tone={data.gain} />
        <Kpi label="Variação" value={fmtPct(data.gainPct)} tone={data.gainPct} sub={summary ? `Proventos 12m ${fmtBRL(summary.last12m)}` : undefined} />
      </section>

      {/* Por clase y por cuenta */}
      <div className="mt-6 grid gap-6 sm:grid-cols-[1.4fr_1fr] print:grid-cols-[1.4fr_1fr]">
        <section className="avoid-break">
          <h2 className="report-h2">Alocação por classe</h2>
          <table className="report-table">
            <thead>
              <tr>
                <th>Classe</th>
                <th className="hidden text-right sm:table-cell print:table-cell">Ativos</th>
                <th className="text-right">Valor</th>
                <th className="text-right">%</th>
                <th className="text-right">Variação</th>
              </tr>
            </thead>
            <tbody>
              {data.byClass.map((c) => (
                <tr key={c.class}>
                  <td>
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: `var(--c-${c.class})` }} />
                    <span className="sm:hidden print:hidden">{c.label.replace("Fundos Imobiliários", "FIIs")}</span>
                    <span className="hidden sm:inline print:inline">{c.label}</span>
                  </td>
                  <td className="num hidden text-right sm:table-cell print:table-cell">{c.count}</td>
                  <td className="num text-right">{fmtBRL(c.value)}</td>
                  <td className="num text-right">{fmtPct(c.weight, 1, false)}</td>
                  <td className={`num text-right ${signClass(c.gainPct)}`}>{fmtPct(c.gainPct, 1)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td>Total</td>
                <td className="num hidden text-right sm:table-cell print:table-cell">{data.positions.length}</td>
                <td className="num text-right">{fmtBRL(data.total)}</td>
                <td className="num text-right">100%</td>
                <td className={`num text-right ${signClass(data.gainPct)}`}>{fmtPct(data.gainPct, 1)}</td>
              </tr>
            </tbody>
          </table>
        </section>
        <div className="space-y-6">
          <section className="avoid-break">
            <h2 className="report-h2">Por conta</h2>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Conta</th>
                  <th className="text-right">Valor</th>
                  <th className="text-right">%</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.label}</td>
                    <td className="num text-right">{fmtBRL(a.value)}</td>
                    <td className="num text-right">{fmtPct(a.weight, 1, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {bensItems.length > 0 && (
            <section className="avoid-break">
              <h2 className="report-h2">Patrimônio total</h2>
              <table className="report-table">
                <tbody>
                  <tr>
                    <td>Investimentos</td>
                    <td className="num text-right">{fmtBRL(data.total)}</td>
                  </tr>
                  <tr>
                    <td>Bens (casa e carros)</td>
                    <td className="num text-right">{fmtBRL(bensTotal)}</td>
                  </tr>
                  <tr className="font-semibold">
                    <td>Total</td>
                    <td className="num text-right">{fmtBRL(data.total + bensTotal)}</td>
                  </tr>
                </tbody>
              </table>
            </section>
          )}
        </div>
      </div>

      {/* Posiciones por clase */}
      <h2 className="report-h2 mt-8">Posições</h2>
      <div className="space-y-6">
        {byClass.map((c) => (
          <section key={c.class} className="class-block">
            <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-line-strong pb-1">
              <h3 className="flex items-center gap-2 text-[14px] font-semibold print:text-[12px]">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: `var(--c-${c.class})` }} />
                {c.label}
              </h3>
              <div className="num text-xs text-ink-3">
                {fmtBRL(c.value)} · {fmtPct(c.weight, 1, false)} da carteira
              </div>
            </div>
            <div className="-mx-1 overflow-x-auto print:mx-0 print:overflow-visible">
              <table className="report-table fixed-cols min-w-[640px] print:min-w-0">
                <colgroup>
                  <col style={{ width: "27%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "11%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Ativo</th>
                    <th className="text-right">Qtd</th>
                    <th className="text-right">Preço médio</th>
                    <th className="text-right">Preço atual</th>
                    <th className="text-right">Valor</th>
                    <th className="text-right">Variação</th>
                    <th className="text-right">% carteira</th>
                  </tr>
                </thead>
                <tbody>
                  {c.positions.map((p) => (
                    <PositionRow key={p.asset.ticker} p={p} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      <footer className="mt-8 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-3 print:text-[9px]">
        Variação: preço atual × preço médio, sem proventos. Valores em reais; dólar pela PTAX e peso argentino pelo câmbio oficial.
        {data.positionsAsOf && (
          <>
            {" "}
            Posições da B3 em{" "}
            {Object.entries(data.positionsAsOf)
              .map(([id, d]) => `${isoToBr(d)} (${ACCOUNTS.find((a) => a.id === id)?.label ?? id})`)
              .join(" · ")}
            .
          </>
        )}
      </footer>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: number | null }) {
  return (
    <div>
      <div className="text-xs text-ink-3">{label}</div>
      <div className={`num mt-0.5 text-lg font-semibold tracking-tight print:text-[15px] ${tone !== undefined ? signClass(tone) : ""}`}>{value}</div>
      {sub && <div className="num mt-0.5 text-[11px] text-ink-3">{sub}</div>}
    </div>
  );
}

function PositionRow({ p }: { p: Position }) {
  const manual = p.status === "manual";
  return (
    <tr>
      <td>
        <div className="font-medium">{p.asset.ticker}</div>
        {p.asset.name && <div className="truncate text-[11px] text-ink-3 print:text-[8.5px]">{p.asset.name}</div>}
      </td>
      <td className="num text-right">{manual ? "—" : fmtQty(p.asset.quantity)}</td>
      <td className="num text-right">{p.asset.avg_price && !manual ? fmtPrice(p.asset.avg_price) : "—"}</td>
      <td className="num text-right">{manual ? "—" : fmtPrice(p.price)}</td>
      <td className="num text-right font-medium">{fmtBRL(p.value)}</td>
      <td className={`num text-right ${signClass(p.gainPct)}`}>{fmtPct(p.gainPct, 1)}</td>
      <td className="num text-right">{fmtPct(p.weight, 1, false)}</td>
    </tr>
  );
}
