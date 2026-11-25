import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { BarraSuperior } from "./components/BarraSuperior";
import { EditorCatalogo } from "./components/EditorCatalogo";
import { EditorEscenario } from "./components/EditorEscenario";
import { SeccionEjecutar } from "./components/SeccionEjecutar";
import { SeccionResultados } from "./components/SeccionResultados";
import type {
  Escenario,
  EstadoApi,
  ModeloPanel,
  SeccionNavegacion,
} from "./types";

export default function App() {
  const [seccion, setSeccion] = useState<SeccionNavegacion>("escenario");
  const [estado, setEstado] = useState<EstadoApi | null>(null);
  const [cargandoEstado, setCargandoEstado] = useState(false);
  const [catalogo, setCatalogo] = useState<ModeloPanel[]>([]);
  const [escenarios, setEscenarios] = useState<Escenario[]>([]);
  const [escenarioActivoId, setEscenarioActivoId] = useState<string | null>(null);
  const [ejecucionSeleccionadaId, setEjecucionSeleccionadaId] = useState<string | null>(null);
  const [errorGlobal, setErrorGlobal] = useState<string | null>(null);

  const refrescarEstado = useCallback(async () => {
    setCargandoEstado(true);
    try {
      const est = await api.obtenerEstado();
      setEstado(est);
    } catch (err) {
      setEstado({
        en_linea: false,
        version_datos: "Sin respuesta del servidor",
        fecha_ultima_descarga: null,
      });
      setErrorGlobal(err instanceof Error ? err.message : "No se pudo consultar /api/estado.");
    } finally {
      setCargandoEstado(false);
    }
  }, []);

  const refrescarCatalogo = useCallback(async () => {
    const lista = await api.listarCatalogo();
    setCatalogo(lista);
  }, []);

  const refrescarEscenarios = useCallback(
    async (seleccionarId?: string) => {
      const lista = await api.listarEscenarios();
      setEscenarios(lista);
      if (seleccionarId !== undefined) {
        setEscenarioActivoId(seleccionarId || null);
      } else if (lista.length > 0 && !escenarioActivoId) {
        setEscenarioActivoId(lista[0].escenario.id);
      }
    },
    [escenarioActivoId]
  );

  useEffect(() => {
    void Promise.all([refrescarEstado(), refrescarCatalogo(), refrescarEscenarios()]).catch(
      (err) => {
        setErrorGlobal(err instanceof Error ? err.message : "Error cargando datos iniciales.");
      }
    );
  }, []);

  const escenarioActivo =
    escenarios.find((e) => e.escenario.id === escenarioActivoId) ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <BarraSuperior
        estado={estado}
        cargandoEstado={cargandoEstado}
        onRecargarEstado={() => void refrescarEstado()}
        escenarios={escenarios}
        escenarioActivoId={escenarioActivoId}
        onSeleccionarEscenario={(id) => setEscenarioActivoId(id || null)}
        seccionActiva={seccion}
        onCambiarSeccion={setSeccion}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {errorGlobal && (
          <div className="p-4 bg-red-50 border border-red-300 rounded-xl text-red-900 font-medium">
            {errorGlobal}
          </div>
        )}

        {seccion === "escenario" && (
          <EditorEscenario
            escenarios={escenarios}
            escenarioActivoId={escenarioActivoId}
            catalogo={catalogo}
            enLinea={estado?.en_linea ?? false}
            onSeleccionarEscenario={(id) => setEscenarioActivoId(id || null)}
            onRefrescarEscenarios={refrescarEscenarios}
            onRefrescarEstado={refrescarEstado}
            onRefrescarCatalogo={refrescarCatalogo}
          />
        )}

        {seccion === "catalogo" && (
          <EditorCatalogo
            catalogo={catalogo}
            onRefrescarCatalogo={refrescarCatalogo}
          />
        )}

        {seccion === "ejecutar" && (
          <SeccionEjecutar
            escenario={escenarioActivo}
            estadoApi={estado}
            onEjecucionLista={(execId) => {
              setEjecucionSeleccionadaId(execId);
              setSeccion("resultados");
            }}
          />
        )}

        {seccion === "resultados" && (
          <SeccionResultados
            escenarioActivoId={escenarioActivoId}
            ejecucionSeleccionadaId={ejecucionSeleccionadaId}
            catalogo={catalogo}
            estadoApi={estado}
          />
        )}
      </main>
    </div>
  );
}
