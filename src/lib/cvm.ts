/**
 * Datos abiertos de la CVM (dados.cvm.gov.br): balances de las empresas (ITR/DFP) e informes de los FIIs
 * (mensual y trimestral). El script `npm run cvm` baja los archivos, extrae sólo los activos de la cartera
 * y deja el resultado en data/cvm/fundamentos.json; acá están el parseo (puro, con tests) y los indicadores.
 */

export interface VacanciaFii {
  /** Fin del trimestre informado (YYYY-MM-DD). */
  data: string;
  /** % del área vacía, ponderado por área de los inmuebles para renta ya construidos. */
  fisica: number;
  imoveis: number;
}

export interface FiiFundamentos {
  cnpj: string;
  nome: string;
  segmento: string | null;
  /** Mes del informe mensual (YYYY-MM). */
  competencia: string;
  patrimonioLiquido: number;
  cotas: number;
  vpCota: number;
  /** Rendimiento del mes sobre el patrimonio, en %. */
  dyMes: number | null;
  /** Promedio de los últimos 12 meses informados × 12, en % sobre el patrimonio (sin meses negativos). */
  dy12m: number | null;
  meses12: number;
  cotistas: number | null;
  vacancia: VacanciaFii | null;
}

export interface EmpresaFundamentos {
  cnpj: string;
  nome: string;
  /** Fecha del último balance usado (YYYY-MM-DD). */
  dataRef: string;
  /** Fuente: "ITR" (trimestral) o "DFP" (anual). */
  doc: "ITR" | "DFP";
  /** Lucro atribuido a los controladores en los últimos 12 meses, en R$. */
  lucro12m: number;
  receita12m: number | null;
  /** Patrimonio de los controladores, en R$. */
  patrimonioLiquido: number;
  /** Acciones en circulación (sin tesorería). */
  acoes: number;
  /** Cuántas acciones representa el ticker (units: BPAC11 = 3, ENGI11 = 5). */
  fator: number;
  /** Deuda financiera (préstamos y arrendamientos) menos caja y aplicaciones, en R$. null en bancos y aseguradoras. */
  dividaLiquida: number | null;
  financeira: boolean;
}

export interface CvmData {
  geradoEm: string;
  fiis: Record<string, FiiFundamentos>;
  empresas: Record<string, EmpresaFundamentos>;
}

export type Row = Record<string, string>;

/** CSV de la CVM: separado por `;`, con comillas opcionales. */
export function parseCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const split = (l: string) => {
    if (!l.includes('"')) return l.split(";");
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') {
        if (q && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (c === ";" && !q) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => {
    const v = split(l);
    const r: Row = {};
    head.forEach((h, i) => (r[h] = v[i] ?? ""));
    return r;
  });
}

const num = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** De cada (clave) se queda con la versión más alta del documento. */
function lastVersion(rows: Row[], key: (r: Row) => string): Row[] {
  const best = new Map<string, number>();
  for (const r of rows) best.set(key(r), Math.max(best.get(key(r)) ?? 0, Number(r.VERSAO ?? r.Versao ?? 0)));
  return rows.filter((r) => Number(r.VERSAO ?? r.Versao ?? 0) === best.get(key(r)));
}

/* ---------------------------------- FIIs ---------------------------------- */

/** HGLG11 → CNPJ del fondo, por el ISIN (BRHGLGCTF004). Si hay dos fondos con el mismo prefijo, el de más cotas. */
export function fiiCnpjs(geral: Row[], tickers: string[]): Map<string, { cnpj: string; nome: string; segmento: string | null }> {
  const out = new Map<string, { cnpj: string; nome: string; segmento: string | null; cotas: number; ref: string }>();
  for (const r of geral) {
    const isin = r.Codigo_ISIN ?? "";
    if (isin.length !== 12 || isin.slice(6, 9) !== "CTF") continue;
    const root = isin.slice(2, 6);
    const t = tickers.find((x) => x.slice(0, 4) === root);
    if (!t) continue;
    const cotas = num(r.Quantidade_Cotas_Emitidas) ?? 0;
    const prev = out.get(t);
    const ref = r.Data_Referencia ?? "";
    const better =
      !prev || (prev.cnpj === r.CNPJ_Fundo_Classe ? ref >= prev.ref : cotas > prev.cotas);
    if (better) out.set(t, { cnpj: r.CNPJ_Fundo_Classe, nome: r.Nome_Fundo_Classe, segmento: r.Segmento_Atuacao || null, cotas, ref });
  }
  return new Map([...out].map(([t, v]) => [t, { cnpj: v.cnpj, nome: v.nome, segmento: v.segmento }]));
}

export function buildFii(
  id: { cnpj: string; nome: string; segmento: string | null },
  complemento: Row[],
  imoveis: Row[],
): FiiFundamentos | null {
  const meses = lastVersion(
    complemento.filter((r) => r.CNPJ_Fundo_Classe === id.cnpj),
    (r) => r.Data_Referencia,
  ).sort((a, b) => a.Data_Referencia.localeCompare(b.Data_Referencia));
  const last = meses.at(-1);
  if (!last) return null;
  const pl = num(last.Patrimonio_Liquido);
  const cotas = num(last.Cotas_Emitidas);
  const vp = num(last.Valor_Patrimonial_Cotas) ?? (pl && cotas ? pl / cotas : null);
  if (pl === null || cotas === null || vp === null || vp <= 0) return null;

  const ult12 = meses.slice(-12);
  // Meses con valor negativo son ajustes contables del administrador, no rendimiento.
  const dys = ult12.map((r) => num(r.Percentual_Dividend_Yield_Mes)).filter((n): n is number => n !== null && n >= 0);
  const dyMes = num(last.Percentual_Dividend_Yield_Mes);

  return {
    cnpj: id.cnpj,
    nome: id.nome,
    segmento: id.segmento,
    competencia: last.Data_Referencia.slice(0, 7),
    patrimonioLiquido: pl,
    cotas,
    vpCota: vp,
    dyMes: dyMes !== null ? dyMes * 100 : null,
    dy12m: dys.length ? (dys.reduce((s, n) => s + n, 0) / dys.length) * 12 * 100 : null,
    meses12: dys.length,
    cotistas: num(last.Total_Numero_Cotistas),
    vacancia: vacancia(imoveis.filter((r) => r.CNPJ_Fundo_Classe === id.cnpj)),
  };
}

/** Vacancia física del último trimestre: % de área vacía de los inmuebles para renta terminados. */
export function vacancia(rows: Row[]): VacanciaFii | null {
  const docs = lastVersion(rows, (r) => r.Data_Referencia);
  const data = docs.map((r) => r.Data_Referencia).sort().at(-1);
  if (!data) return null;
  const items = docs
    .filter((r) => r.Data_Referencia === data && /renda acabad/i.test(r.Classe ?? ""))
    .map((r) => ({ a: num(r.Area), v: num(r.Percentual_Vacancia) }))
    .filter((x): x is { a: number; v: number } => x.a !== null && x.a > 0 && x.v !== null);
  // La norma pide fracción (0,25 = 25%), pero algunos administradores cargan el porcentaje (1 = 1%).
  // Si hay valores ≥ 1 y ninguno fraccionario entre 0 y 1, se toma todo como porcentaje.
  const percent = items.some((x) => x.v >= 1) && !items.some((x) => x.v > 0 && x.v < 1);
  let area = 0;
  let vaga = 0;
  let n = 0;
  for (const { a, v } of items) {
    area += a;
    vaga += a * Math.min(Math.max(percent ? v / 100 : v, 0), 1);
    n++;
  }
  if (!n || area <= 0) return null;
  return { data, fisica: (vaga / area) * 100, imoveis: n };
}

/* -------------------------------- Empresas -------------------------------- */

const ESCALA = (r: Row) => (/mil/i.test(r.ESCALA_MOEDA ?? "") ? 1000 : 1);
const val = (r: Row | undefined) => (r ? (num(r.VL_CONTA) ?? 0) * ESCALA(r) : null);

/** Filas de un documento (CNPJ + fecha), última versión. */
export function docRows(rows: Row[], cnpj: string, dataRef: string): Row[] {
  return lastVersion(
    rows.filter((r) => r.CNPJ_CIA === cnpj && r.DT_REFER === dataRef),
    () => "x",
  );
}

/**
 * Lucro de los controladores y receita de un período de la DRE.
 * `ordem` "ÚLTIMO" = ejercicio actual, "PENÚLTIMO" = mismo período del año anterior. Toma el acumulado del año.
 */
export function dre(rows: Row[], ordem: "ÚLTIMO" | "PENÚLTIMO"): { lucro: number; receita: number | null; ini: string; fim: string } | null {
  const rs = rows.filter((r) => r.ORDEM_EXERC === ordem);
  if (!rs.length) return null;
  const ini = rs.map((r) => r.DT_INI_EXERC).sort()[0];
  const ytd = rs.filter((r) => r.DT_INI_EXERC === ini);
  const by = new Map(ytd.map((r) => [r.CD_CONTA, r]));
  const total = ytd.find((r) => /^3\.\d\d$/.test(r.CD_CONTA) && /(lucro|resultado).*(consolidado|l[ií]quido) do per[ií]odo|consolidado do per[ií]odo/i.test(r.DS_CONTA));
  if (!total) return null;
  const ctrl = by.get(`${total.CD_CONTA}.01`);
  const lucroCtrl = ctrl && /controladora/i.test(ctrl.DS_CONTA) ? val(ctrl) : null;
  const lucro = lucroCtrl !== null && lucroCtrl !== 0 ? lucroCtrl : (val(total) ?? 0);
  return { lucro, receita: val(by.get("3.01")), ini, fim: total.DT_FIM_EXERC };
}

/** Patrimonio de los controladores, deuda neta y si es banco/aseguradora. */
export function balanco(bpa: Row[], bpp: Row[], dreRows: Row[]) {
  const pas = bpp.filter((r) => r.ORDEM_EXERC === "ÚLTIMO");
  const atv = bpa.filter((r) => r.ORDEM_EXERC === "ÚLTIMO");
  const plRow = pas.find((r) => /^2\.0\d$/.test(r.CD_CONTA) && /patrim[oô]nio l[ií]quido/i.test(r.DS_CONTA));
  if (!plRow) return null;
  const minor = pas.find((r) => r.CD_CONTA.startsWith(`${plRow.CD_CONTA}.`) && r.CD_CONTA.split(".").length === 3 && /n[aã]o controlador/i.test(r.DS_CONTA));
  const pl = (val(plRow) ?? 0) - (val(minor) ?? 0);

  const receitaDs = dreRows.find((r) => r.CD_CONTA === "3.01")?.DS_CONTA ?? "";
  const financeira = /intermedia|segur|previd/i.test(receitaDs);
  const divida = pas
    .filter((r) => /^2\.0[12]\.\d\d$/.test(r.CD_CONTA) && /^empr[ée]stimos e financiamentos/i.test(r.DS_CONTA))
    .reduce((s, r) => s + (val(r) ?? 0), 0);
  const caixa = atv
    .filter((r) => /^1\.01\.0[12]$/.test(r.CD_CONTA) && /caixa|aplica/i.test(r.DS_CONTA))
    .reduce((s, r) => s + (val(r) ?? 0), 0);
  return { pl, financeira, dividaLiquida: financeira || divida <= 0 ? null : divida - caixa };
}

/** Acciones en circulación (sin tesorería) del documento. */
export function acoes(composicao: Row[]): number | null {
  const r = lastVersion(composicao, () => "x")[0];
  if (!r) return null;
  const total = num(r.QT_ACAO_TOTAL_CAP_INTEGR);
  const tes = num(r.QT_ACAO_TOTAL_TESOURO) ?? 0;
  return total !== null && total > 0 ? total - tes : null;
}

/** "1 ação ordinária e 4 ações preferenciais" → 5; "1 ON E 2 PNA" → 3. */
export function fatorUnit(composicao: string | undefined): number {
  const ns = (composicao ?? "").match(/\d+/g)?.map(Number) ?? [];
  const s = ns.reduce((a, b) => a + b, 0);
  return s > 1 && s < 20 ? s : 1;
}

/**
 * Algunas empresas informan la cantidad de acciones en miles. Si con esa cantidad el precio queda en
 * más de 200 veces el valor patrimonial por acción, se asume que está en miles.
 */
export function corrigeEscalaAcoes(qtd: number, pl: number, preco: number | null, fator = 1): number {
  if (!preco || pl <= 0) return qtd;
  const vpa = (pl / qtd) * fator;
  return preco / vpa < 1 / 200 ? qtd * 1000 : qtd;
}

/**
 * Lucro 12 meses: si el último documento es un ITR del año Y hasta el mes M,
 * acumulado(Y, M) + anual(Y−1) − acumulado(Y−1, M). Si es la DFP, el anual.
 */
export function lucro12m(
  ultimo: { lucro: number; receita: number | null; fim: string },
  mesmoPeriodoAnoAnterior: { lucro: number; receita: number | null } | null,
  anualAnterior: { lucro: number; receita: number | null } | null,
  anual: boolean,
): { lucro: number; receita: number | null } | null {
  if (anual) return { lucro: ultimo.lucro, receita: ultimo.receita };
  if (!mesmoPeriodoAnoAnterior || !anualAnterior) return null;
  const rec =
    ultimo.receita !== null && anualAnterior.receita !== null && mesmoPeriodoAnoAnterior.receita !== null
      ? ultimo.receita + anualAnterior.receita - mesmoPeriodoAnoAnterior.receita
      : null;
  return { lucro: ultimo.lucro + anualAnterior.lucro - mesmoPeriodoAnoAnterior.lucro, receita: rec };
}

/* ------------------------------- Indicadores ------------------------------- */

export interface IndicadoresEmpresa {
  pl: number | null;
  pvp: number | null;
  roe: number | null;
  margem: number | null;
  /** Deuda neta / patrimonio. */
  divPl: number | null;
}

export function indicadoresEmpresa(e: EmpresaFundamentos, preco: number | null): IndicadoresEmpresa {
  const lpa = (e.lucro12m / e.acoes) * e.fator;
  const vpa = (e.patrimonioLiquido / e.acoes) * e.fator;
  return {
    pl: preco && lpa ? preco / lpa : null,
    pvp: preco && vpa > 0 ? preco / vpa : null,
    roe: e.patrimonioLiquido > 0 ? (e.lucro12m / e.patrimonioLiquido) * 100 : null,
    margem: e.receita12m && e.receita12m > 0 && !e.financeira ? (e.lucro12m / e.receita12m) * 100 : null,
    divPl: e.dividaLiquida !== null && e.patrimonioLiquido > 0 ? e.dividaLiquida / e.patrimonioLiquido : null,
  };
}

export function pvpFii(f: FiiFundamentos, preco: number | null): number | null {
  return preco && f.vpCota > 0 ? preco / f.vpCota : null;
}
