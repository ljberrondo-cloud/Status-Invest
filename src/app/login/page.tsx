"use client";

import { useEffect, useState } from "react";

/**
 * Formulario nativo (sin fetch): el servidor responde con la cookie y la redirección juntas.
 * Así el ingreso funciona también en el navegador interno de Gmail en el iPhone.
 */
export default function Login() {
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("/");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setNext(q.get("next") ?? "/");
    const erro = q.get("erro");
    if (erro) setError(erro === "limite" ? "Muitas tentativas. Espere alguns minutos e tente de novo." : "Senha incorreta");
    // Al volver con el botón "atrás" del navegador, la página puede quedar en "Entrando…".
    const show = () => setBusy(false);
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4">
      <form method="post" action="/api/login" onSubmit={() => setBusy(true)} className="card w-full max-w-sm p-7">
        <input type="hidden" name="next" value={next} />
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-bg">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 17l5-5 4 3 7-8" />
            </svg>
          </span>
          <div className="leading-tight">
            <div className="font-semibold tracking-tight">Carteira de investimentos</div>
            <div className="text-sm text-ink-3">2026</div>
          </div>
        </div>
        <label htmlFor="pw" className="mt-7 block text-sm font-medium">
          Senha
        </label>
        <input
          id="pw"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-2 w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none focus:border-accent"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm text-neg">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-xl bg-ink py-2.5 text-sm font-semibold text-bg transition hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Entrando…" : "Entrar"}
        </button>
        <p className="mt-4 text-center text-xs text-ink-3">Fica lembrada neste aparelho.</p>
      </form>
    </div>
  );
}
