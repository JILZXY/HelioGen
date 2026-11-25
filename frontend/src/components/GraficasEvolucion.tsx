import React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RegistroGeneracion } from "../types";

interface GraficasEvolucionProps {
  historial: RegistroGeneracion[];
}

export const GraficasEvolucion: React.FC<GraficasEvolucionProps> = ({ historial }) => {
  if (historial.length === 0) return null;

  const datos = historial.map((h) => ({
    generacion: h.generacion,
    C_min: h.mejores_objetivos ? Number(h.mejores_objetivos.C_min.toFixed(2)) : null,
    E_max: h.mejores_objetivos ? Number(h.mejores_objetivos.E_max.toFixed(2)) : null,
    A_min: h.mejores_objetivos ? Number(h.mejores_objetivos.A_min.toFixed(2)) : null,
    prop_fact_pct: Number((h.proporcion_factibles * 100).toFixed(1)),
    tamano_frente: h.tamano_frente,
  }));

  return (
    <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
      <div>
        <h3 className="text-lg font-bold text-slate-900">
          Evolución por generación (NSGA-II)
        </h3>
        <p className="text-sm text-slate-600">
          Seguimiento de los tres objetivos del frente factible y de la proporción de individuos factibles por generación.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="border border-slate-200 rounded-lg p-4">
          <h4 className="text-sm font-bold text-slate-800 mb-2">
            Menor costo del frente C_min (MXN)
          </h4>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={datos}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="generacion" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={70} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="C_min"
                  name="C_min (MXN)"
                  stroke="#0284c7"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg p-4">
          <h4 className="text-sm font-bold text-slate-800 mb-2">
            Mayor producción del frente E_max (kWh/año)
          </h4>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={datos}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="generacion" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={70} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="E_max"
                  name="E_max (kWh/año)"
                  stroke="#059669"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg p-4">
          <h4 className="text-sm font-bold text-slate-800 mb-2">
            Menor área del frente A_min (m²)
          </h4>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={datos}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="generacion" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={60} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="A_min"
                  name="A_min (m²)"
                  stroke="#d97706"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg p-4">
          <h4 className="text-sm font-bold text-slate-800 mb-2">
            Proporción de factibles (%) por generación
          </h4>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={datos}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="generacion" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={50} unit="%" />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="prop_fact_pct"
                  name="Factibles (%)"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
};
