import { classPctOfInvestable, investableBase, isExcluded } from "./alerts";
import { loadReceived, loadTargets } from "./data-files";
import { isoDateSP } from "./dates";
import { incomeStats } from "./income-stats";
import { getPortfolioData } from "./portfolio-service";
import { buildSignal, type SignalResult } from "./signals";
import { summarize, type TechSummary } from "./technical";
import { CLASS_LABELS, type AssetClass, type ProviderError } from "./types";
import { fundamentos, type Fundamentos } from "./fundamentos";
import { b3History, cryptoHistory, type PriceHistory } from "@/providers/history";
import { errorMessage, isQuotaError, withRetry } from "@/providers/http";

export type { Fundamentos };

export interface AnalysisRow extends SignalResult {
  ticker: string;
  name: string;
  cls: AssetClass;
  classLabel: string;
  value: number | null;
  price: number | null;
  indicators: Pick<TechSummary, "rsi" | "trend" | "ret1m" | "retPeriod" | "points" | "fromHigh"> | null;
  pe: number | null;
  dy: number | null;
  /** Fundamentos de la CVM (último balance o informe del FII). */
  fundamentos: Fundamentos | null;
  /** Cierres para el minigráfico (hasta 60 puntos). */
  spark: number[];
  /** "3 meses" (B3) o "1 año" (cripto). */
  period: string | null;
  /** Fecha del último cierre usado. */
  asOf: string | null;
}

export interface AnalysisResponse {
  rows: AnalysisRow[];
  errors: ProviderError[];
  generatedAt: string;
}

const B3_CLASSES: AssetClass[] = ["acciones", "fiis", "etfs"];

function downsample(v: number[], n = 60): number[] {
  if (v.length <= n) return v;
  const step = (v.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => v[Math.round(i * step)]);
}

export async function getAnalysis(): Promise<AnalysisResponse> {
  const [data, targets, received] = await Promise.all([getPortfolioData(), loadTargets(), loadReceived()]);
  const today = isoDateSP();
  const payments = received?.payments ?? [];
  const classPct = targets ? classPctOfInvestable(data, targets) : {};
  const base = targets ? investableBase(data, targets) : data.total;
  const errors: ProviderError[] = [];

  // Un pedido a la vez por proveedor (CoinGecko limita por minuto; Yahoo no hace falta apurarlo).
  const kind = (p: (typeof data.positions)[number]) => {
    const a = p.asset;
    if (a.provider ? a.provider === "yahoo" || a.provider === "brapi" : B3_CLASSES.includes(a.class)) return "yahoo" as const;
    if (a.provider ? a.provider === "coingecko" : a.class === "cripto") return "coingecko" as const;
    return null;
  };
  const histories = new Map<string, PriceHistory>();
  const queue = async (provider: "yahoo" | "coingecko") => {
    const list = data.positions.filter((x) => kind(x) === provider);
    for (const [i, p] of list.entries()) {
      const a = p.asset;
      try {
        histories.set(a.ticker, await withRetry(() => (provider === "yahoo" ? b3History(a.ticker) : cryptoHistory((a.provider_id ?? a.ticker).toLowerCase()))));
      } catch (e) {
        // Cuota del plan agotada: el resto también fallaría; no seguir pidiendo.
        const rest = isQuotaError(e) ? list.slice(i).map((x) => x.asset.ticker) : [a.ticker];
        errors.push({ provider, message: `Historial: ${errorMessage(e)}`, tickers: rest });
        if (isQuotaError(e)) break;
      }
    }
  };
  await Promise.all([queue("yahoo"), queue("coingecko")]);

  const rows = data.positions.map((p): AnalysisRow => {
    const a = p.asset;
    const h = histories.get(a.ticker) ?? null;
    const closes = h?.closes.map((c) => c.close) ?? [];
    const tech = summarize(closes);
    const excluded = targets ? isExcluded(a.ticker, targets) : false;
    const income = incomeStats(payments, a.ticker, p.price, today, a.class === "fiis");
    const target = targets?.allocation[a.class];
    const cur = classPct[a.class];
    const fund = fundamentos(a.ticker, a.class, p.price);
    const pe = fund?.tipo === "empresa" ? fund.pl : (h?.pe ?? null);
    const sig = buildSignal({
      cls: a.class,
      excluded,
      tech,
      pe,
      pvp: fund?.pvp ?? null,
      roe: fund?.tipo === "empresa" ? fund.roe : null,
      divPl: fund?.tipo === "empresa" ? fund.divPl : null,
      vacancia: fund?.tipo === "fii" ? fund.vacancia : null,
      low52: h?.low52 ?? null,
      high52: h?.high52 ?? null,
      price: p.price,
      dy: income.dy,
      incomeTrend: income.trend,
      weight: p.value !== null && base > 0 && !excluded ? (p.value / base) * 100 : null,
      maxAssetPct: targets?.concentration.max_asset_pct ?? 100,
      classGap: target !== undefined && cur != null ? cur - target : null,
      tolerance: targets?.tolerance_pct ?? 5,
    });
    return {
      ...sig,
      ticker: a.ticker,
      name: a.name ?? a.ticker,
      cls: a.class,
      classLabel: CLASS_LABELS[a.class],
      value: p.value,
      price: p.price,
      indicators: tech ? { rsi: tech.rsi, trend: tech.trend, ret1m: tech.ret1m, retPeriod: tech.retPeriod, points: tech.points, fromHigh: tech.fromHigh } : null,
      pe,
      dy: income.dy,
      fundamentos: fund,
      spark: downsample(closes),
      period: h ? (h.source === "coingecko" ? "1 ano" : "3 meses") : null,
      asOf: h?.closes.at(-1)?.date ?? null,
    };
  });
  rows.sort((x, y) => (y.value ?? 0) - (x.value ?? 0));
  return { rows, errors, generatedAt: new Date().toISOString() };
}
