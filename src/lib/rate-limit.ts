/**
 * Límite de intentos de ingreso, en memoria del servidor.
 *
 * Cada intento cuenta al empezar (antes de comprobar la contraseña), así enviar muchos en paralelo no
 * esquiva el límite. Hay dos topes: por IP (cualquier intento) y global (sólo fallidos), para frenar
 * también a quien rota IPs. En Vercel cada instancia lleva su propia cuenta: es un freno, no una
 * garantía; para un tope compartido entre instancias hace falta un almacén (p. ej. Upstash/Vercel KV).
 */
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_PER_IP = 10;
export const MAX_FAILED_GLOBAL = 100;

interface Bucket {
  count: number;
  reset: number;
}

export class LoginLimiter {
  private ips = new Map<string, Bucket>();
  private failed: Bucket = { count: 0, reset: 0 };

  constructor(
    private maxPerIp = MAX_PER_IP,
    private maxFailedGlobal = MAX_FAILED_GLOBAL,
    private windowMs = WINDOW_MS,
  ) {}

  private bump(b: Bucket | undefined, now: number): Bucket {
    return !b || now >= b.reset ? { count: 1, reset: now + this.windowMs } : { count: b.count + 1, reset: b.reset };
  }

  /** Registra un intento. Devuelve los segundos a esperar si se pasó del límite, o 0 si puede seguir. */
  attempt(ip: string, now = Date.now()): number {
    if (now < this.failed.reset && this.failed.count >= this.maxFailedGlobal) return Math.ceil((this.failed.reset - now) / 1000);
    const b = this.bump(this.ips.get(ip), now);
    this.ips.set(ip, b);
    if (this.ips.size > 10_000) for (const [k, v] of this.ips) if (now >= v.reset) this.ips.delete(k);
    return b.count > this.maxPerIp ? Math.ceil((b.reset - now) / 1000) : 0;
  }

  fail(now = Date.now()) {
    this.failed = this.bump(this.failed, now);
  }

  /** Ingreso correcto: la IP vuelve a empezar de cero. */
  succeed(ip: string) {
    this.ips.delete(ip);
  }
}

export const loginLimiter = new LoginLimiter();

/** IP del cliente: en Vercel, el primer valor de x-forwarded-for. */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "desconocida";
}
