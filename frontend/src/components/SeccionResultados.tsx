import React, { lazy, Suspense, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { api } from "../api/client";
import type { Ejecucion, EstadoApi, MapaEscenario, ModeloPanel } from "../types";
import { exportarConfiguracionJSON, exportarFrenteCSV } from "../utils/exportar";
import { DetalleConfiguracion } from "./DetalleConfiguracion";
import { MapaTerreno } from "./MapaTerreno";
import { TablaComparativaPareto } from "./TablaComparativaPareto";

const GraficaPareto = lazy(() => import("./GraficaPareto").then((modulo) => ({ default: modulo.GraficaPareto })));
const GraficasEvolucion = lazy(() => import("./GraficasEvolucion").then((modulo) => ({ default: modulo.GraficasEvolucion })));

interface SeccionResultadosProps {
  escenarioActivoId: string | null;
  ejecucionSeleccionadaId: string | null;
  catalogo: ModeloPanel[];
  estadoApi: EstadoApi | null;
}

export const SeccionResultados: React.FC<SeccionResultadosProps> = ({
  escenarioActivoId,
  ejecucionSeleccionadaId,
  catalogo,
  estadoApi,
}) => {
  const [ejecuciones, setEjecuciones] = useState<Ejecucion[]>([]);
  const [ejecucionId, setEjecucionId] = useState<string | null>(ejecucionSeleccionadaId);
  const [indiceConfig, setIndiceConfig] = useState(0);
  const [mapa, setMapa] = useState<MapaEscenario | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensajeExport, setMensajeExport] = useState<string | null>(null);

  useEffect(() => {
    setEjecucionId(ejecucionSeleccionadaId);
    setIndiceConfig(0);
  }, [ejecucionSeleccionadaId]);

  useEffect(() => {
    if (!escenarioActivoId) {
      setEjecuciones([]);
      setMapa(null);
      return;
    }
    setCargando(true);
    setError(null);
    setMensajeExport(null);
    Promise.all([
      api.listarEjecuciones(escenarioActivoId),
      api.obtenerMapa(escenarioActivoId, false),
    ])
      .then(([lista, mapaEsc]) => {
        setEjecuciones(lista);
        setMapa(mapaEsc);
        if (lista.length > 0 && (!ejecucionId || !lista.some((e) => e.id === ejecucionId))) {
          setEjecucionId(lista[0].id);
          setIndiceConfig(0);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error cargando resultados."))
      .finally(() => setCargando(false));
  }, [escenarioActivoId]);

  const ejecucion = ejecuciones.find((e) => e.id === ejecucionId) ?? ejecuciones[0] ?? null;
  const frente = ejecucion?.frente_pareto ?? [];
  const configActiva = frente[indiceConfig] ?? null;
  const versionDatos = estadoApi?.version_datos ?? "HelioGen v2";

  if (!escenarioActivoId) {
    return (
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">Resultados</h2>
        <p className="text-slate-600 mt-2">
          Elige un escenario en la barra superior para consultar sus alternativas.
        </p>
      </section>
    );
  }

  return (
    <div className="results-workspace space-y-5">
      <section className="results-actions bg-white p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Alternativas de diseño</h2>
            <p className="text-sm text-slate-600">
              Selecciona un punto de la gráfica o una fila para ver su configuración.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 md:items-end">
            {ejecuciones.length > 0 && (
              <select
                value={ejecucion?.id ?? ""}
                onChange={(e) => {
                  setEjecucionId(e.target.value);
                  setIndiceConfig(0);
                  setMensajeExport(null);
                }}
                className="w-full text-sm md:min-w-[300px] md:max-w-[420px]"
              >
                {ejecuciones.map((ej) => (
                  <option key={ej.id} value={ej.id}>
                    {ej.id} ({ej.estado}) — {ej.metricas?.tamano_frente ?? ej.frente_pareto.length} soluciones
                  </option>
                ))}
              </select>
            )}

            {ejecucion && frente.length > 0 && (
              <div className="flex flex-wrap gap-2 md:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const archivo = exportarFrenteCSV(ejecucion, versionDatos);
                    setMensajeExport(`Archivo CSV descargado: ${archivo}`);
                  }}
                  className="whitespace-nowrap rounded-full bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
                >
                  <Download size={15} className="mr-1.5 inline" />Exportar tabla
                </button>
                {configActiva && (
                  <button
                    type="button"
                    onClick={() => {
                      const archivo = exportarConfiguracionJSON(
                        ejecucion,
                        configActiva,
                        indiceConfig,
                        versionDatos
                      );
                      setMensajeExport(`Reporte JSON descargado: ${archivo}`);
                    }}
                    className="whitespace-nowrap rounded-full bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
                  >
                    <Download size={15} className="mr-1.5 inline" />Descargar configuración
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {mensajeExport && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg text-sm text-emerald-900 font-medium">
            {mensajeExport}
          </div>
        )}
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
      </section>

      {frente.length > 0 && (
        <>
          <section className="analytics-card overflow-hidden bg-white p-5 sm:p-7">
            <Suspense fallback={<div className="grid min-h-[400px] place-items-center text-sm text-slate-500">Preparando gráficas…</div>}>
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:gap-0">
                <div className="min-w-0 xl:pr-6">
                  <GraficaPareto frente={frente} indiceSeleccionado={indiceConfig} onSeleccionar={setIndiceConfig} />
                </div>
                <div className="min-w-0 border-t border-[#D8DCE2] pt-5 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
                  <TablaComparativaPareto frente={frente} indiceSeleccionado={indiceConfig} onSeleccionar={setIndiceConfig} />
                </div>
              </div>
            </Suspense>
          </section>

          <section className="selection-workspace p-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <h3 className="text-lg font-bold text-[#141414]">Configuración seleccionada</h3>
              </div>
              {configActiva && <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#011638]">#{indiceConfig + 1} · {configActiva.N} paneles</span>}
            </div>
            <div className="flex flex-col gap-3">
              <MapaTerreno
                mapa={mapa}
                cargando={cargando}
                error={error}
                panelesActivos={configActiva?.paneles_activos ?? []}
                catalogo={catalogo}
                titulo={configActiva ? `Ubicación · Configuración #${indiceConfig + 1}` : "Ubicación del diseño"}
              />
              <DetalleConfiguracion configuracion={configActiva} indice={indiceConfig} />
            </div>
          </section>
        </>
      )}

      {frente.length === 0 && <MapaTerreno mapa={mapa} cargando={cargando} error={error} catalogo={catalogo} titulo="Plano del arreglo" />}

      {ejecucion && <Suspense fallback={<div className="rounded-2xl border border-[#D8DCE2] bg-white p-6 text-sm text-slate-500">Cargando evolución…</div>}><GraficasEvolucion historial={ejecucion.historial} /></Suspense>}
    </div>
  );
};
