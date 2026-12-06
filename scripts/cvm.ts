/**
 * Baja los datos abiertos de la CVM y guarda los fundamentos de las acciones y FIIs de la cartera en
 * data/cvm/fundamentos.json (lo corre el GitHub Action semanal; también `npm run cvm`).
 *  - Empresas: último ITR/DFP → lucro 12 meses, receita, patrimonio, acciones, deuda neta.
 *  - FIIs: informe mensual (patrimonio, valor patrimonial por cota, rendimiento) y trimestral (vacancia).
 * Son archivos públicos y gratuitos: https://dados.cvm.gov.br
 */
import JSZip from "jszip";
import { loadLatestSnapshot, loadPortfolio, writeJson } from "../src/lib/data-files";
import { isoDateSP } from "../src/lib/dates";
import {
  acoes,
  balanco,
  buildFii,
  corrigeEscalaAcoes,
  docRows,
  dre,
  fatorUnit,
  fiiCnpjs,
  lucro12m,
  parseCsv,
  type CvmData,
  type EmpresaFundamentos,
  type FiiFundamentos,
  type Row,
} from "../src/lib/cvm";

const BASE = "https://dados.cvm.gov.br/dados";

/** Algunas empresas no tienen el código de negociación en el formulario cadastral. */
const CNPJ_MANUAL: Record<string, string> = {
  BPAC11: "30.306.294/0001-45",
  CSNA3: "33.042.730/0001-04",
};

const zips = new Map<string, Promise<JSZip | null>>();
function zip(path: string): Promise<JSZip | null> {
  if (!zips.has(path))
    zips.set(
      path,
      (async () => {
        for (let i = 0; i < 3; i++) {
          try {
            const res = await fetch(`${BASE}/${path}`, { signal: AbortSignal.timeout(180_000) });
            if (res.status === 404) return null;
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const z = await JSZip.loadAsync(await res.arrayBuffer());
            console.log(`↓ ${path}`);
            return z;
          } catch (e) {
            if (i === 2) throw new Error(`${path}: ${(e as Error).message}`);
            await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
          }
        }
        return null;
      })(),
    );
  return zips.get(path)!;
}

const latin1 = new TextDecoder("latin1");

/** Lee un CSV del zip; si se pasa `keep`, sólo las líneas que empiezan con alguno de esos CNPJ. */
async function csv(zipPath: string, file: string, keep?: Set<string>): Promise<Row[]> {
  const z = await zip(zipPath);
  const f = z?.file(file);
  if (!f) return [];
  const text = latin1.decode(await f.async("uint8array"));
  if (!keep) return parseCsv(text);
  const lines = text.split(/\r?\n/);
  return parseCsv([lines[0], ...lines.slice(1).filter((l) => keep.has(l.slice(0, 18)))].join("\n"));
}

const itr = (y: number) => `CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_${y}.zip`;
const dfp = (y: number) => `CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${y}.zip`;
const stmt = (kind: "itr" | "dfp", y: number, s: string, keep: Set<string>) =>
  csv(kind === "itr" ? itr(y) : dfp(y), `${kind}_cia_aberta_${s}_${y}.csv`, keep);

async function fiis(tickers: string[], year: number): Promise<Record<string, FiiFundamentos>> {
  if (!tickers.length) return {};
  const mensal = (y: number) => `FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${y}.zip`;
  const trim = (y: number) => `FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_${y}.zip`;
  const geral = [
    ...(await csv(mensal(year - 1), `inf_mensal_fii_geral_${year - 1}.csv`)),
    ...(await csv(mensal(year), `inf_mensal_fii_geral_${year}.csv`)),
  ];
  const ids = fiiCnpjs(geral, tickers);
  const keep = new Set([...ids.values()].map((v) => v.cnpj));
  const complemento = [
    ...(await csv(mensal(year - 1), `inf_mensal_fii_complemento_${year - 1}.csv`, keep)),
    ...(await csv(mensal(year), `inf_mensal_fii_complemento_${year}.csv`, keep)),
  ];
  let imoveis = await csv(trim(year), `inf_trimestral_fii_imovel_${year}.csv`, keep);
  if (!imoveis.length) imoveis = await csv(trim(year - 1), `inf_trimestral_fii_imovel_${year - 1}.csv`, keep);

  const out: Record<string, FiiFundamentos> = {};
  for (const t of tickers) {
    const id = ids.get(t);
    const f = id && buildFii(id, complemento, imoveis);
    if (f) out[t] = f;
    else console.warn(`⚠ FII ${t}: sin informe mensual en la CVM`);
  }
  return out;
}

interface Doc {
  kind: "itr" | "dfp";
  year: number;
  date: string;
}

async function empresas(tickers: string[], year: number, prices: Record<string, number>): Promise<Record<string, EmpresaFundamentos>> {
  if (!tickers.length) return {};
  let fca = await csv(`CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_${year}.zip`, `fca_cia_aberta_valor_mobiliario_${year}.csv`);
  if (!fca.length) fca = await csv(`CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_${year - 1}.zip`, `fca_cia_aberta_valor_mobiliario_${year - 1}.csv`);

  const ids = new Map<string, { cnpj: string; nome: string; fator: number }>();
  for (const t of tickers) {
    const byCode = fca.find((r) => r.Codigo_Negociacao === t);
    const cnpj = byCode?.CNPJ_Companhia ?? CNPJ_MANUAL[t];
    if (!cnpj) {
      console.warn(`⚠ ${t}: CNPJ no encontrado en la CVM`);
      continue;
    }
    const units = t.endsWith("11") ? fca.find((r) => r.CNPJ_Companhia === cnpj && /units/i.test(r.Valor_Mobiliario)) : undefined;
    const nome = byCode?.Nome_Empresarial ?? fca.find((r) => r.CNPJ_Companhia === cnpj)?.Nome_Empresarial ?? t;
    ids.set(t, { cnpj, nome, fator: units ? fatorUnit(units.Composicao_BDR_Unit) : 1 });
  }
  const keep = new Set([...ids.values()].map((v) => v.cnpj));

  // Con estados consolidados; si una empresa no los tiene, los individuales.
  const load = async (kind: "itr" | "dfp", y: number, s: "DRE" | "BPA" | "BPP", cnpj: string) => {
    const con = (await stmt(kind, y, `${s}_con`, keep)).filter((r) => r.CNPJ_CIA === cnpj);
    return con.length ? con : (await stmt(kind, y, `${s}_ind`, keep)).filter((r) => r.CNPJ_CIA === cnpj);
  };
  const lastDate = async (kind: "itr" | "dfp", y: number, cnpj: string) =>
    (await stmt(kind, y, "DRE_con", keep))
      .filter((r) => r.CNPJ_CIA === cnpj)
      .map((r) => r.DT_REFER)
      .sort()
      .at(-1) ?? null;

  const out: Record<string, EmpresaFundamentos> = {};
  for (const [t, id] of ids) {
    try {
      // El documento más reciente: ITR del año, DFP del año anterior o ITR del año anterior.
      const cands: Doc[] = [];
      for (const [kind, y] of [["itr", year], ["dfp", year - 1], ["itr", year - 1], ["dfp", year - 2]] as const) {
        const d = await lastDate(kind, y, id.cnpj);
        if (d) cands.push({ kind, year: y, date: d });
        if (cands.length && kind === "dfp") break; // con un anual ya alcanza para comparar
      }
      const doc = cands.sort((a, b) => b.date.localeCompare(a.date))[0];
      if (!doc) {
        console.warn(`⚠ ${t}: sin balances en la CVM`);
        continue;
      }
      const dreRows = docRows(await load(doc.kind, doc.year, "DRE", id.cnpj), id.cnpj, doc.date);
      const cur = dre(dreRows, "ÚLTIMO");
      if (!cur) throw new Error("DRE sin lucro del período");
      let ttm;
      if (doc.kind === "dfp") ttm = lucro12m(cur, null, null, true);
      else {
        const prevYear = Number(doc.date.slice(0, 4)) - 1;
        const annualDate = (await lastDate("dfp", prevYear, id.cnpj)) ?? `${prevYear}-12-31`;
        const annual = dre(docRows(await load("dfp", prevYear, "DRE", id.cnpj), id.cnpj, annualDate), "ÚLTIMO");
        ttm = lucro12m(cur, dre(dreRows, "PENÚLTIMO"), annual, doc.date.slice(5) === "12-31");
      }
      if (!ttm) throw new Error("no se pudo armar el lucro de 12 meses");

      const bal = balanco(
        docRows(await load(doc.kind, doc.year, "BPA", id.cnpj), id.cnpj, doc.date),
        docRows(await load(doc.kind, doc.year, "BPP", id.cnpj), id.cnpj, doc.date),
        dreRows,
      );
      if (!bal) throw new Error("balance sin patrimonio");
      const comp = docRows(await stmt(doc.kind, doc.year, "composicao_capital", keep), id.cnpj, doc.date);
      const qtd = acoes(comp);
      if (!qtd) throw new Error("sin cantidad de acciones");

      out[t] = {
        cnpj: id.cnpj,
        nome: id.nome,
        dataRef: doc.date,
        doc: doc.kind === "itr" ? "ITR" : "DFP",
        lucro12m: Math.round(ttm.lucro),
        receita12m: ttm.receita !== null ? Math.round(ttm.receita) : null,
        patrimonioLiquido: Math.round(bal.pl),
        acoes: corrigeEscalaAcoes(qtd, bal.pl, prices[t] ?? null, id.fator),
        fator: id.fator,
        dividaLiquida: bal.dividaLiquida !== null ? Math.round(bal.dividaLiquida) : null,
        financeira: bal.financeira,
      };
    } catch (e) {
      console.warn(`⚠ ${t}: ${(e as Error).message}`);
    }
  }
  return out;
}

async function main() {
  const [portfolio, snap] = await Promise.all([loadPortfolio(), loadLatestSnapshot()]);
  const year = Number(isoDateSP().slice(0, 4));
  const of = (c: string) => [...new Set(portfolio.assets.filter((a) => a.class === c).map((a) => a.ticker.toUpperCase()))].sort();
  const prices = Object.fromEntries(Object.entries(snap?.quotes ?? {}).map(([k, q]) => [k, q.price]));

  const data: CvmData = {
    geradoEm: new Date().toISOString(),
    fiis: await fiis(of("fiis"), year),
    empresas: await empresas(of("acciones"), year, prices),
  };

  for (const [t, f] of Object.entries(data.fiis))
    console.log(`${t.padEnd(7)} ${f.competencia} VP ${f.vpCota.toFixed(2)} DY12m ${f.dy12m?.toFixed(1) ?? "—"}% vac ${f.vacancia ? f.vacancia.fisica.toFixed(1) + "%" : "—"}`);
  for (const [t, e] of Object.entries(data.empresas)) {
    const p = prices[t];
    const lpa = (e.lucro12m / e.acoes) * e.fator;
    const vpa = (e.patrimonioLiquido / e.acoes) * e.fator;
    console.log(`${t.padEnd(7)} ${e.doc} ${e.dataRef} P/L ${p ? (p / lpa).toFixed(1) : "—"} P/VP ${p ? (p / vpa).toFixed(2) : "—"}`);
  }
  const want = of("fiis").length + of("acciones").length;
  const got = Object.keys(data.fiis).length + Object.keys(data.empresas).length;
  if (got < want / 2) {
    console.error(`Sólo ${got} de ${want} activos: no se guarda.`);
    process.exit(1);
  }
  await writeJson("cvm/fundamentos.json", data);
  console.log(`✓ ${got}/${want} activos → data/cvm/fundamentos.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
