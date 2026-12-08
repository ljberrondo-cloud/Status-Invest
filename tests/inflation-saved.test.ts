import { describe, expect, it } from "vitest";
import { savedUsCpi } from "@/providers/inflation";
import type { Indicator } from "@/lib/types";

describe("CPI EE.UU. guardado en el snapshot", () => {
  const saved = [
    { id: "cpiUs12m", label: "EUA", value: 3.74, unit: "% 12m", date: "2026-09-01" },
    { id: "cpiUsMes", label: "EUA mês", value: 0.35, unit: "% mes", date: "2026-10-01" },
    { id: "ipca12m", label: "Brasil", value: 4.63, unit: "% 12m", date: "2026-10-01" },
  ] as Indicator[];
  it("usa el dato guardado si es reciente", () => {
    expect(savedUsCpi(saved, new Date("2026-12-08")).map((i) => i.id)).toEqual(["cpiUs12m", "cpiUsMes"]);
  });
  it("no lo usa si quedó viejo", () => {
    expect(savedUsCpi(saved, new Date("2027-01-20"))).toEqual([]);
  });
});
