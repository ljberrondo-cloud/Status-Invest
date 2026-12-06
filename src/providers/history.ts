/**
 * Historial de precios diarios y datos fundamentales básicos para el análisis.
 * Yahoo Finance (B3): 1 año de cierres y rango de 52 semanas (sin P/L).
 * CoinGecko: 1 año de cierres en reales.
 */
import { config, SLOW_TAG } from "@/lib/config";
import { fetchJson } from "./http";
import { yahooChart, yahooSymbol } from "./yahoo";

export interface PriceHistory {
  closes: { date: string; close: number }[];
  pe: number | null;
  low52: number | null;
  high52: number | null;
  source: "yahoo" | "coingecko";
}

const finite = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? n : null);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function b3History(ticker: string): Promise<PriceHistory> {
  const r = await yahooChart(yahooSymbol(ticker), "range=1y&interval=1d", true);
  const ts = r.timestamp ?? [];
  const cl = r.indicators?.quote?.[0]?.close ?? [];
  const byDay = new Map<string, number>();
  ts.forEach((t, i) => {
    const c = cl[i];
    if (typeof c === "number" && c > 0) byDay.set(day(t * 1000), Math.round(c * 100) / 100);
  });
  const closes = [...byDay].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
  if (!closes.length) throw new Error("Sem histórico no Yahoo");
  const m = r.meta ?? {};
  return { closes, pe: null, low52: finite(m.fiftyTwoWeekLow), high52: finite(m.fiftyTwoWeekHigh), source: "yahoo" };
}

export async function cryptoHistory(coinId: string): Promise<PriceHistory> {
  const key = config.coingeckoKey;
  const j = await fetchJson<{ prices?: [number, number][] }>(
    `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=brl&days=365&interval=daily`,
    { revalidate: config.slowRevalidate, tags: [SLOW_TAG, "coingecko-history"], headers: key ? { "x-cg-demo-api-key": key } : undefined },
  );
  // Un punto por día (el último del día gana: CoinGecko agrega el precio actual al final).
  const byDay = new Map<string, number>();
  for (const [t, p] of j.prices ?? []) if (p > 0) byDay.set(day(t), p);
  const closes = [...byDay].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
  const last365 = closes.map((c) => c.close);
  return {
    closes,
    pe: null,
    low52: last365.length ? Math.min(...last365) : null,
    high52: last365.length ? Math.max(...last365) : null,
    source: "coingecko",
  };
}
