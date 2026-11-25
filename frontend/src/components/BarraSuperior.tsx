import React from "react";
import type { Escenario, EstadoApi, SeccionNavegacion } from "../types";

interface BarraSuperiorProps {
  estado: EstadoApi | null;
  cargandoEstado: boolean;
  onRecargarEstado: () => void;
  escenarios: Escenario[];
  escenarioActivoId: string | null;
  onSeleccionarEscenario: (id: string) => void;
  seccionActiva: SeccionNavegacion;
  onCambiarSeccion: (seccion: SeccionNavegacion) => void;
}

const SECCIONES: { id: SeccionNavegacion; etiqueta: string }[] = [
  { id: "escenario", etiqueta: "Escenario" },
  { id: "catalogo", etiqueta: "Catálogo" },
  { id: "ejecutar", etiqueta: "Ejecutar" },
  { id: "resultados", etiqueta: "Resultados" },
];

export const BarraSuperior: React.FC<BarraSuperiorProps> = ({
  estado,
  cargandoEstado,
  onRecargarEstado,
  escenarios,
  escenarioActivoId,
  onSeleccionarEscenario,
  seccionActiva,
  onCambiarSeccion,
}) => {
  const enLinea = estado?.en_linea ?? false;

  return (
    <header className="bg-white border-b border-slate-300 shadow-sm">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              HelioGen
            </h1>
            <p className="text-sm text-slate-600">
              Optimización multiobjetivo de arreglos fotovoltaicos para clínicas rurales (FIA)
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-semibold ${
                enLinea
                  ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                  : "bg-amber-50 border-amber-300 text-amber-900"
              }`}
              role="status"
              aria-live="polite"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  enLinea ? "bg-emerald-600" : "bg-amber-600"
                }`}
              />
              <span>
                {enLinea
                  ? "En línea"
                  : "Sin conexión — usando datos guardados"}
              </span>
            </div>

            <button
              type="button"
              onClick={onRecargarEstado}
              disabled={cargandoEstado}
              className="px-3 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg disabled:opacity-60"
            >
              {cargandoEstado ? "Comprobando..." : "Comprobar estado"}
            </button>
          </div>
        </div>

        {!enLinea && (
          <div className="px-3.5 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
            Modo sin conexión activo: puedes editar escenarios y catálogo, ejecutar NSGA-II, inspeccionar el mapa y exportar resultados usando los datos guardados en disco. Las descargas externas permanecen deshabilitadas hasta recuperar conexión.
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-200 text-sm">
          <div className="flex items-center gap-3">
            <label htmlFor="selector-escenario-activo" className="font-semibold text-slate-700">
              Escenario activo:
            </label>
            <select
              id="selector-escenario-activo"
              value={escenarioActivoId ?? ""}
              onChange={(e) => onSeleccionarEscenario(e.target.value)}
              className="py-1.5 px-3 text-sm font-medium min-w-[220px]"
            >
              {escenarios.length === 0 ? (
                <option value="">Sin definir</option>
              ) : (
                <>
                  <option value="">Seleccionar escenario...</option>
                  {escenarios.map((esc) => (
                    <option key={esc.escenario.id} value={esc.escenario.id}>
                      {esc.escenario.id}
                      {esc.sitio?.nombre ? ` — ${esc.sitio.nombre}` : ""}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>

          <div className="text-slate-600">
            <span className="font-medium text-slate-700">Última descarga de serie: </span>
            <span>{estado?.fecha_ultima_descarga ?? "Sin definir"}</span>
          </div>
        </div>

        <nav className="flex flex-wrap gap-2 pt-1" aria-label="Secciones principales">
          {SECCIONES.map((sec) => {
            const activa = seccionActiva === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => onCambiarSeccion(sec.id)}
                className={`px-4 py-2 text-base font-semibold rounded-lg border transition-colors ${
                  activa
                    ? "bg-sky-700 text-white border-sky-800 shadow-sm"
                    : "bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200"
                }`}
              >
                {sec.etiqueta}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
