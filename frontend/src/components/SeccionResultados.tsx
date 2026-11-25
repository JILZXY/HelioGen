import React, { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Ejecucion, MapaEscenario, ModeloPanel } from "../types";
import { MapaTerreno } from "./MapaTerreno";

interface SeccionResultadosProps {
  escenarioActivoId: string | null;
  ejecucionSeleccionadaId: string | null;
  catalogo: ModeloPanel[];
}

export const SeccionResultados: React.FC<SeccionResultadosProps> = ({
  escenarioActivoId,
  ejecucionSeleccionadaId,
  catalogo,
}) => {
  const [ejecuciones, setEjecuciones] = useState<Ejecucion[]>([]);
  const [ejecucionId, setEjecucionId] = useState<string | null>(ejecucionSeleccionadaId);
  const [indiceConfig, setIndiceConfig] = useState(0);
  const [mapa, setMapa] = useState<MapaEscenario | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEjecucionId(ejecucionSeleccionadaId);
  }, [ejecucionSeleccionadaId]);

  useEffect(() => {
    if (!escenarioActivoId) {
      setEjecuciones([]);
      setMapa(null);
      return;
    }
    setCargando(true);
    setError(null);
    Promise.all([
      api.listarEjecuciones(escenarioActivoId),
      api.obtenerMapa(escenarioActivoId, false),
    ])
      .then(([lista, mapaEsc]) => {
        setEjecuciones(lista);
        setMapa(mapaEsc);
        if (!ejecucionId && lista.length > 0) {
          setEjecucionId(lista[0].id);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error cargando resultados."))
      .finally(() => setCargando(false));
  }, [escenarioActivoId]);

  const ejecucion = ejecuciones.find((e) => e.id === ejecucionId) ?? ejecuciones[0] ?? null;
  const frente = ejecucion?.frente_pareto ?? [];
  const configActiva = frente[indiceConfig] ?? null;

  if (!escenarioActivoId) {
    return (
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">Resultados</h2>
        <p className="text-slate-600 mt-2">
          Selecciona un escenario activo para consultar sus ejecuciones y frente de Pareto.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Resultados de optimización</h2>
            <p className="text-sm text-slate-600">
              Selecciona una configuración del frente de Pareto para dibujar sus paneles sobre el terreno.
            </p>
          </div>

          {ejecuciones.length > 0 && (
            <select
              value={ejecucion?.id ?? ""}
              onChange={(e) => {
                setEjecucionId(e.target.value);
                setIndiceConfig(0);
              }}
              className="text-sm"
            >
              {ejecuciones.map((ej) => (
                <option key={ej.id} value={ej.id}>
                  {ej.id} ({ej.estado}) — {ej.metricas?.tamano_frente ?? 0} soluciones
                </option>
              ))}
            </select>
          )}
        </div>

        {error && <p className="text-sm text-red-800 font-medium">{error}</p>}
        {cargando && <p className="text-sm text-slate-600">Cargando resultados...</p>}

        {!cargando && ejecuciones.length === 0 && (
          <p className="text-slate-600 text-base">
            Este escenario no tiene ejecuciones todavía. Ve a la sección «Ejecutar» para correr NSGA-II.
          </p>
        )}

        {ejecucion && frente.length === 0 && ejecucion.diagnostico_infactibilidad && (
          <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg text-amber-900">
            <p className="font-semibold">No se encontró ninguna configuración factible</p>
            <p className="text-sm mt-1">{ejecucion.diagnostico_infactibilidad.recomendacion}</p>
          </div>
        )}

        {frente.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-300 text-slate-700">
                  <th className="py-2 pr-3 font-semibold">#</th>
                  <th className="py-2 pr-3 font-semibold">N paneles</th>
                  <th className="py-2 pr-3 font-semibold">Costo C(X) (MXN)</th>
                  <th className="py-2 pr-3 font-semibold">Producción E(X) (kWh/año)</th>
                  <th className="py-2 pr-3 font-semibold">Área A(X) (m²)</th>
                  <th className="py-2 pr-3 font-semibold">R_peor (mes)</th>
                  <th className="py-2 font-semibold">L_sh (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {frente.map((sol, idx) => {
                  const seleccionada = idx === indiceConfig;
                  return (
                    <tr
                      key={idx}
                      onClick={() => setIndiceConfig(idx)}
                      className={`cursor-pointer ${
                        seleccionada ? "bg-sky-50 font-semibold" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-2 pr-3">{idx + 1}</td>
                      <td className="py-2 pr-3">{sol.N}</td>
                      <td className="py-2 pr-3">${sol.C.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="py-2 pr-3">{sol.E.toFixed(1)}</td>
                      <td className="py-2 pr-3">{sol.A.toFixed(2)}</td>
                      <td className="py-2 pr-3">
                        {sol.R_peor.toFixed(2)} (mes {sol.mes_peor})
                      </td>
                      <td className="py-2">
                        {sol.L_sh !== null ? `${sol.L_sh.toFixed(2)} %` : "N/A"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <MapaTerreno
        mapa={mapa}
        cargando={cargando}
        error={error}
        panelesActivos={configActiva?.paneles_activos ?? []}
        catalogo={catalogo}
        titulo={
          configActiva
            ? `Arreglo seleccionado (#${indiceConfig + 1}: ${configActiva.N} paneles)`
            : "Plano del arreglo"
        }
      />
    </div>
  );
};
