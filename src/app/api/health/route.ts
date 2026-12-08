import { connection } from "next/server";
import { errorMessage } from "@/providers/http";
import { parseFredCpi } from "@/providers/inflation";
import { yahooChart } from "@/providers/yahoo";

/**
 * Estado de la fuente de cotizaciones de B3, sin datos de la cartera (es público, fuera del login).
 * Sirve para confirmar desde afuera que Yahoo responde en el servidor donde corre la app.
 * Con ?fred=1 prueba también la inflación de EE.UU. (FRED) desde este servidor.
 */
async function fred() {
  const t0 = Date.now();
  try {
    const res = await fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS,CPIAUCSL", {
      headers: { accept: "text/csv", "user-agent": "Mozilla/5.0 (compatible; carteira-dashboard/1.0)" },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (!res.ok) return { fred: `HTTP ${res.status}`, ms: Date.now() - t0 };
    const ind = parseFredCpi(await res.text());
    return { fred: ind.length ? "ok" : "sem dados", ms: Date.now() - t0, cpi: ind.map((i) => `${i.id} ${i.value} ${i.date}`) };
  } catch (e) {
    return { fred: errorMessage(e), ms: Date.now() - t0 };
  }
}

export async function GET(req: Request) {
  await connection();
  if (new URL(req.url).searchParams.get("fred")) return Response.json(await fred(), { headers: { "cache-control": "no-store" } });
  const t0 = Date.now();
  try {
    const meta = (await yahooChart("^BVSP", "range=1d&interval=1d")).meta ?? {};
    return Response.json(
      { yahoo: "ok", ms: Date.now() - t0, ibovespaAsOf: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return Response.json({ yahoo: "erro", ms: Date.now() - t0, message: errorMessage(e) }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
