import { describe, expect, it } from "vitest";
import {
  acoes,
  balanco,
  buildFii,
  corrigeEscalaAcoes,
  dre,
  fatorUnit,
  fiiCnpjs,
  indicadoresEmpresa,
  lucro12m,
  parseCsv,
  vacancia,
  type EmpresaFundamentos,
  type Row,
} from "@/lib/cvm";
import { fundamentos } from "@/lib/fundamentos";
import { buildSignal, type SignalInput } from "@/lib/signals";

const csv = (head: string, ...lines: string[]) => parseCsv([head, ...lines].join("\n"));

describe("parseCsv", () => {
  it("separa por ; y respeta comillas", () => {
    expect(parseCsv('A;B;C\n1;"x;y";3\n')).toEqual([{ A: "1", B: "x;y", C: "3" }]);
  });
});

describe("FIIs", () => {
  const geral = csv(
    "CNPJ_Fundo_Classe;Data_Referencia;Nome_Fundo_Classe;Codigo_ISIN;Quantidade_Cotas_Emitidas;Segmento_Atuacao",
    "07.583.627/0001-61;2026-10-01;PENINSULA;BRXPMLCTF000;224952;Multicategoria",
    "28.757.546/0001-00;2026-10-01;XP MALLS FII;BRXPMLCTF000;58559855;Shoppings",
    "11.728.688/0001-47;2026-10-01;PATRIA LOG;BRHGLGCTF004;46398492;Logística",
  );
  it("mapea ticker → CNPJ por el ISIN y desempata por cantidad de cotas", () => {
    const m = fiiCnpjs(geral, ["XPML11", "HGLG11", "KNRI11"]);
    expect(m.get("XPML11")?.cnpj).toBe("28.757.546/0001-00");
    expect(m.get("HGLG11")?.segmento).toBe("Logística");
    expect(m.has("KNRI11")).toBe(false);
  });

  it("vacancia física ponderada por área, sólo inmuebles para renta terminados", () => {
    const im = csv(
      "CNPJ_Fundo_Classe;Data_Referencia;Versao;Classe;Area;Percentual_Vacancia",
      "X;2026-06-30;1;Imóveis para renda acabados;100;0.5",
      "X;2026-09-30;1;Imóveis para renda acabados;100;0",
      "X;2026-09-30;1;Imóveis para renda acabados;300;0.2",
      "X;2026-09-30;1;Imóveis para renda em construção;1000;1",
    );
    expect(vacancia(im)).toEqual({ data: "2026-09-30", fisica: 15, imoveis: 2 });
  });

  it("vacancia cargada en porcentaje (1 = 1%) se convierte", () => {
    const im = csv("CNPJ_Fundo_Classe;Data_Referencia;Versao;Classe;Area;Percentual_Vacancia", "X;2026-09-30;1;Imóveis para renda acabados;100;1", "X;2026-09-30;1;Imóveis para renda acabados;100;0");
    expect(vacancia(im)?.fisica).toBeCloseTo(0.5);
  });

  it("informe mensal: última versión, VP por cota y rendimiento anualizado sin meses negativos", () => {
    const comp = csv(
      "CNPJ_Fundo_Classe;Data_Referencia;Versao;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Percentual_Dividend_Yield_Mes;Total_Numero_Cotistas",
      "C;2026-08-01;1;1000;10;100;0.01;50",
      "C;2026-09-01;1;1000;10;100;-0.05;50",
      "C;2026-10-01;1;900;10;90;0.02;55",
      "C;2026-10-01;2;1100;10;110;0.008;60",
    );
    const f = buildFii({ cnpj: "C", nome: "F", segmento: null }, comp, [])!;
    expect(f).toMatchObject({ competencia: "2026-10", vpCota: 110, cotistas: 60, vacancia: null, meses12: 2 });
    expect(f.dyMes).toBeCloseTo(0.8);
    expect(f.dy12m).toBeCloseTo(10.8);
  });
});

describe("Empresas", () => {
  const H = "CNPJ_CIA;DT_REFER;VERSAO;ESCALA_MOEDA;ORDEM_EXERC;DT_INI_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA";
  const dreRows = csv(
    H,
    "A;2026-09-30;1;MIL;ÚLTIMO;2026-07-01;2026-09-30;3.11;Lucro/Prejuízo Consolidado do Período;30",
    "A;2026-09-30;1;MIL;ÚLTIMO;2026-01-01;2026-09-30;3.01;Receita de Venda de Bens e/ou Serviços;1000",
    "A;2026-09-30;1;MIL;ÚLTIMO;2026-01-01;2026-09-30;3.11;Lucro/Prejuízo Consolidado do Período;100",
    "A;2026-09-30;1;MIL;ÚLTIMO;2026-01-01;2026-09-30;3.11.01;Atribuído a Sócios da Empresa Controladora;90",
    "A;2026-09-30;1;MIL;PENÚLTIMO;2025-01-01;2025-09-30;3.01;Receita de Venda de Bens e/ou Serviços;800",
    "A;2026-09-30;1;MIL;PENÚLTIMO;2025-01-01;2025-09-30;3.11;Lucro/Prejuízo Consolidado do Período;60",
    "A;2026-09-30;1;MIL;PENÚLTIMO;2025-01-01;2025-09-30;3.11.01;Atribuído a Sócios da Empresa Controladora;0",
  );
  it("DRE: acumulado del año, lucro de los controladores (o el total si viene en cero) y escala en miles", () => {
    expect(dre(dreRows, "ÚLTIMO")).toEqual({ lucro: 90_000, receita: 1_000_000, ini: "2026-01-01", fim: "2026-09-30" });
    expect(dre(dreRows, "PENÚLTIMO")?.lucro).toBe(60_000);
  });

  it("lucro 12 meses = acumulado + anual anterior − mismo período anterior", () => {
    expect(lucro12m({ lucro: 90, receita: 1000, fim: "2026-09-30" }, { lucro: 60, receita: 800 }, { lucro: 100, receita: 1100 }, false)).toEqual({ lucro: 130, receita: 1300 });
    expect(lucro12m({ lucro: 90, receita: 1000, fim: "2025-12-31" }, null, null, true)).toEqual({ lucro: 90, receita: 1000 });
    expect(lucro12m({ lucro: 90, receita: 1000, fim: "2026-09-30" }, null, null, false)).toBeNull();
  });

  it("balance: patrimonio de controladores y deuda neta; bancos sin deuda", () => {
    const bpp = csv(
      "ORDEM_EXERC;ESCALA_MOEDA;CD_CONTA;DS_CONTA;VL_CONTA",
      "ÚLTIMO;MIL;2.01.04;Empréstimos e Financiamentos;50",
      "ÚLTIMO;MIL;2.02.01;Empréstimos e Financiamentos;150",
      "ÚLTIMO;MIL;2.03;Patrimônio Líquido Consolidado;500",
      "ÚLTIMO;MIL;2.03.09;Participação dos Acionistas Não Controladores;20",
      "PENÚLTIMO;MIL;2.03;Patrimônio Líquido Consolidado;999",
    );
    const bpa = csv("ORDEM_EXERC;ESCALA_MOEDA;CD_CONTA;DS_CONTA;VL_CONTA", "ÚLTIMO;MIL;1.01.01;Caixa e Equivalentes de Caixa;30", "ÚLTIMO;MIL;1.01.02;Aplicações Financeiras;20");
    const ind = [{ CD_CONTA: "3.01", DS_CONTA: "Receita de Venda de Bens e/ou Serviços" } as Row];
    expect(balanco(bpa, bpp, ind)).toEqual({ pl: 480_000, financeira: false, dividaLiquida: 150_000 });
    const banco = [{ CD_CONTA: "3.01", DS_CONTA: "Receitas da Intermediação Financeira" } as Row];
    expect(balanco(bpa, bpp, banco)?.dividaLiquida).toBeNull();
  });

  it("acciones sin tesorería, units y acciones informadas en miles", () => {
    expect(acoes(csv("VERSAO;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_TOTAL_TESOURO", "1;1000;10", "2;2000;100"))).toBe(1900);
    expect(fatorUnit("1 ação ordinária e 4 ações preferenciais")).toBe(5);
    expect(fatorUnit("1 ON E 2 PNA")).toBe(3);
    expect(fatorUnit("")).toBe(1);
    // Santander: 7,5 millones "de acciones" con patrimonio de R$ 130 bi y precio de R$ 27 → están en miles.
    expect(corrigeEscalaAcoes(7_498_531, 130e9, 27)).toBe(7_498_531_000);
    expect(corrigeEscalaAcoes(5_700_000_000, 190e9, 21)).toBe(5_700_000_000);
  });

  it("indicadores: P/L, P/VP, ROE, margen y deuda/patrimonio (con units)", () => {
    const e: EmpresaFundamentos = { cnpj: "A", nome: "A", dataRef: "2026-09-30", doc: "ITR", lucro12m: 100, receita12m: 1000, patrimonioLiquido: 500, acoes: 100, fator: 1, dividaLiquida: 250, financeira: false };
    expect(indicadoresEmpresa(e, 10)).toEqual({ pl: 10, pvp: 2, roe: 20, margem: 10, divPl: 0.5 });
    expect(indicadoresEmpresa({ ...e, fator: 5 }, 50).pl).toBe(10);
    expect(indicadoresEmpresa(e, null).pl).toBeNull();
  });

  it("fundamentos() usa el archivo de la CVM y el precio actual", () => {
    const cvm = {
      geradoEm: "",
      empresas: { ABCD3: { cnpj: "A", nome: "A", dataRef: "2026-09-30", doc: "ITR" as const, lucro12m: 100, receita12m: null, patrimonioLiquido: 500, acoes: 100, fator: 1, dividaLiquida: null, financeira: true } },
      fiis: { ABCD11: { cnpj: "B", nome: "B", segmento: "Logística", competencia: "2026-10", patrimonioLiquido: 1000, cotas: 10, vpCota: 100, dyMes: 0.8, dy12m: 10, meses12: 12, cotistas: 5, vacancia: { data: "2026-09-30", fisica: 4, imoveis: 3 } } },
    };
    expect(fundamentos("abcd3", "acciones", 10, cvm)).toMatchObject({ tipo: "empresa", pl: 10, pvp: 2, financeira: true });
    expect(fundamentos("ABCD11", "fiis", 85, cvm)).toMatchObject({ tipo: "fii", pvp: 0.85, vacancia: 4 });
    expect(fundamentos("ABCD11", "acciones", 85, cvm)).toBeNull();
  });
});

describe("señales con datos de la CVM", () => {
  const base: SignalInput = { cls: "fiis", excluded: false, tech: null, pe: null, low52: null, high52: null, price: null, dy: null, incomeTrend: null, weight: null, maxAssetPct: 100, classGap: null, tolerance: 5 };
  it("FII: descuento sobre el VP suma, vacancia muy alta es alerta", () => {
    expect(buildSignal({ ...base, pvp: 0.8 }).fund[0]).toMatchObject({ tone: "pos" });
    const r = buildSignal({ ...base, pvp: 1, vacancia: 35 });
    expect(r.signal).toBe("alerta");
    expect(r.headline).toContain("Vacância");
  });
  it("acciones: ROE alto suma, deuda alta resta", () => {
    const r = buildSignal({ ...base, cls: "acciones", pe: 8, pvp: 1.2, roe: 20, divPl: 2.5 });
    expect(r.fund.map((n) => n.tone)).toEqual(["pos", "neutral", "pos", "neg"]);
    expect(r.fundScore).toBe(1);
  });
});
