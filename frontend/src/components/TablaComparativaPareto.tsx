import React, { useMemo, useState } from "react";
import type { ConfiguracionPareto } from "../types";

interface TablaComparativaParetoProps {
  frente: ConfiguracionPareto[];
  indiceSeleccionado: number;
  onSeleccionar: (indice: number) => void;
}

type ColumnaOrden = "C" | "E" | "A" | "N" | "R_peor" | "C_por_E" | "A_por_E" | "L_sh";

const COLUMNAS: { clave: ColumnaOrden; etiqueta: string; unidad: string }[] = [
  { clave: "C", etiqueta: "C(X)", unidad: "MXN" },
  { clave: "E", etiqueta: "E(X)", unidad: "kWh/año" },
  { clave: "A", etiqueta: "A(X)", unidad: "m²" },
  { clave: "N", etiqueta: "N(X)", unidad: "paneles" },
  { clave: "R_peor", etiqueta: "R_peor", unidad: "mes" },
  { clave: "C_por_E", etiqueta: "C(X)/E(X)", unidad: "MXN/kWh·año" },
  { clave: "A_por_E", etiqueta: "A(X)/E(X)", unidad: "m²/kWh·año" },
  { clave: "L_sh", etiqueta: "L_sh", unidad: "%" },
];

export const TablaComparativaPareto: React.FC<TablaComparativaParetoProps> = ({
  frente,
  indiceSeleccionado,
  onSeleccionar,
}) => {
  const [columnaOrden, setColumnaOrden] = useState<ColumnaOrden>("C");
  const [ascendente, setAscendente] = useState(true);

  const filasOrdenadas = useMemo(() => {
    return frente
      .map((sol, indiceOriginal) => ({ sol, indiceOriginal }))
      .sort((a, b) => {
        const va = a.sol[columnaOrden] ?? Number.POSITIVE_INFINITY;
        const vb = b.sol[columnaOrden] ?? Number.POSITIVE_INFINITY;
        if (va === vb) return a.indiceOriginal - b.indiceOriginal;
        return ascendente ? Number(va) - Number(vb) : Number(vb) - Number(va);
      });
  }, [frente, columnaOrden, ascendente]);

  const alternarOrden = (col: ColumnaOrden) => {
    if (columnaOrden === col) {
      setAscendente(!ascendente);
    } else {
      setColumnaOrden(col);
      setAscendente(col !== "E" && col !== "R_peor");
    }
  };

  if (frente.length === 0) return null;

  return (
    <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
      <div>
        <h3 className="text-lg font-bold text-slate-900">
          Tabla comparativa del frente de Pareto ({frente.length} configuraciones factibles)
        </h3>
        <p className="text-sm text-slate-600">
          Las configuraciones con distinto N se comparan por sus objetivos y su cobertura (R_peor ≥ 1), no por N. Haz clic en cualquier columna para ordenar o en una fila para ver su detalle.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-slate-700">
              <th className="py-2 pr-3 font-semibold">#</th>
              {COLUMNAS.map((col) => {
                const activa = columnaOrden === col.clave;
                return (
                  <th key={col.clave} className="py-2 pr-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => alternarOrden(col.clave)}
                      className="inline-flex items-center gap-1 hover:text-sky-700 font-semibold text-left"
                    >
                      <span>{col.etiqueta}</span>
                      <span className="text-xs text-slate-500">({col.unidad})</span>
                      {activa && <span>{ascendente ? "▲" : "▼"}</span>}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filasOrdenadas.map(({ sol, indiceOriginal }) => {
              const seleccionada = indiceOriginal === indiceSeleccionado;
              return (
                <tr
                  key={indiceOriginal}
                  onClick={() => onSeleccionar(indiceOriginal)}
                  className={`cursor-pointer transition-colors ${
                    seleccionada ? "bg-sky-50 font-semibold" : "hover:bg-slate-50"
                  }`}
                >
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {indiceOriginal + 1}
                    {seleccionada && (
                      <span className="ml-1.5 px-1.5 py-0.5 text-[11px] rounded bg-sky-700 text-white font-medium">
                        Seleccionada
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    ${sol.C.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 pr-3">{sol.E.toFixed(1)}</td>
                  <td className="py-2.5 pr-3">{sol.A.toFixed(2)}</td>
                  <td className="py-2.5 pr-3">{sol.N}</td>
                  <td className="py-2.5 pr-3">
                    {sol.R_peor.toFixed(2)} (mes {sol.mes_peor})
                  </td>
                  <td className="py-2.5 pr-3">
                    {sol.C_por_E !== null ? sol.C_por_E.toFixed(2) : "N/A"}
                  </td>
                  <td className="py-2.5 pr-3">
                    {sol.A_por_E !== null ? sol.A_por_E.toFixed(4) : "N/A"}
                  </td>
                  <td className="py-2.5">
                    {sol.L_sh !== null ? `${sol.L_sh.toFixed(2)} %` : "N/A"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
