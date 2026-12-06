/**
 * Yahoo Finance (API de gráficos v8, JSON, sin clave) para B3: cotizaciones, índices, historial
 * diario y proventos ya pagados. Reemplaza a brapi, cuyo plan gratis (1.000 pedidos/mes) no alcanza.
 * No es una API oficial: si deja de responder, la app usa el último snapshot y lo avisa.
 */
import { config, QUOTES_TAG, SLOW_TAG } from "@/lib/config";
import type { Asset, DividendEvent, ProviderError, Quote } from "@/lib/types";
import { errorMessage, fetchJson, withRetry } from "./http";
import type { DividendProvider, PriceProvider, ProviderResult } from "./types";

const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; carteira-dashboard/1.0)" };
/** Pedidos simultáneos a Yahoo (son por ticker). */
const CONCURRENCY = 6;

export interface YahooChart {
  chart?: {
    result?:
      | {
          meta?: {
            symbol?: string;
            currency?: string;
            regularMarketPrice?: number | null;
            chartPreviousClose?: number | null;
            previousClose?: number | null;
            regularMarketTime?: number | null;
            fiftyTwoWeekLow?: number | null;
            fiftyTwoWeekHigh?: number | null;
          };
          timestamp?: number[] | null;
          indicators?: { quote?: { close?: (number | null)[] | null }[] };
          events?: { dividends?: Record<string, { amount?: number; date?: number }> };
        }[]
      | null;
    error?: { code?: string; description?: string } | null;
  };
}

type ChartResult = NonNullable<NonNullable<YahooChart["chart"]>["result"]>[number];

const finite = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? n : null);
const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);

export const isB3 = (a: Asset) =>
  a.provider ? a.provider === "yahoo" || a.provider === "brapi" : ["acciones", "fiis", "etfs"].includes(a.class);

/** PETR4 → PETR4.SA. Índices (^BVSP) y símbolos con sufijo quedan igual. */
export function yahooSymbol(ticker: string): string {
  const t = ticker.trim().toUpperCase();
  return t.startsWith("^") || t.includes(".") ? t : `${t}.SA`;
}

/** Pide el gráfico; si el primer host falla, prueba el segundo. */
export async function yahooChart(symbol: string, query: string, slow = false): Promise<ChartResult> {
  let last: unknown;
  for (const host of HOSTS) {
    try {
      const j = await withRetry(() =>
        fetchJson<YahooChart>(`${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`, {
          revalidate: slow ? config.slowRevalidate : config.quotesRevalidate,
          tags: slow ? [SLOW_TAG, "yahoo-slow"] : [QUOTES_TAG, "yahoo"],
          headers: HEADERS,
        }),
      );
      const r = j.chart?.result?.[0];
      if (!r?.meta) throw new Error(j.chart?.error?.description ?? "Ticker sem dados no Yahoo");
      return r;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export function mapYahooQuote(ticker: string, r: ChartResult): Quote | null {
  const m = r.meta ?? {};
  const price = finite(m.regularMarketPrice);
  if (price === null || price <= 0) return null;
  if (m.currency && m.currency !== "BRL") return null; // sólo se valúa en reales
  const prev = finite(m.chartPreviousClose) ?? finite(m.previousClose);
  return {
    ticker: ticker.toUpperCase(),
    price,
    previousClose: prev !== null && prev > 0 ? prev : null,
    changePct: prev !== null && prev > 0 ? ((price - prev) / prev) * 100 : null,
    asOf: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : new Date().toISOString(),
    source: "yahoo",
    kind: "market",
  };
}

/** Proventos por cota ya anunciados con data ex (Yahoo no informa fecha de pago ni tipo). */
export function mapYahooDividends(ticker: string, r: ChartResult): DividendEvent[] {
  return Object.values(r.events?.dividends ?? {})
    .filter((d) => typeof d.amount === "number" && d.amount > 0 && typeof d.date === "number")
    .map((d) => ({ ticker: ticker.toUpperCase(), label: "PROVENTO", rate: d.amount as number, exDate: day(d.date as number), paymentDate: null }))
    .sort((a, b) => (a.exDate ?? "").localeCompare(b.exDate ?? ""));
}

/** Corre `fn` sobre cada ticker con un máximo de pedidos simultáneos. */
async function eachTicker<T>(tickers: string[], fn: (t: string) => Promise<T>) {
  const ok = new Map<string, T>();
  const failed: { ticker: string; message: string }[] = [];
  let i = 0;
  const worker = async () => {
    while (i < tickers.length) {
      const t = tickers[i++];
      try {
        ok.set(t, await fn(t));
      } catch (e) {
        failed.push({ ticker: t, message: errorMessage(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tickers.length) }, worker));
  return { ok, failed };
}

function groupErrors(provider: string, failed: { ticker: string; message: string }[]): ProviderError[] {
  const byMsg = new Map<string, string[]>();
  for (const f of failed) byMsg.set(f.message, [...(byMsg.get(f.message) ?? []), f.ticker]);
  return [...byMsg].map(([message, tickers]) => ({ provider, message, tickers }));
}

export const yahooProvider: PriceProvider = {
  id: "yahoo",
  supports: isB3,
  async getQuotes(assets): Promise<ProviderResult> {
    const tickers = [...new Set(assets.map((a) => a.ticker.toUpperCase()))];
    const { ok, failed } = await eachTicker(tickers, async (t) => {
      const q = mapYahooQuote(t, await yahooChart(yahooSymbol(t), "range=1d&interval=1d"));
      if (!q) throw new Error("Cotação inválida no Yahoo");
      return q;
    });
    return { quotes: [...ok.values()], errors: groupErrors("Yahoo Finance", failed) };
  },
};

export const yahooDividendProvider: DividendProvider = {
  id: "yahoo-dividends",
  supports: isB3,
  async getDividends(assets) {
    const tickers = [...new Set(assets.map((a) => a.ticker.toUpperCase()))];
    const { ok, failed } = await eachTicker(tickers, async (t) =>
      mapYahooDividends(t, await yahooChart(yahooSymbol(t), "range=2y&interval=1mo&events=div", true)),
    );
    return { events: [...ok.values()].flat(), errors: groupErrors("Yahoo Finance (proventos)", failed) };
  },
};
