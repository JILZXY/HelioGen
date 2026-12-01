import type {
  Ejecucion,
  Escenario,
  EstadoApi,
  MapaEscenario,
  ModeloPanel,
  RespuestaGenerarEscenarioIA,
  SolicitudGenerarEscenarioIA,
  UbicacionCandidata,
} from "../types";

async function solicitar<T>(url: string, init?: RequestInit): Promise<T> {
  const respuesta = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!respuesta.ok) {
    let mensaje = `Error HTTP ${respuesta.status}`;
    try {
      const cuerpo = (await respuesta.json()) as { detail?: unknown };
      if (typeof cuerpo.detail === "string") {
        mensaje = cuerpo.detail;
      } else if (cuerpo.detail !== undefined) {
        mensaje = JSON.stringify(cuerpo.detail);
      }
    } catch {
      // Conservar mensaje HTTP genérico si la respuesta no trae JSON
    }
    throw new Error(mensaje);
  }

  return (await respuesta.json()) as T;
}

export const api = {
  obtenerEstado: () => solicitar<EstadoApi>("/api/estado"),
  estadoGeneradorEscenarios: () =>
    solicitar<{ gemini_disponible: boolean; modelo: string; busqueda: string }>(
      "/api/configuracion/generador-escenarios"
    ),
  buscarUbicaciones: (consulta: string) =>
    solicitar<UbicacionCandidata[]>(`/api/ubicaciones/buscar?q=${encodeURIComponent(consulta)}`),
  generarEscenarioIA: (solicitud: SolicitudGenerarEscenarioIA) =>
    solicitar<RespuestaGenerarEscenarioIA>("/api/escenarios/generar-ia", {
      method: "POST",
      body: JSON.stringify(solicitud),
    }),

  listarCatalogo: () => solicitar<ModeloPanel[]>("/api/catalogo"),
  agregarModelo: (modelo: ModeloPanel, calcularPrecioRef = false) =>
    solicitar<ModeloPanel>(`/api/catalogo?calcular_precio_referencia=${calcularPrecioRef}`, {
      method: "POST",
      body: JSON.stringify(modelo),
    }),
  modificarModelo: (id: string, cambios: Partial<ModeloPanel>, calcularPrecioRef = false) =>
    solicitar<ModeloPanel>(
      `/api/catalogo/${encodeURIComponent(id)}?calcular_precio_referencia=${calcularPrecioRef}`,
      {
        method: "PUT",
        body: JSON.stringify(cambios),
      }
    ),
  eliminarModelo: (id: string) =>
    solicitar<{ eliminado: boolean; id: string }>(`/api/catalogo/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listarEscenarios: () => solicitar<Escenario[]>("/api/escenarios"),
  obtenerEscenario: (id: string) =>
    solicitar<Escenario>(`/api/escenarios/${encodeURIComponent(id)}`),
  crearEscenario: (escenario: Escenario) =>
    solicitar<Escenario>("/api/escenarios", {
      method: "POST",
      body: JSON.stringify(escenario),
    }),
  modificarEscenario: (id: string, cambios: Partial<Escenario>) =>
    solicitar<Escenario>(`/api/escenarios/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(cambios),
    }),
  eliminarEscenario: (id: string) =>
    solicitar<{ eliminado: boolean; id: string }>(`/api/escenarios/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  descargarSerie: (id: string, anio?: number | null) =>
    solicitar<{
      escenario_id: string;
      anio: number;
      fuente: string;
      fecha_descarga: string;
      total_horas: number;
    }>(`/api/escenarios/${encodeURIComponent(id)}/serie`, {
      method: "POST",
      body: JSON.stringify(anio ? { anio } : {}),
    }),

  obtenerMapa: (id: string, incluirCeldas = false) =>
    solicitar<MapaEscenario>(
      `/api/escenarios/${encodeURIComponent(id)}/mapa?incluir_celdas=${incluirCeldas}`
    ),

  guardarMapaZona: (id: string) =>
    solicitar<{
      escenario_id: string;
      fuente: string;
      fecha_descarga: string;
      zooms: number[];
      total_teselas: number;
    }>(`/api/escenarios/${encodeURIComponent(id)}/mapa/guardar`, {
      method: "POST",
    }),

  actualizarDatos: (
    id: string,
    opciones: {
      actualizar_serie?: boolean;
      actualizar_catalogo?: boolean;
      modelos_catalogo?: string[];
      anio?: number | null;
    }
  ) =>
    solicitar<{
      escenario_id: string;
      serie_actualizada: {
        anio: number;
        fuente: string;
        fecha_descarga: string;
        total_horas: number;
      } | null;
      modelos_actualizados: { id: string; fuente: string; fecha: string }[];
      modelos_conservados: { id: string; fuente: string; fecha: string }[];
    }>(`/api/escenarios/${encodeURIComponent(id)}/actualizar-datos`, {
      method: "POST",
      body: JSON.stringify(opciones),
    }),

  lanzarEjecucion: (id: string, opciones?: { modo?: string; semilla?: number }) =>
    solicitar<{ id: string; escenario_id: string; estado: string; modo: string }>(
      `/api/escenarios/${encodeURIComponent(id)}/ejecutar`,
      {
        method: "POST",
        body: JSON.stringify(opciones ?? {}),
      }
    ),

  obtenerEjecucion: (execId: string) =>
    solicitar<Ejecucion>(`/api/ejecuciones/${encodeURIComponent(execId)}`),

  listarEjecuciones: (escenarioId: string) =>
    solicitar<Ejecucion[]>(`/api/escenarios/${encodeURIComponent(escenarioId)}/ejecuciones`),
};
