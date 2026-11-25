import React from "react";
import type { ConfiguracionPareto } from "../types";

interface DetalleConfiguracionProps {
  configuracion: ConfiguracionPareto | null;
  indice: number;
}

const NOMBRES_MESES: Record<number, string> = {
  1: "Enero",
  2: "Febrero",
  3: "Marzo",
  4: "Abril",
  5: "Mayo",
  6: "Junio",
  7: "Julio",
  8: "Agosto",
  9: "Septiembre",
  10: "Octubre",
  11: "Noviembre",
  12: "Diciembre",
};

export const DetalleConfiguracion: React.FC<DetalleConfiguracionProps> = ({
  configuracion,
  indice,
}) => {
  if (!configuracion) return null;

  const meses = Array.from({ length: 12 }, (_, i) => i + 1);

  return (
    <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-6">
      <div>
        <h3 className="text-lg font-bold text-slate-900">
          Detalle de la configuración #{indice + 1}
        </h3>
        <p className="text-sm text-slate-600">
          Resumen técnico, económico, balance mensual e inventario de paneles activos.
        </p>
      </div>

      {/* Indicadores clave */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xs text-slate-500">Cantidad de paneles</div>
          <div className="text-xl font-bold text-slate-900">N = {configuracion.N}</div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xs text-slate-500">Costo total C(X)</div>
          <div className="text-xl font-bold text-slate-900">
            ${configuracion.C.toLocaleString("es-MX", { maximumFractionDigits: 2 })} MXN
          </div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xs text-slate-500">Producción anual E(X)</div>
          <div className="text-xl font-bold text-slate-900">
            {configuracion.E.toFixed(1)} kWh/año
          </div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xs text-slate-500">Área ocupada A(X)</div>
          <div className="text-xl font-bold text-slate-900">
            {configuracion.A.toFixed(2)} m²
          </div>
          <div className="text-xs text-slate-500">
            Huellas: {configuracion.area_huellas_m2.toFixed(2)} m²
          </div>
        </div>
      </div>

      {/* Costo desglosado + Cobertura peor mes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
          <h4 className="font-bold text-slate-900">Costo desglosado (MXN)</h4>
          <dl className="divide-y divide-slate-200 text-sm">
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Módulos</dt>
              <dd className="font-semibold">
                ${configuracion.desglose_costo.modulos.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Soportes</dt>
              <dd className="font-semibold">
                ${configuracion.desglose_costo.soportes.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Montaje</dt>
              <dd className="font-semibold">
                ${configuracion.desglose_costo.montaje.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Preparación de terreno / obstáculos</dt>
              <dd className="font-semibold">
                ${configuracion.desglose_costo.terreno.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Costo fijo</dt>
              <dd className="font-semibold">
                ${configuracion.desglose_costo.fijo.toLocaleString("es-MX", { maximumFractionDigits: 2 })}
              </dd>
            </div>
          </dl>
        </div>

        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
          <h4 className="font-bold text-slate-900">Cobertura y sombreado (informativo)</h4>
          <dl className="divide-y divide-slate-200 text-sm">
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Cobertura del peor mes (R_peor)</dt>
              <dd className="font-semibold text-emerald-800">
                {configuracion.R_peor.toFixed(3)} ({NOMBRES_MESES[configuracion.mes_peor] ?? configuracion.mes_peor})
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Producción sin sombreado E0(X)</dt>
              <dd className="font-semibold">{configuracion.E0.toFixed(1)} kWh/año</dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Pérdidas por sombreado L_sh(X)</dt>
              <dd className="font-semibold">
                {configuracion.L_sh !== null ? `${configuracion.L_sh.toFixed(2)} %` : "No evaluable"}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Costo específico C(X)/E(X)</dt>
              <dd className="font-semibold">
                {configuracion.C_por_E !== null
                  ? `${configuracion.C_por_E.toFixed(2)} MXN/kWh·año`
                  : "N/A"}
              </dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-slate-600">Área específica A(X)/E(X)</dt>
              <dd className="font-semibold">
                {configuracion.A_por_E !== null
                  ? `${configuracion.A_por_E.toFixed(4)} m²/kWh·año`
                  : "N/A"}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Producción mensual vs demanda */}
      <div>
        <h4 className="font-bold text-slate-900 mb-2">Producción y demanda mensual</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th className="py-1.5 pr-3 font-semibold">Mes</th>
                <th className="py-1.5 pr-3 font-semibold">Producción E_m (kWh)</th>
                <th className="py-1.5 pr-3 font-semibold">Demanda D_m (kWh)</th>
                <th className="py-1.5 font-semibold">Razón de cobertura R_m</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {meses.map((m) => {
                const key = String(m);
                const e_m = configuracion.E_m[key] ?? 0;
                const d_m = configuracion.D_m[key] ?? 0;
                const r_m = configuracion.R_m[key] ?? 0;
                const esPeor = m === configuracion.mes_peor;
                return (
                  <tr key={m} className={esPeor ? "bg-amber-50 font-semibold" : ""}>
                    <td className="py-1.5 pr-3">
                      {NOMBRES_MESES[m]} {esPeor ? "(peor mes)" : ""}
                    </td>
                    <td className="py-1.5 pr-3">{e_m.toFixed(2)}</td>
                    <td className="py-1.5 pr-3">{d_m.toFixed(2)}</td>
                    <td className="py-1.5">{r_m.toFixed(3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tabla por panel activo */}
      <div>
        <h4 className="font-bold text-slate-900 mb-2">
          Tabla por panel activo ({configuracion.paneles_activos.length} paneles)
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th className="py-1.5 pr-3 font-semibold">#</th>
                <th className="py-1.5 pr-3 font-semibold">Celda (columna, fila)</th>
                <th className="py-1.5 pr-3 font-semibold">Azimut φ (°)</th>
                <th className="py-1.5 pr-3 font-semibold">Inclinación θ (°)</th>
                <th className="py-1.5 font-semibold">Modelo del catálogo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {configuracion.paneles_activos.map((p, idx) => (
                <tr key={idx}>
                  <td className="py-1.5 pr-3">{idx + 1}</td>
                  <td className="py-1.5 pr-3 font-mono text-xs">
                    ({p.c_i}, {p.f_i})
                  </td>
                  <td className="py-1.5 pr-3">{p.phi_i}°</td>
                  <td className="py-1.5 pr-3">{p.theta_i}°</td>
                  <td className="py-1.5 font-mono text-xs">{p.m_i}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
