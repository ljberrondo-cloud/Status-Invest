/** Fundamentos de la CVM combinados con el precio actual (sirve en el servidor y en el navegador). */
import { indicadoresEmpresa, pvpFii, type CvmData } from "./cvm";
import type { AssetClass } from "./types";
import cvmJson from "../../data/cvm/fundamentos.json";

export type Fundamentos =
  | {
      tipo: "empresa";
      pl: number | null;
      pvp: number | null;
      roe: number | null;
      margem: number | null;
      divPl: number | null;
      financeira: boolean;
      lucro12m: number;
      /** Fecha del balance (YYYY-MM-DD) y documento. */
      ref: string;
      doc: "ITR" | "DFP";
    }
  | {
      tipo: "fii";
      pvp: number | null;
      vpCota: number;
      vacancia: number | null;
      vacanciaRef: string | null;
      imoveis: number | null;
      dyVp: number | null;
      cotistas: number | null;
      segmento: string | null;
      /** Mes del informe (YYYY-MM). */
      ref: string;
    };

const CVM = cvmJson as CvmData;

/** Indicadores de la CVM con el precio actual. */
export function fundamentos(ticker: string, cls: AssetClass, price: number | null, cvm: CvmData = CVM): Fundamentos | null {
  const t = ticker.toUpperCase();
  if (cls === "acciones" && cvm.empresas[t]) {
    const e = cvm.empresas[t];
    return { tipo: "empresa", ...indicadoresEmpresa(e, price), financeira: e.financeira, lucro12m: e.lucro12m, ref: e.dataRef, doc: e.doc };
  }
  if (cls === "fiis" && cvm.fiis[t]) {
    const f = cvm.fiis[t];
    return {
      tipo: "fii",
      pvp: pvpFii(f, price),
      vpCota: f.vpCota,
      vacancia: f.vacancia?.fisica ?? null,
      vacanciaRef: f.vacancia?.data ?? null,
      imoveis: f.vacancia?.imoveis ?? null,
      dyVp: f.dy12m,
      cotistas: f.cotistas,
      segmento: f.segmento,
      ref: f.competencia,
    };
  }
  return null;
}
