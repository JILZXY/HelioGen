import React from "react";
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { ConfiguracionPareto } from "../types";

interface GraficaParetoProps {
  frente: ConfiguracionPareto[];
  indiceSeleccionado: number;
  onSeleccionar: (indice: number) => void;
}

interface PuntoPareto {
  indice: number;
  C: number;
  E: number;
  A: number;
  N: number;
  R_peor: number;
}

function colorPorArea(area: number, minA: number, maxA: number): string {
  const rango = Math.max(1e-6, maxA - minA);
  const t = Math.max(0, Math.min(1, (area - minA) / rango));
  if (t < 0.33) return "#059669"; // menor área (verde)
  if (t < 0.66) return "#0284c7"; // área intermedia (azul)
  return "#d97706"; // mayor área (ámbar)
}

export const GraficaPareto: React.FC<GraficaParetoProps> = ({
  frente,
  indiceSeleccionado,
  onSeleccionar,
}) => {
  if (frente.length === 0) {
    return null;
  }

  const areas = frente.map((s) => s.A);
  const minA = Math.min(...areas);
  const maxA = Math.max(...areas);

  const datos: PuntoPareto[] = frente.map((s, idx) => ({
    indice: idx,
    C: Number(s.C.toFixed(2)),
    E: Number(s.E.toFixed(2)),
    A: Number(s.A.toFixed(2)),
    N: s.N,
    R_peor: Number(s.R_peor.toFixed(3)),
  }));

  return (
    <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-slate-900">
            Frente de Pareto: Costo C(X) frente a Producción E(X)
          </h3>
          <p className="text-sm text-slate-600">
            El tamaño y color de cada punto representan el área ocupada A(X) en m². Haz clic en un punto para inspeccionar la configuración.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-emerald-600" />
            Menor área
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-sky-600" />
            Área media
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-amber-600" />
            Mayor área
          </span>
        </div>
      </div>

      <div className="w-full h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 16, right: 24, bottom: 20, left: 16 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis
              type="number"
              dataKey="C"
              name="Costo C(X)"
              unit=" MXN"
              tick={{ fontSize: 12, fill: "#334155" }}
              label={{
                value: "Costo total C(X) [MXN]",
                position: "insideBottom",
                offset: -10,
                fill: "#1e293b",
                fontSize: 13,
              }}
            />
            <YAxis
              type="number"
              dataKey="E"
              name="Producción E(X)"
              unit=" kWh"
              tick={{ fontSize: 12, fill: "#334155" }}
              label={{
                value: "Producción anual E(X) [kWh/año]",
                angle: -90,
                position: "insideLeft",
                fill: "#1e293b",
                fontSize: 13,
              }}
            />
            <ZAxis type="number" dataKey="A" range={[80, 340]} name="Área A(X)" unit=" m²" />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const p = payload[0].payload as PuntoPareto;
                return (
                  <div className="bg-white border border-slate-300 rounded-lg p-3 shadow-md text-xs space-y-1 text-slate-800">
                    <div className="font-bold text-sm">Configuración #{p.indice + 1}</div>
                    <div>Paneles (N): {p.N}</div>
                    <div>C(X): ${p.C.toLocaleString("es-MX")} MXN</div>
                    <div>E(X): {p.E.toLocaleString("es-MX")} kWh/año</div>
                    <div>A(X): {p.A} m²</div>
                    <div>R_peor: {p.R_peor}</div>
                  </div>
                );
              }}
            />
            <Scatter
              data={datos}
              onClick={(entrada: { indice?: number; payload?: PuntoPareto }) => {
                const idx = entrada?.indice ?? entrada?.payload?.indice;
                if (typeof idx === "number") {
                  onSeleccionar(idx);
                }
              }}
            >
              {datos.map((p) => {
                const seleccionado = p.indice === indiceSeleccionado;
                return (
                  <Cell
                    key={`punto-${p.indice}`}
                    fill={colorPorArea(p.A, minA, maxA)}
                    stroke={seleccionado ? "#0f172a" : "#ffffff"}
                    strokeWidth={seleccionado ? 3 : 1}
                    cursor="pointer"
                  />
                );
              })}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};
