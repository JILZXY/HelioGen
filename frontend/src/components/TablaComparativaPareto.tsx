import React, { useMemo, useState } from "react";
import type { ConfiguracionPareto } from "../types";

interface TablaComparativaParetoProps {
  frente: ConfiguracionPareto[];
  indiceSeleccionado: number;
  onSeleccionar: (indice: number) => void;
}

type ColumnaOrden = "C" | "E" | "A" | "N" | "R_peor" | "C_por_E" | "A_por_E" | "L_sh";

const COLUMNAS: { clave: ColumnaOrden; etiqueta: string; unidad: string }[] = [
  { clave: "C", etiqueta: "Costo", unidad: "MXN" },
  { clave: "E", etiqueta: "Energía", unidad: "kWh/año" },
  { clave: "A", etiqueta: "Área", unidad: "m²" },
  { clave: "N", etiqueta: "Paneles", unidad: "N" },
  { clave: "R_peor", etiqueta: "R peor", unidad: "mes" },
  { clave: "C_por_E", etiqueta: "C/E", unidad: "MXN/kWh·año" },
  { clave: "A_por_E", etiqueta: "A/E", unidad: "m²/kWh·año" },
  { clave: "L_sh", etiqueta: "Pérdida", unidad: "%" },
];
const MESES_CORTOS = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export const TablaComparativaPareto: React.FC<TablaComparativaParetoProps> = ({
  frente,
  indiceSeleccionado,
  onSeleccionar,
}) => {
  const [columnaOrden, setColumnaOrden] = useState<ColumnaOrden>("C");
  const [ascendente, setAscendente] = useState(true);
  const [expandida, setExpandida] = useState(false);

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

  const filasVisibles = useMemo(() => {
    if (expandida) return filasOrdenadas;
    const vistaPrevia = filasOrdenadas.slice(0, 6);
    if (!vistaPrevia.some(({ indiceOriginal }) => indiceOriginal === indiceSeleccionado)) {
      const seleccionada = filasOrdenadas.find(({ indiceOriginal }) => indiceOriginal === indiceSeleccionado);
      if (seleccionada) vistaPrevia.push(seleccionada);
    }
    return vistaPrevia;
  }, [filasOrdenadas, expandida, indiceSeleccionado]);

  const alternarOrden = (columna: ColumnaOrden) => {
    if (columnaOrden === columna) {
      setAscendente(!ascendente);
    } else {
      setColumnaOrden(columna);
      setAscendente(columna !== "E" && columna !== "R_peor");
    }
  };

  if (frente.length === 0) return null;

  return (
    <div className="flex h-full min-w-0 flex-col gap-3">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Alternativas</h3>
          <span className="rounded-full bg-[#EEF0F2] px-2.5 py-1 text-xs font-semibold text-[#011638]">
            {frente.length} factibles
          </span>
        </div>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          Selecciona una fila para inspeccionar. Ordena desde los encabezados.
        </p>
      </div>

      <div className={"min-w-0 overflow-auto " + (expandida ? "max-h-[580px]" : "")}>
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#cbdce8] text-slate-700">
              <th className="whitespace-nowrap py-3 pr-3 font-semibold">#</th>
              {(expandida ? COLUMNAS : COLUMNAS.slice(0, 5)).map((columna) => {
                const activa = columnaOrden === columna.clave;
                return (
                  <th key={columna.clave} className="whitespace-nowrap py-3 pr-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => alternarOrden(columna.clave)}
                      title={columna.etiqueta + " (" + columna.unidad + ")"}
                      className="inline-flex items-center gap-1 text-left font-semibold hover:text-[#24678f]"
                    >
                      <span>{columna.etiqueta}</span>
                      {activa && <span aria-label={ascendente ? "ascendente" : "descendente"}>{ascendente ? "▲" : "▼"}</span>}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3E5E8]">
            {filasVisibles.map(({ sol, indiceOriginal }) => {
              const seleccionada = indiceOriginal === indiceSeleccionado;
              return (
                <tr
                  key={indiceOriginal}
                  onClick={() => onSeleccionar(indiceOriginal)}
                  className={"cursor-pointer transition-colors " + (seleccionada
                    ? "bg-[#FBF5DE] font-semibold text-[#011638]"
                    : "hover:bg-[#F7F8FA]")}
                >
                  <td className="whitespace-nowrap py-3 pr-3">
                    {indiceOriginal + 1}
                    {seleccionada && (
                      <span
                        aria-label="Configuración seleccionada"
                        title="Configuración seleccionada"
                        className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#347da9] align-middle"
                      />
                    )}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-3">
                    {"$" + sol.C.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-3">{sol.E.toFixed(1)}</td>
                  <td className="whitespace-nowrap py-3 pr-3">{sol.A.toFixed(2)}</td>
                  <td className="whitespace-nowrap py-3 pr-3">{sol.N}</td>
                  <td className="whitespace-nowrap py-3 pr-3">
                    {sol.R_peor.toFixed(2)} ({MESES_CORTOS[sol.mes_peor] ?? sol.mes_peor})
                  </td>
                  {expandida && <>
                    <td className="whitespace-nowrap py-3 pr-3">{sol.C_por_E !== null ? sol.C_por_E.toFixed(2) : "N/A"}</td>
                    <td className="whitespace-nowrap py-3 pr-3">{sol.A_por_E !== null ? sol.A_por_E.toFixed(4) : "N/A"}</td>
                    <td className="whitespace-nowrap py-3">{sol.L_sh !== null ? sol.L_sh.toFixed(2) + " %" : "N/A"}</td>
                  </>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-[#e1eaf1] pt-3">
        <span className="text-xs text-slate-500">
          {expandida ? "Mostrando " + frente.length + " alternativas" : "Vista previa de " + filasVisibles.length + " alternativas"}
        </span>
        {frente.length > 6 && (
          <button
            type="button"
            onClick={() => setExpandida((valor) => !valor)}
            className="text-xs font-semibold text-[#245e83] underline decoration-[#a9c7dc] underline-offset-4 hover:text-[#123f60]"
          >
            {expandida ? "Mostrar resumen" : "Ver tabla completa"}
          </button>
        )}
      </div>
    </div>
  );
};
