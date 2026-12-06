import { connection } from "next/server";
import { errorMessage } from "@/providers/http";
import { yahooChart } from "@/providers/yahoo";

/**
 * Estado de la fuente de cotizaciones de B3, sin datos de la cartera (es público, fuera del login).
 * Sirve para confirmar desde afuera que Yahoo responde en el servidor donde corre la app.
 */
export async function GET() {
  await connection();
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
