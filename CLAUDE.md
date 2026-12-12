# Status-Invest: guía para Claude

Dashboard personal de inversiones en BRL (Next.js 16 + TypeScript + Tailwind 4 + Recharts + SWR, tests con Vitest). Sin base de datos: todo vive en `data/`. Qué hace cada pantalla, las fuentes de precios y el despliegue están en `README.md`; leelo antes de cambios grandes.

@AGENTS.md

## Comandos

- `npm test`: Vitest (tienen que pasar todos).
- `npm run typecheck`: `tsc --noEmit`.
- `npm run build`: build de producción. CI (`.github/workflows/ci.yml`) corre typecheck, test y build en cada push.
- `npm run lint`: hay un error conocido en `src/app/login/page.tsx` (setState dentro de un effect); no lo cuentes como regresión tuya.
- Antes de dar algo por terminado: test + typecheck, y build si tocaste rutas, `src/proxy.ts` o configuración.

## Convenciones

- **Idiomas**: comentarios, docs y nombres internos en español (rioplatense: "fijate", "cargá"). Textos de la interfaz en portugués de Brasil (`lang="pt-BR"`). No mezclar.
- **Lógica pura en `src/lib/`**, con tests en `tests/`. Las rutas de `src/app/api/*/route.ts` sólo orquestan.
- **Archivos de ruta**: Next sólo admite exportar handlers (`GET`, `POST`…) y campos de config. Las funciones y constantes auxiliares van en `src/lib/`.
- **Proveedores**: implementan `PriceProvider` en `src/providers/` y se registran en `providers/index.ts`. B3 cotiza por Yahoo; `brapi.ts` existe pero está sin uso.
- **Nunca inventar precios**: si una fuente falla se usa el último snapshot con su fecha; si no hay, el activo queda sin cotización.
- Cada bug corregido lleva un test que falla con el código anterior.

## Datos (`data/`)

- **El repositorio es privado y `data/` tiene datos financieros reales** (posiciones, valores, proventos por cuenta). No los mandes a servicios externos ni los copies en issues, PRs o comentarios públicos.
- **Generados por scripts/workflows, no editar a mano**: `proventos-recebidos.json` (`npm run import:b3`), `snapshots/` y `history.json` (`npm run snapshot`, diario), `cvm/fundamentos.json` (`npm run cvm`, los lunes).
- Correr esos scripts localmente reescribe archivos aunque no cambie nada real (p. ej. `imported_at`). Si sólo cambió la fecha, descartalo con `git checkout --` y no lo commitees.
- `portfolio.json`: lo actualiza el importador de relatórios de B3 y también se edita a mano (cripto, previdencia, FGTS, CDB). Esquema en `portfolio.schema.json`.
- **Cuentas**: carpetas `data/b3/conta-1/` y `conta-2/` (ids en `src/lib/accounts.ts`). En `portfolio.json` cada activo de B3 tiene `accounts: { "conta-1": { quantity, invested? } }` y `quantity` es la suma. En los proventos, `owner` es el nombre visible de la cuenta ("Conta 1"), no el id.
- `sin-asignar` en `accounts` es la cantidad cargada a mano que todavía no informó ninguna cuenta. Lo que informa cada relatório se descuenta de ahí.
- Tesouro: se identifica por `provider_id` (`"Tesouro IPCA+;15/05/2029"`). El ticker de la cartera puede no coincidir con el que arma `tesouroTicker`.

## Archivos de B3

- Los valores en texto vienen en formato brasileño: `1.234,56`. `parseMoney` (`src/lib/received.ts`) los interpreta; no conviertas a punto decimal antes de llamarla.
- Relatório consolidado: mensual o anual se decide primero por el nombre del archivo (`…-mensal-AAAA-mes`, `…-anual-AAAA`). Una hoja de proventos vacía no tiene columnas de donde deducirlo.
- Los totales anuales se concilian con los pagos detallados (`reconcileAnnual`) para no contar dos veces.

## Mantenimiento

- `src/lib/market-hours.ts` tiene los feriados de B3 y NYSE por año: cargar los del año nuevo antes de que empiece.
- El Action diario hace commit y push de `data/snapshots/` en la rama por defecto, así que antes de pushear traé lo último (`git fetch` y merge) en lugar de forzar.

## Git

- Rama por defecto: `claude/portfolio-dashboard-brl-n4n5gi`.
- Trabajá en una rama propia y abrí PR contra la rama por defecto. No hagas force-push sobre ramas ya fusionadas: creá una nueva.
