import React, { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Ejecucion, Escenario } from "../types";

interface SeccionEjecutarProps {
  escenario: Escenario | null;
  onEjecucionLista: (execId: string) => void;
}

export const SeccionEjecutar: React.FC<SeccionEjecutarProps> = ({
  escenario,
  onEjecucionLista,
}) => {
  const [modo, setModo] = useState<"n_variable" | "n_fijo">("n_variable");
  const [ejecucionActual, setEjecucionActual] = useState<Ejecucion | null>(null);
  const [lanzando, setLanzando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ejecucionActual || ejecucionActual.estado === "completado" || ejecucionActual.estado === "error") {
      return;
    }
    const timer = window.setInterval(() => {
      void api.obtenerEjecucion(ejecucionActual.id).then((actualizada) => {
        setEjecucionActual(actualizada);
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ejecucionActual]);

  if (!escenario) {
    return (
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">Ejecutar optimización NSGA-II</h2>
        <p className="text-slate-600 mt-2">
          Selecciona un escenario activo en la barra superior para lanzar la optimización.
        </p>
      </section>
    );
  }

  const lanzar = async () => {
    setError(null);
    setLanzando(true);
    try {
      const resp = await api.lanzarEjecucion(escenario.escenario.id, { modo });
      const detalle = await api.obtenerEjecucion(resp.id);
      setEjecucionActual(detalle);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar la ejecución.");
    } finally {
      setLanzando(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Ejecutar optimización NSGA-II</h2>
        <p className="text-sm text-slate-700">
          Escenario seleccionado: <span className="font-semibold">{escenario.escenario.id}</span> ·{" "}
          Serie meteorológica:{" "}
          <span className="font-semibold">
            {escenario.tiene_serie ? `Lista (${escenario.fecha_descarga_serie ?? "sin fecha"})` : "Sin definir"}
          </span>
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <label htmlFor="modo-nsga2" className="text-sm font-semibold text-slate-700">
              Modo:
            </label>
            <select
              id="modo-nsga2"
              value={modo}
              onChange={(e) => setModo(e.target.value as "n_variable" | "n_fijo")}
            >
              <option value="n_variable">NSGA-II con N variable (definitivo)</option>
              <option value="n_fijo">Corrida semilla con N fijo = N0</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void lanzar()}
            disabled={lanzando}
            className="px-6 py-2.5 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg disabled:opacity-60"
          >
            {lanzando ? "Lanzando..." : "Ejecutar NSGA-II"}
          </button>
        </div>

        <p className="text-xs text-slate-600">
          Parámetros adoptados del modelo: población 100, hasta 200 generaciones, torneo tamaño 3, cruce 0,9, mutación 0,1, activación 0,05 y parada tras 30 generaciones sin cambio del frente.
        </p>

        {error && (
          <div className="p-4 bg-red-50 border border-red-300 rounded-lg text-red-900 font-medium">
            {error}
          </div>
        )}
      </section>

      {ejecucionActual && (
        <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Ejecución {ejecucionActual.id}
              </h3>
              <p className="text-sm text-slate-700">
                Estado: <span className="font-semibold uppercase">{ejecucionActual.estado}</span>
              </p>
            </div>
            {ejecucionActual.estado === "completado" && (
              <button
                type="button"
                onClick={() => onEjecucionLista(ejecucionActual.id)}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg"
              >
                Ver resultados y frente de Pareto
              </button>
            )}
          </div>
          {ejecucionActual.metricas && (
            <p className="text-sm text-slate-700">
              Soluciones en el frente: {ejecucionActual.metricas.tamano_frente} · Tiempo:{" "}
              {ejecucionActual.metricas.tiempo_total_s} s · R_peor:{" "}
              {ejecucionActual.metricas.R_peor_min?.toFixed(2) ?? "N/A"} –{" "}
              {ejecucionActual.metricas.R_peor_max?.toFixed(2) ?? "N/A"}
            </p>
          )}
          {ejecucionActual.error && (
            <p className="text-sm text-red-800 font-medium">{ejecucionActual.error}</p>
          )}
        </section>
      )}
    </div>
  );
};
