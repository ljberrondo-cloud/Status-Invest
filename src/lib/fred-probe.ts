/** Prueba de la inflación de EE.UU. (FRED) desde el servidor, para /api/health?fred=1. */
import { errorMessage } from "@/providers/http";
import { parseFredCpi } from "@/providers/inflation";

export async function fred() {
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

/**
 * La prueba de FRED es pública: se guarda 10 minutos (y las consultas simultáneas comparten la misma),
 * para que pedir ?fred=1 en bucle no dispare una descarga por pedido.
 */
export const FRED_TTL_MS = 10 * 60 * 1000;
let fredCache: { at: number; result: Promise<Awaited<ReturnType<typeof fred>> & { checkedAt: string }> } | null = null;

export function cachedFred(now = Date.now(), probe: typeof fred = fred) {
  if (!fredCache || now - fredCache.at >= FRED_TTL_MS) {
    const checkedAt = new Date(now).toISOString();
    fredCache = { at: now, result: probe().then((r) => ({ ...r, checkedAt })) };
  }
  return fredCache.result;
}
