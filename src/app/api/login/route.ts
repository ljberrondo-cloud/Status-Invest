import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, authPassword, authToken, safeEqual, safeNext } from "@/lib/auth";

/**
 * Ingreso con la contraseña compartida. Acepta el formulario nativo de /login (responde con redirección
 * y la cookie en la misma respuesta, que es lo que funciona en los navegadores internos del iPhone,
 * p. ej. al abrir un link desde Gmail) y también JSON.
 */
export async function POST(req: NextRequest) {
  const isForm = !(req.headers.get("content-type") ?? "").includes("application/json");
  let given = "";
  let next = "/";
  if (isForm) {
    const form = await req.formData().catch(() => null);
    given = String(form?.get("password") ?? "");
    next = safeNext(String(form?.get("next") ?? "/"));
    // Si se envió antes de que cargara el JavaScript de la página, el destino sigue en la URL de /login.
    if (next === "/") {
      const ref = req.headers.get("referer");
      const fromRef = ref ? new URL(ref, req.url).searchParams.get("next") : null;
      next = safeNext(fromRef);
    }
  } else {
    const body = (await req.json().catch(() => ({}))) as { password?: string; next?: string };
    given = typeof body.password === "string" ? body.password : "";
    next = safeNext(body.next);
  }

  const password = authPassword();
  const ok = !password || safeEqual(...(await Promise.all([authToken(given), authToken(password)])));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600)); // frena intentos repetidos
    if (isForm) {
      const url = new URL("/login", req.url);
      url.searchParams.set("next", next);
      url.searchParams.set("erro", "1");
      return NextResponse.redirect(url, 303);
    }
    return NextResponse.json({ ok: false, error: "Senha incorreta" }, { status: 401 });
  }

  const res = isForm ? NextResponse.redirect(new URL(next, req.url), 303) : NextResponse.json({ ok: true, next });
  if (password) {
    res.cookies.set(AUTH_COOKIE, await authToken(password), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: AUTH_MAX_AGE,
    });
  }
  return res;
}
