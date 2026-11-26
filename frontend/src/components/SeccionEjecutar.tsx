import React, { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Ejecucion, Escenario, EstadoApi } from "../types";

interface SeccionEjecutarProps {
  escenario: Escenario | null;
  estadoApi: EstadoApi | null;
  onEjecucionLista: (execId: string) => void;
}

export const SeccionEjecutar: React.FC<SeccionEjecutarProps> = ({
  escenario,
  estadoApi,
  onEjecucionLista,
}) => {
  const [modo, setModo] = useState<"n_variable" | "n_fijo">("n_variable");
  const [ejecucionActual, setEjecucionActual] = useState<Ejecucion | null>(null);
  const [lanzando, setLanzando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (
      !ejecucionActual ||
      ejecucionActual.estado === "completado" ||
      ejecucionActual.estado === "error"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void api
        .obtenerEjecucion(ejecucionActual.id)
        .then((actualizada) => {
          setEjecucionActual(actualizada);
        })
        .catch(() => {
          // Mantener polling en el siguiente ciclo
        });
    }, 600);
    return () => window.clearInterval(timer);
  }, [ejecucionActual]);

  const paramsAdoptados = estadoApi?.parametros_nsga2;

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

  const progreso = ejecucionActual?.progreso;
  const genActual = progreso?.generacion_actual ?? ejecucionActual?.historial.length ?? 0;
  const genMax =
    progreso?.generaciones_max ??
    ejecucionActual?.parametros_usados?.generaciones_max ??
    paramsAdoptados?.generaciones_max ??
    200;
  const propFact =
    progreso?.proporcion_factibles ??
    (ejecucionActual?.historial.length
      ? ejecucionActual.historial[ejecucionActual.historial.length - 1].proporcion_factibles
      : 0);
  const porcentajeBarra =
    ejecucionActual?.estado === "completado"
      ? 100
      : Math.min(100, Math.max(0, progreso?.porcentaje ?? (genActual / Math.max(1, genMax)) * 100));

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Ejecutar optimización NSGA-II</h2>
          <p className="text-sm text-slate-700 mt-1">
            Escenario activo: <span className="font-semibold">{escenario.escenario.id}</span> ·{" "}
            Serie meteorológica:{" "}
            <span className="font-semibold">
              {escenario.tiene_serie
                ? `Guardada (${escenario.fecha_descarga_serie ?? "sin fecha"})`
                : "Sin definir"}
            </span>
          </p>
        </div>

        {/* Parámetros adoptados visibles */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
          <h3 className="text-sm font-bold text-slate-800 mb-2">
            Parámetros adoptados del modelo (NSGA-II)
          </h3>
          {paramsAdoptados ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm text-slate-700">
              <div>
                <span className="block text-xs text-slate-500">Población</span>
                <span className="font-semibold">{paramsAdoptados.poblacion} individuos</span>
              </div>
              <div>
                <span className="block text-xs text-slate-500">Generaciones máx.</span>
                <span className="font-semibold">{paramsAdoptados.generaciones_max}</span>
              </div>
              <div>
                <span className="block text-xs text-slate-500">Selección / Cruce</span>
                <span className="font-semibold">
                  Torneo {paramsAdoptados.torneo} · {paramsAdoptados.cruce}
                </span>
              </div>
              <div>
                <span className="block text-xs text-slate-500">Mutación / Parada</span>
                <span className="font-semibold">
                  {paramsAdoptados.mutacion_gen} / {paramsAdoptados.mutacion_activacion} ·{" "}
                  {paramsAdoptados.convergencia_generaciones} gens sin cambio
                </span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-600">Cargando parámetros desde el backend...</p>
          )}
        </div>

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
            disabled={lanzando || ejecucionActual?.estado === "ejecutando" || !escenario.tiene_serie}
            className="px-6 py-2.5 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {lanzando
              ? "Iniciando..."
              : ejecucionActual?.estado === "ejecutando"
              ? "Ejecutando..."
              : "Ejecutar optimización (NSGA-II)"}
          </button>
        </div>

        {!escenario.tiene_serie && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-sm text-amber-900 font-medium">
            Falta la serie meteorológica de este escenario: ve a la sección «Escenario» para descargarla de NASA POWER (requiere internet) o cargarla localmente antes de ejecutar.
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-300 rounded-lg text-red-900 font-medium">
            {error}
          </div>
        )}
      </section>

      {ejecucionActual && (
        <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Progreso de ejecución ({ejecucionActual.id})
              </h3>
              <p className="text-sm text-slate-700">
                Estado:{" "}
                <span className="font-semibold uppercase">{ejecucionActual.estado}</span> ·
                Generación actual:{" "}
                <span className="font-semibold">
                  {genActual} / {genMax}
                </span>{" "}
                · Proporción de factibles:{" "}
                <span className="font-semibold">{(propFact * 100).toFixed(1)} %</span>
              </p>
            </div>
            {ejecucionActual.estado === "completado" && (
              <button
                type="button"
                onClick={() => onEjecucionLista(ejecucionActual.id)}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg"
              >
                Abrir resultados y frente de Pareto
              </button>
            )}
          </div>

          {/* Barra de progreso */}
          <div className="space-y-1">
            <div className="w-full h-4 bg-slate-200 rounded-full overflow-hidden border border-slate-300">
              <div
                className={`h-full transition-all duration-300 ${
                  ejecucionActual.estado === "error"
                    ? "bg-red-600"
                    : ejecucionActual.estado === "completado"
                    ? "bg-emerald-600"
                    : "bg-sky-600"
                }`}
                style={{ width: `${porcentajeBarra}%` }}
                role="progressbar"
                aria-valuenow={Math.round(porcentajeBarra)}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            </div>
            <div className="flex justify-between text-xs text-slate-600">
              <span>Avance: {porcentajeBarra.toFixed(1)} %</span>
              <span>
                Frente actual: {progreso?.tamano_frente ?? ejecucionActual.frente_pareto.length}{" "}
                configuraciones
              </span>
            </div>
          </div>

          {ejecucionActual.metricas && (
            <p className="text-sm text-slate-700">
              Tiempo total: {ejecucionActual.metricas.tiempo_total_s} s · R_peor:{" "}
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
