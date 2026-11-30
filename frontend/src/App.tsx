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
  const [catalogo, setCatalogo] = useState<ModeloPanel[]>([]);
  const [escenarios, setEscenarios] = useState<Escenario[]>([]);
  const [escenarioActivoId, setEscenarioActivoId] = useState<string | null>(null);
  const [ejecucionSeleccionadaId, setEjecucionSeleccionadaId] = useState<string | null>(null);
  const [errorGlobal, setErrorGlobal] = useState<string | null>(null);

  const refrescarEstado = useCallback(async () => {
    try {
      const est = await api.obtenerEstado();
      setEstado(est);
    } catch {
      setEstado({
        en_linea: false,
        version_datos: "Sin respuesta del servidor",
        fecha_ultima_descarga: null,
      });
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

  const encabezados: Record<SeccionNavegacion, { titulo: string; descripcion: string }> = {
    escenario: {
      titulo: "Configura tu escenario",
      descripcion: "Ubicación, terreno y demanda del proyecto.",
    },
    catalogo: {
      titulo: "Catálogo de paneles",
      descripcion: "Administra potencia, dimensiones y costo de los módulos.",
    },
    ejecutar: {
      titulo: "Ejecuta la optimización",
      descripcion: "Genera diseños que equilibran energía, costo y espacio.",
    },
    resultados: {
      titulo: "Explora los resultados",
      descripcion: "Compara alternativas y revisa su ubicación en el plano.",
    },
  };
  return (
    <div className="app-shell min-h-screen text-[#141414]">
      <BarraSuperior
        escenarios={escenarios}
        escenarioActivoId={escenarioActivoId}
        onSeleccionarEscenario={(id) => setEscenarioActivoId(id || null)}
        seccionActiva={seccion}
        onCambiarSeccion={setSeccion}
      />

      <main className="app-main min-w-0">
        <div className="page-heading mx-auto mb-7 w-full max-w-[1600px]">
          <div>
            <h2 className="page-title text-slate-950">
              {encabezados[seccion].titulo}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
              {encabezados[seccion].descripcion}
            </p>
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-[1600px] grid-cols-12 gap-5">
        {errorGlobal && (
          <div role="alert" className="col-span-12 rounded-xl border border-red-200 bg-red-50 p-4 font-medium text-red-900">
            {errorGlobal}
          </div>
        )}

        {seccion === "escenario" && (
          <div className="col-span-12"><EditorEscenario
            escenarios={escenarios}
            escenarioActivoId={escenarioActivoId}
            catalogo={catalogo}
            enLinea={estado?.en_linea ?? false}
            onSeleccionarEscenario={(id) => setEscenarioActivoId(id || null)}
            onRefrescarEscenarios={refrescarEscenarios}
            onRefrescarEstado={refrescarEstado}
            onRefrescarCatalogo={refrescarCatalogo}
          /></div>
        )}

        {seccion === "catalogo" && (
          <div className="col-span-12"><EditorCatalogo
            catalogo={catalogo}
            onRefrescarCatalogo={refrescarCatalogo}
          /></div>
        )}

        {seccion === "ejecutar" && (
          <div className="col-span-12"><SeccionEjecutar
            escenario={escenarioActivo}
            estadoApi={estado}
            onEjecucionLista={(execId) => {
              setEjecucionSeleccionadaId(execId);
              setSeccion("resultados");
            }}
          /></div>
        )}

        {seccion === "resultados" && (
          <div className="col-span-12"><SeccionResultados
            escenarioActivoId={escenarioActivoId}
            ejecucionSeleccionadaId={ejecucionSeleccionadaId}
            catalogo={catalogo}
            estadoApi={estado}
          /></div>
        )}
        </div>
      </main>
    </div>
  );
}
