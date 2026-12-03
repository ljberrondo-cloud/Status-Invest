/**
 * Resumen gerencial mensual: análisis por activo (resultados, composición, vacancia, apalancamiento,
 * perspectivas 2027/2028) escrito a partir de noticias y releases públicos.
 * Cada mes se agrega data/relatorios/YYYY-MM.json y se apunta LATEST a ese archivo (ver data/relatorios/README.md).
 */
import type { AssetClass } from "./types";
import latest from "../../data/relatorios/2026-12.json";

export type Sinal = "positivo" | "neutro" | "atencao" | "negativo";

export const SINAL_LABEL: Record<Sinal, string> = {
  positivo: "Positivo",
  neutro: "Neutro",
  atencao: "Atenção",
  negativo: "Negativo",
};

export interface Fonte {
  titulo: string;
  url: string;
}

export interface AnaliseAtivo {
  /** Uno o varios tickers analizados juntos (p. ej. ETFs de bolsa americana). */
  tickers: string[];
  setor: string;
  sinal: Sinal;
  tese: string;
  resultados: string;
  composicao?: string;
  vacancia?: string;
  alavancagem?: string;
  perspectivas: string;
  riscos?: string;
  fontes: Fonte[];
}

export interface RelatorioGerencial {
  mes: string; // YYYY-MM
  dataBase: string; // YYYY-MM-DD
  titulo: string;
  sumario: string[];
  macro: {
    resumo: string;
    indicadores: { label: string; a2026: string; a2027: string; a2028: string }[];
    nota?: string;
    fontes: Fonte[];
  };
  classes: Partial<Record<AssetClass, string>>;
  ativos: AnaliseAtivo[];
  acompanhar: string[];
  aviso: string;
}

export const LATEST_REPORT = latest as RelatorioGerencial;
