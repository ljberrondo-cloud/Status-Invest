import { describe, expect, it, vi } from "vitest";
import { AUTH_MAX_AGE, sessionToken, verifySession } from "@/lib/auth";
import { cachedFred, FRED_TTL_MS } from "@/lib/fred-probe";
import { LoginLimiter } from "@/lib/rate-limit";
import { parseMoney } from "@/lib/received";

describe("sesión con vencimiento firmado", () => {
  const now = Date.UTC(2026, 11, 12);
  it("acepta la propia, rechaza otra contraseña, vencidas, futuras y alteradas", async () => {
    const t = await sessionToken("secreta", now);
    expect(t).toMatch(/^\d+\.[0-9a-f]{64}$/);
    expect(t).not.toContain("secreta");
    expect(await verifySession(t, "secreta", now + 1000)).toBe(true);
    expect(await verifySession(t, "otra", now)).toBe(false);
    expect(await verifySession(t, "secreta", now + (AUTH_MAX_AGE + 1) * 1000)).toBe(false);
    expect(await verifySession(await sessionToken("secreta", now + 3_600_000), "secreta", now)).toBe(false);
    const [, sig] = t.split(".");
    expect(await verifySession(`${Math.floor(now / 1000) + 99}.${sig}`, "secreta", now)).toBe(false); // fecha cambiada
    expect(await verifySession(undefined, "secreta", now)).toBe(false);
    expect(await verifySession(sig, "secreta", now)).toBe(false); // cookie vieja (sin fecha)
  });
  it("cada ingreso da un valor distinto", async () => {
    expect(await sessionToken("s", now)).not.toBe(await sessionToken("s", now + 1000));
  });
});

describe("límite de intentos de ingreso", () => {
  it("por IP: corta al pasar el tope, aunque los intentos lleguen juntos, y vuelve tras la ventana", () => {
    const l = new LoginLimiter(3, 100, 60_000);
    expect([0, 1, 2].map(() => l.attempt("1.1.1.1", 0))).toEqual([0, 0, 0]);
    expect(l.attempt("1.1.1.1", 0)).toBe(60);
    expect(l.attempt("2.2.2.2", 0)).toBe(0); // otra IP sigue
    expect(l.attempt("1.1.1.1", 60_000)).toBe(0);
  });
  it("un ingreso correcto reinicia la IP; el tope global cuenta fallidos de todas", () => {
    const l = new LoginLimiter(2, 3, 60_000);
    l.attempt("a", 0);
    l.attempt("a", 0);
    l.succeed("a");
    expect(l.attempt("a", 0)).toBe(0);
    for (const ip of ["x", "y", "z"]) {
      l.attempt(ip, 0);
      l.fail(0);
    }
    expect(l.attempt("nueva", 1000)).toBe(59);
  });
});

describe("prueba de FRED pública", () => {
  it("se guarda: llamadas seguidas comparten una sola descarga", async () => {
    const probe = vi.fn(async () => ({ fred: "ok", ms: 1 }));
    const t0 = 10 * FRED_TTL_MS;
    await Promise.all([cachedFred(t0, probe), cachedFred(t0 + 1, probe), cachedFred(t0 + FRED_TTL_MS - 1, probe)]);
    expect(probe).toHaveBeenCalledTimes(1);
    await cachedFred(t0 + FRED_TTL_MS, probe);
    expect(probe).toHaveBeenCalledTimes(2);
  });
});

describe("parseMoney: miles sin coma", () => {
  it("'1.000' es mil; los decimales con coma siguen igual", () => {
    expect(parseMoney("1.000")).toBe(1000);
    expect(parseMoney("12.345.678")).toBe(12345678);
    expect(parseMoney("1.234,56")).toBe(1234.56);
    expect(parseMoney("R$ 0,81")).toBe(0.81);
    expect(parseMoney("0.810")).toBe(0.81); // no es formato de miles
    expect(parseMoney("1234.56")).toBe(1234.56);
    expect(parseMoney("84")).toBe(84);
  });
});
