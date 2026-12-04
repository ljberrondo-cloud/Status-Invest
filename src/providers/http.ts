/**
 * fetch con timeout y opciones de caché de Next. Fuera de Next (script de snapshot)
 * la opción `next` se ignora y se hace la request directa.
 */
export interface CachedFetchOptions {
  revalidate: number;
  tags: string[];
  headers?: Record<string, string>;
  timeoutMs?: number;
  noStore?: boolean;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Código de error del proveedor, si lo manda (p. ej. brapi: MONTHLY_LIMIT_EXCEEDED). */
    public code?: string,
  ) {
    super(message);
  }
}

/** Cuota mensual del plan agotada: reintentar no sirve y sólo suma pedidos rechazados. */
export function isQuotaError(e: unknown): boolean {
  return e instanceof HttpError && (e.code === "MONTHLY_LIMIT_EXCEEDED" || (e.status === 429 && /limite mensal|monthly limit/i.test(e.message)));
}

export async function cachedFetch(url: string, opts: CachedFetchOptions): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  try {
    const init: RequestInit & { next?: { revalidate: number; tags: string[] } } = {
      headers: { accept: "application/json", ...opts.headers },
      signal: controller.signal,
    };
    if (opts.noStore) init.cache = "no-store";
    else init.next = { revalidate: opts.revalidate, tags: opts.tags };
    const res = await fetch(url, init);
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      let msg = body.slice(0, 160);
      let code: string | undefined;
      try {
        const j = JSON.parse(body) as { message?: string; code?: string };
        if (j.message) msg = j.message;
        if (typeof j.code === "string") code = j.code;
      } catch {}
      if (code === "MONTHLY_LIMIT_EXCEEDED") msg = "Limite mensal de requisições do plano atingido";
      throw new HttpError(res.status, `HTTP ${res.status}${msg ? `: ${msg}` : ""}`, code);
    }
    return res;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("Tempo de espera esgotado");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T>(url: string, opts: CachedFetchOptions): Promise<T> {
  const res = await cachedFetch(url, opts);
  return (await res.json()) as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reintenta ante 429 (límite de pedidos, p.ej. brapi gratis no acepta simultáneos), esperando cada vez más. */
export async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1 || !(e instanceof HttpError && e.status === 429) || isQuotaError(e)) throw e;
      await sleep(1000 * (i + 1) * (i + 1));
    }
  }
}
