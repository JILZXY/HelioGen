import React, { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Ejecucion, EstadoApi, MapaEscenario, ModeloPanel } from "../types";
import { exportarConfiguracionJSON, exportarFrenteCSV } from "../utils/exportar";
import { DetalleConfiguracion } from "./DetalleConfiguracion";
import { GraficaPareto } from "./GraficaPareto";
import { GraficasEvolucion } from "./GraficasEvolucion";
import { MapaTerreno } from "./MapaTerreno";
import { TablaComparativaPareto } from "./TablaComparativaPareto";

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
          Selecciona un escenario activo para consultar sus ejecuciones, frente de Pareto y gráficas de evolución.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Resultados y frente de Pareto</h2>
            <p className="text-sm text-slate-600">
              Explora las soluciones no dominadas, compara sus métricas y exporta los reportes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {ejecuciones.length > 0 && (
              <select
                value={ejecucion?.id ?? ""}
                onChange={(e) => {
                  setEjecucionId(e.target.value);
                  setIndiceConfig(0);
                  setMensajeExport(null);
                }}
                className="text-sm"
              >
                {ejecuciones.map((ej) => (
                  <option key={ej.id} value={ej.id}>
                    {ej.id} ({ej.estado}) — {ej.metricas?.tamano_frente ?? ej.frente_pareto.length} soluciones
                  </option>
                ))}
              </select>
            )}

            {ejecucion && frente.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const archivo = exportarFrenteCSV(ejecucion, versionDatos);
                    setMensajeExport(`Archivo CSV descargado: ${archivo}`);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold rounded-lg"
                >
                  Exportar frente (CSV)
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
                    className="px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold rounded-lg"
                  >
                    Exportar configuración #{indiceConfig + 1} (JSON)
                  </button>
                )}
              </>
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
          <GraficaPareto
            frente={frente}
            indiceSeleccionado={indiceConfig}
            onSeleccionar={setIndiceConfig}
          />

          <TablaComparativaPareto
            frente={frente}
            indiceSeleccionado={indiceConfig}
            onSeleccionar={setIndiceConfig}
          />

          <DetalleConfiguracion configuracion={configActiva} indice={indiceConfig} />
        </>
      )}

      <MapaTerreno
        mapa={mapa}
        cargando={cargando}
        error={error}
        panelesActivos={configActiva?.paneles_activos ?? []}
        catalogo={catalogo}
        titulo={
          configActiva
            ? `Posición en el terreno — Configuración #${indiceConfig + 1} (${configActiva.N} paneles)`
            : "Plano del arreglo"
        }
      />

      {ejecucion && <GraficasEvolucion historial={ejecucion.historial} />}
    </div>
  );
};
