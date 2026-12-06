import { connection } from "next/server";
import { MARKETS } from "@/lib/market-hours";
import { errorMessage } from "@/providers/http";
import { yahooChart } from "@/providers/yahoo";

interface IndexQuote {
  symbol: string;
  price: number | null;
  changePct: number | null;
  asOf: string | null;
  error?: string;
}

/** Cotización de los índices (Ibovespa, S&P 500, Nasdaq) vía Yahoo Finance, con la misma caché que los precios. */
export async function GET() {
  await connection();
  const indices = await Promise.all(
    MARKETS.map(async (m): Promise<IndexQuote> => {
      try {
        const meta = (await yahooChart(m.symbol, "range=1d&interval=1d")).meta ?? {};
        const price = typeof meta.regularMarketPrice === "number" && meta.regularMarketPrice > 0 ? meta.regularMarketPrice : null;
        const prev = meta.chartPreviousClose ?? meta.previousClose ?? null;
        return {
          symbol: m.symbol,
          price,
          changePct: price !== null && prev ? ((price - prev) / prev) * 100 : null,
          asOf: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
        };
      } catch (e) {
        return { symbol: m.symbol, price: null, changePct: null, asOf: null, error: errorMessage(e) };
      }
    }),
  );
  return Response.json({ indices }, { headers: { "cache-control": "no-store" } });
}
