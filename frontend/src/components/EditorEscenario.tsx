import React, { useEffect, useState } from "react";
import { Check, FolderOpen, Pencil, Plus, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import type {
  Escenario,
  MapaEscenario,
  ModeloPanel,
  Obstaculo,
  RespuestaGenerarEscenarioIA,
  ReglaCosto,
  ZonaTerreno,
} from "../types";
import { GeneradorEscenarioIA } from "./GeneradorEscenarioIA";
import { MapaTerreno } from "./MapaTerreno";

const PASOS_EDITOR = [
  { numero: 1, titulo: "Sitio", detalle: "Identificación y ubicación" },
  { numero: 2, titulo: "Terreno", detalle: "Zonas y obstáculos" },
  { numero: 3, titulo: "Demanda y costos", detalle: "Energía y fuentes de datos" },
];

interface EditorEscenarioProps {
  escenarios: Escenario[];
  escenarioActivoId: string | null;
  catalogo: ModeloPanel[];
  enLinea: boolean;
  onSeleccionarEscenario: (id: string) => void;
  onRefrescarEscenarios: (seleccionarId?: string) => Promise<void>;
  onRefrescarEstado: () => Promise<void>;
  onRefrescarCatalogo: () => Promise<void>;
}

function crearPlantillaEscenario(): Escenario {
  return {
    escenario: {
      id: "",
      sitio_id: "",
      anio: null,
      N_max: null,
      celda_m: 0.5,
      eta_fija: 0.85,
      separacion_filas_m: 0.5,
      pasillo_m: 0.8,
      moneda: "MXN",
      fecha_base: new Date().toISOString().slice(0, 10),
    },
    sitio: {
      id: "",
      nombre: "",
      latitud: null,
      longitud: null,
      lat0: null,
      lon0: null,
      zona_horaria: "",
      albedo: null,
      fuente: "",
      fecha: "",
    },
    zona_terreno: [],
    obstaculo: [],
    perfil_demanda: {
      id: "DEM-1",
      sitio_id: "",
      D_dia_kWh_dia: null,
      fuente: "",
      fecha: "",
    },
    regla_costo: [
      { id: "RC-SOP", concepto: "soporte", tarifa_MXN: null, unidad: "por panel", calidad: "estimado", fuente: "", fecha: "" },
      { id: "RC-MON", concepto: "montaje", tarifa_MXN: null, unidad: "por panel", calidad: "estimado", fuente: "", fecha: "" },
      { id: "RC-PREP", concepto: "preparacion_terreno", tarifa_MXN: null, unidad: "por m2", calidad: "estimado", fuente: "", fecha: "" },
      { id: "RC-FIJO", concepto: "costo_fijo", tarifa_MXN: null, unidad: "por proyecto", calidad: "estimado", fuente: "", fecha: "" },
    ],
  };
}

function formatearPoligono(pts?: number[][]): string {
  if (!pts || pts.length === 0) return "";
  return pts.map(([a, b]) => `${a}, ${b}`).join("; ");
}

function parsearPoligono(texto: string): number[][] {
  return texto
    .split(";")
    .map((par) => par.trim())
    .filter(Boolean)
    .map((par) => {
      const partes = par.split(",").map((n) => Number(n.trim()));
      if (partes.length !== 2 || Number.isNaN(partes[0]) || Number.isNaN(partes[1])) {
        throw new Error(`Coordenada inválida en polígono: "${par}". Usa formato "x, y; x, y".`);
      }
      return [partes[0], partes[1]];
    });
}

function parseNumNullable(valor: string): number | null {
  const limpio = valor.trim();
  if (!limpio) return null;
  const num = Number(limpio);
  return Number.isNaN(num) ? null : num;
}

export const EditorEscenario: React.FC<EditorEscenarioProps> = ({
  escenarios,
  escenarioActivoId,
  catalogo,
  enLinea,
  onSeleccionarEscenario,
  onRefrescarEscenarios,
  onRefrescarEstado,
  onRefrescarCatalogo,
}) => {
  const [esNuevo, setEsNuevo] = useState(false);
  const [generadoConIA, setGeneradoConIA] = useState(false);
  const [pasoEditor, setPasoEditor] = useState(1);
  const [borrador, setBorrador] = useState<Escenario>(crearPlantillaEscenario);
  const [poligonosTextoZonas, setPoligonosTextoZonas] = useState<string[]>([]);
  const [poligonosTextoObs, setPoligonosTextoObs] = useState<string[]>([]);
  const [usarLatLonZonas, setUsarLatLonZonas] = useState(false);

  const [mapa, setMapa] = useState<MapaEscenario | null>(null);
  const [cargandoMapa, setCargandoMapa] = useState(false);
  const [errorMapa, setErrorMapa] = useState<string | null>(null);

  const [mensajeOk, setMensajeOk] = useState<string | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [descargandoSerie, setDescargandoSerie] = useState(false);
  const [actualizandoDatos, setActualizandoDatos] = useState(false);
  const [incluirCatalogoActualizar, setIncluirCatalogoActualizar] = useState(false);
  const [confirmarEliminarId, setConfirmarEliminarId] = useState<string | null>(null);
  const [renombrandoId, setRenombrandoId] = useState<string | null>(null);
  const [nombreEditado, setNombreEditado] = useState("");
  const [guardandoNombre, setGuardandoNombre] = useState(false);

  const cargarDetalleYMapa = async (id: string) => {
    setMensajeError(null);
    setPasoEditor(1);
    setCargandoMapa(true);
    setErrorMapa(null);
    try {
      const esc = await api.obtenerEscenario(id);
      setEsNuevo(false);
      setBorrador(esc);
      const zonas = esc.zona_terreno ?? [];
      setUsarLatLonZonas(zonas.some((z) => Boolean(z.poligono_latlon?.length)));
      setPoligonosTextoZonas(
        zonas.map((z) => formatearPoligono(z.poligono_local ?? z.poligono_latlon))
      );
      setPoligonosTextoObs(
        (esc.obstaculo ?? []).map((o) => formatearPoligono(o.poligono_local ?? o.poligono_latlon))
      );
      const m = await api.obtenerMapa(id, false);
      setMapa(m);
    } catch (err) {
      setErrorMapa(err instanceof Error ? err.message : "Error al cargar el mapa.");
    } finally {
      setCargandoMapa(false);
    }
  };

  useEffect(() => {
    if (escenarioActivoId && !esNuevo) {
      void cargarDetalleYMapa(escenarioActivoId);
    } else if (!escenarioActivoId && !esNuevo) {
      setMapa(null);
    }
  }, [escenarioActivoId, esNuevo]);

  const iniciarNuevoEscenario = () => {
    setEsNuevo(true);
    setGeneradoConIA(false);
    setPasoEditor(1);
    setMensajeOk(null);
    setMensajeError(null);
    setConfirmarEliminarId(null);
    setMapa(null);
    setErrorMapa(null);
    const plantilla = crearPlantillaEscenario();
    setBorrador(plantilla);
    setPoligonosTextoZonas([]);
    setPoligonosTextoObs([]);
  };

  const guardarEscenario = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensajeOk(null);
    setMensajeError(null);

    try {
      const idEsc = borrador.escenario.id.trim();
      if (!idEsc) {
        throw new Error("Falta definir el identificador del escenario.");
      }
      const sitioId = (borrador.sitio?.id || borrador.escenario.sitio_id || `SITIO-${idEsc}`).trim();

      const zonasPreparadas: ZonaTerreno[] = (borrador.zona_terreno ?? []).map((z, idx) => {
        const pts = parsearPoligono(poligonosTextoZonas[idx] ?? "");
        if (pts.length < 3) {
          throw new Error(`La zona '${z.id || idx + 1}' debe tener al menos 3 vértices.`);
        }
        const copia: ZonaTerreno = { ...z, sitio_id: sitioId };
        if (usarLatLonZonas) {
          copia.poligono_latlon = pts;
          delete copia.poligono_local;
        } else {
          copia.poligono_local = pts;
          delete copia.poligono_latlon;
        }
        return copia;
      });

      const obsPreparados: Obstaculo[] = (borrador.obstaculo ?? []).map((o, idx) => {
        const pts = parsearPoligono(poligonosTextoObs[idx] ?? "");
        if (pts.length < 3) {
          throw new Error(`El obstáculo '${o.id || idx + 1}' debe tener al menos 3 vértices.`);
        }
        const copia: Obstaculo = {
          ...o,
          sitio_id: sitioId,
          clase: o.protegido ? "prohibida" : o.clase ?? "prohibida",
        };
        if (usarLatLonZonas) {
          copia.poligono_latlon = pts;
          delete copia.poligono_local;
        } else {
          copia.poligono_local = pts;
          delete copia.poligono_latlon;
        }
        return copia;
      });

      const carga: Escenario = {
        ...borrador,
        escenario: { ...borrador.escenario, id: idEsc, sitio_id: sitioId },
        sitio: borrador.sitio ? { ...borrador.sitio, id: sitioId } : null,
        perfil_demanda: borrador.perfil_demanda
          ? { ...borrador.perfil_demanda, sitio_id: sitioId }
          : null,
        zona_terreno: zonasPreparadas,
        obstaculo: obsPreparados,
      };

      setGuardando(true);
      if (esNuevo) {
        await api.crearEscenario(carga);
        const seGeneroConIA = generadoConIA;
        setEsNuevo(false);
        setGeneradoConIA(false);
        let mensaje = `Escenario '${idEsc}' creado y validado correctamente en disco.`;
        if (seGeneroConIA && enLinea) {
          try {
            const serie = await api.descargarSerie(idEsc, carga.escenario.anio);
            mensaje += ` Serie NASA POWER ${serie.anio} guardada (${serie.total_horas} horas).`;
          } catch (err) {
            setMensajeError(
              `El escenario quedó guardado, pero no se pudo descargar NASA POWER: ${err instanceof Error ? err.message : "error de conexión"}`
            );
          }
        } else if (seGeneroConIA) {
          mensaje += " La serie NASA POWER se descargará cuando haya conexión.";
        }
        setMensajeOk(mensaje);
        await onRefrescarEscenarios(idEsc);
        if (seGeneroConIA) await onRefrescarEstado();
      } else {
        await api.modificarEscenario(idEsc, carga);
        setMensajeOk(`Escenario '${idEsc}' actualizado correctamente.`);
        await onRefrescarEscenarios(idEsc);
        await cargarDetalleYMapa(idEsc);
      }
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "No se pudo guardar el escenario.");
    } finally {
      setGuardando(false);
    }
  };

  const descargarSerie = async () => {
    if (!escenarioActivoId) return;
    setMensajeOk(null);
    setMensajeError(null);
    setDescargandoSerie(true);
    try {
      const res = await api.descargarSerie(escenarioActivoId, borrador.escenario.anio);
      setMensajeOk(
        `Serie descargada (${res.total_horas} horas, año ${res.anio}) — fuente: ${res.fuente} (${res.fecha_descarga}).`
      );
      await onRefrescarEscenarios(escenarioActivoId);
      await onRefrescarEstado();
      await cargarDetalleYMapa(escenarioActivoId);
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "Error al descargar la serie meteorológica.");
    } finally {
      setDescargandoSerie(false);
    }
  };

  const actualizarDatosEscenario = async () => {
    if (!escenarioActivoId) return;
    setMensajeOk(null);
    setMensajeError(null);
    setActualizandoDatos(true);
    try {
      const res = await api.actualizarDatos(escenarioActivoId, {
        actualizar_serie: true,
        actualizar_catalogo: incluirCatalogoActualizar,
        anio: borrador.escenario.anio,
      });
      const partes: string[] = [];
      if (res.serie_actualizada) {
        partes.push(
          `serie ${res.serie_actualizada.anio} (${res.serie_actualizada.fecha_descarga})`
        );
      }
      if (res.modelos_actualizados.length > 0) {
        partes.push(`${res.modelos_actualizados.length} fichas del catálogo actualizadas`);
      }
      setMensajeOk(`Datos actualizados correctamente: ${partes.join(" y ")}.`);
      await onRefrescarEscenarios(escenarioActivoId);
      await onRefrescarEstado();
      if (incluirCatalogoActualizar) {
        await onRefrescarCatalogo();
      }
      await cargarDetalleYMapa(escenarioActivoId);
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "Error al actualizar los datos.");
    } finally {
      setActualizandoDatos(false);
    }
  };

  const confirmarEliminacion = async (id: string) => {
    setMensajeOk(null);
    setMensajeError(null);
    try {
      await api.eliminarEscenario(id);
      setConfirmarEliminarId(null);
      setMensajeOk(`Escenario '${id}' eliminado.`);
      setMapa(null);
      await onRefrescarEscenarios("");
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "Error al eliminar el escenario.");
    }
  };

  const iniciarRenombrado = (esc: Escenario) => {
    setRenombrandoId(esc.escenario.id);
    setNombreEditado(esc.escenario.nombre?.trim() || esc.sitio?.nombre || esc.escenario.id);
  };

  const guardarNombreEscenario = async (esc: Escenario) => {
    const nombre = nombreEditado.trim();
    if (!nombre) {
      setMensajeError("Escribe un nombre para el escenario.");
      return;
    }
    if (nombre.length > 100) {
      setMensajeError("El nombre no puede superar 100 caracteres.");
      return;
    }

    setGuardandoNombre(true);
    setMensajeError(null);
    setMensajeOk(null);
    try {
      await api.modificarEscenario(esc.escenario.id, {
        escenario: { ...esc.escenario, nombre },
      });
      if (escenarioActivoId === esc.escenario.id) {
        setBorrador((actual) => ({
          ...actual,
          escenario: { ...actual.escenario, nombre },
        }));
      }
      setRenombrandoId(null);
      setMensajeOk(`Nombre del escenario actualizado a «${nombre}».`);
      await onRefrescarEscenarios(escenarioActivoId ?? undefined);
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "No se pudo renombrar el escenario.");
    } finally {
      setGuardandoNombre(false);
    }
  };

  const agregarZona = () => {
    const nueva: ZonaTerreno = {
      id: `Z-${(borrador.zona_terreno?.length ?? 0) + 1}`,
      clase: "permitida",
      tarifa_preparacion_MXN_m2: null,
      fuente: "",
      fecha: "",
    };
    setBorrador({ ...borrador, zona_terreno: [...(borrador.zona_terreno ?? []), nueva] });
    setPoligonosTextoZonas([...poligonosTextoZonas, ""]);
  };

  const quitarZona = (idx: number) => {
    setBorrador({
      ...borrador,
      zona_terreno: (borrador.zona_terreno ?? []).filter((_, i) => i !== idx),
    });
    setPoligonosTextoZonas(poligonosTextoZonas.filter((_, i) => i !== idx));
  };

  const agregarObstaculo = () => {
    const nuevo: Obstaculo = {
      id: `OBS-${(borrador.obstaculo?.length ?? 0) + 1}`,
      tipo: "",
      altura_m: 0,
      protegido: true,
      clase: "prohibida",
      fuente: "",
      fecha: "",
    };
    setBorrador({ ...borrador, obstaculo: [...(borrador.obstaculo ?? []), nuevo] });
    setPoligonosTextoObs([...poligonosTextoObs, ""]);
  };

  const quitarObstaculo = (idx: number) => {
    setBorrador({
      ...borrador,
      obstaculo: (borrador.obstaculo ?? []).filter((_, i) => i !== idx),
    });
    setPoligonosTextoObs(poligonosTextoObs.filter((_, i) => i !== idx));
  };

  const agregarReglaCosto = () => {
    const nueva: ReglaCosto = {
      id: `RC-${(borrador.regla_costo?.length ?? 0) + 1}`,
      concepto: "",
      tarifa_MXN: null,
      unidad: "",
      calidad: "estimado",
      fuente: "",
      fecha: "",
    };
    setBorrador({ ...borrador, regla_costo: [...(borrador.regla_costo ?? []), nueva] });
  };

  const cargarBorradorGenerado = (respuesta: RespuestaGenerarEscenarioIA) => {
    const escenario = respuesta.escenario;
    const zonas = escenario.zona_terreno ?? [];
    const obstaculos = escenario.obstaculo ?? [];
    setEsNuevo(true);
    setGeneradoConIA(true);
    setPasoEditor(1);
    setMapa(null);
    setErrorMapa(null);
    setUsarLatLonZonas(true);
    setBorrador(escenario);
    setPoligonosTextoZonas(zonas.map((zona) => formatearPoligono(zona.poligono_latlon)));
    setPoligonosTextoObs(obstaculos.map((obstaculo) => formatearPoligono(obstaculo.poligono_latlon)));
    setMensajeError(null);
    setMensajeOk(`Borrador generado con ${respuesta.modelo}. Revísalo y ajusta el área, los obstáculos, la demanda y los costos antes de guardarlo.`);
  };

  const sitio = borrador.sitio ?? crearPlantillaEscenario().sitio!;
  const demanda = borrador.perfil_demanda ?? crearPlantillaEscenario().perfil_demanda!;
  const escenarioActivo = escenarios.find((esc) => esc.escenario.id === escenarioActivoId);

  return (
    <div className="space-y-6">
      <GeneradorEscenarioIA onEscenarioGenerado={cargarBorradorGenerado} />

      {/* Tarjeta de escenarios guardados */}
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Escenarios locales</h2>
            <p className="text-sm text-slate-600">
              Cada escenario se almacena en disco con sus fuentes, fechas y serie meteorológica.
            </p>
          </div>
          <button
            type="button"
            onClick={iniciarNuevoEscenario}
            className="px-4 py-2.5 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg"
          >
            <Plus size={16} className="mr-1.5 inline" />Nuevo escenario
          </button>
        </div>

        {escenarios.length === 0 ? (
          <p className="text-slate-600 text-base">
            No hay escenarios guardados aún. Crea uno nuevo con datos reales del sitio.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-300 text-slate-700">
                  <th className="py-2 pr-4 font-semibold">Escenario</th>
                  <th className="py-2 pr-4 font-semibold">Sitio</th>
                  <th className="py-2 pr-4 font-semibold">Demanda (kWh/día)</th>
                  <th className="py-2 pr-4 font-semibold">Serie NASA POWER</th>
                  <th className="py-2 font-semibold text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {escenarios.map((esc) => {
                  const id = esc.escenario.id;
                  const activo = !esNuevo && escenarioActivoId === id;
                  return (
                    <tr key={id} className={activo ? "bg-[#f0f6fa]" : ""}>
                      <td className="py-2.5 pr-4">
                        {renombrandoId === id ? (
                          <input
                            autoFocus
                            aria-label={`Nuevo nombre para ${id}`}
                            maxLength={100}
                            value={nombreEditado}
                            onChange={(event) => setNombreEditado(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void guardarNombreEscenario(esc);
                              } else if (event.key === "Escape") {
                                setRenombrandoId(null);
                              }
                            }}
                            className="w-full min-w-40"
                          />
                        ) : (
                          <>
                            <div className="font-semibold text-slate-900">
                              {esc.escenario.nombre?.trim() || esc.sitio?.nombre || id}
                            </div>
                            <div className="text-xs text-slate-500">{id}</div>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        {esc.sitio?.nombre || "Sin definir"}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        {esc.perfil_demanda?.D_dia_kWh_dia ?? "Sin definir"}
                      </td>
                      <td className="py-2.5 pr-4">
                        {esc.tiene_serie ? (
                          <span className="inline-block rounded bg-[#e8f0f5] px-2.5 py-0.5 font-medium text-[#315b75]">
                            Guardada ({esc.fecha_descarga_serie ?? "sin fecha"})
                          </span>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded bg-slate-200 text-slate-800">
                            Sin definir
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        {renombrandoId === id ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Guardar nombre del escenario ${id}`}
                              title="Guardar nombre"
                              disabled={guardandoNombre}
                              onClick={() => void guardarNombreEscenario(esc)}
                              className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-[#10243a] hover:bg-slate-100 disabled:opacity-50"
                            >
                              <Check size={17} />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancelar cambio de nombre"
                              title="Cancelar"
                              disabled={guardandoNombre}
                              onClick={() => setRenombrandoId(null)}
                              className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <X size={17} />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Cambiar nombre del escenario ${id}`}
                            title="Cambiar nombre"
                            onClick={() => iniciarRenombrado(esc)}
                            className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-[#10243a]"
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={activo ? "Escenario activo" : `Abrir escenario ${id}`}
                          title={activo ? "Escenario activo" : "Abrir escenario"}
                          onClick={() => {
                            setEsNuevo(false);
                            onSeleccionarEscenario(id);
                          }}
                          className={`inline-grid h-9 w-9 place-items-center rounded-lg border transition ${activo ? "border-slate-200 bg-slate-100 text-[#10243a]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-[#10243a]"}`}
                        >
                          {activo ? <Check size={17} /> : <FolderOpen size={17} />}
                        </button>
                        {confirmarEliminarId === id ? (
                          <>
                            <button
                              type="button"
                              aria-label="Confirmar eliminación"
                              title="Confirmar eliminación"
                              onClick={() => void confirmarEliminacion(id)}
                              className="inline-grid h-9 w-9 place-items-center rounded-lg bg-red-700 text-white hover:bg-red-800"
                            >
                              <Check size={17} />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancelar eliminación"
                              title="Cancelar"
                              onClick={() => setConfirmarEliminarId(null)}
                              className="inline-grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                            >
                              <X size={17} />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Eliminar escenario ${id}`}
                            title="Eliminar escenario"
                            onClick={() => setConfirmarEliminarId(id)}
                            className="inline-grid h-9 w-9 place-items-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {mensajeOk && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 font-medium">
          {mensajeOk}
        </div>
      )}
      {mensajeError && (
        <div className="p-4 bg-red-50 border border-red-300 rounded-xl text-red-900 font-medium">
          {mensajeError}
        </div>
      )}

      {!esNuevo && escenarioActivoId && (
        <MapaTerreno
          mapa={mapa}
          cargando={cargandoMapa}
          error={errorMapa}
          catalogo={catalogo}
          titulo="Vista del terreno y sus restricciones"
        />
      )}

      {(esNuevo || escenarioActivoId) && (
        <form onSubmit={guardarEscenario} className="space-y-6">
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#315e7b]">
                  Configuración guiada
                </p>
                <h3 className="mt-1 text-lg font-bold text-slate-950">
                  Paso {pasoEditor} de {PASOS_EDITOR.length}: {PASOS_EDITOR[pasoEditor - 1].titulo}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!esNuevo && (
                  <span
                    className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      escenarioActivo?.tiene_serie
                        ? "bg-[#e8f0f5] text-[#315b75]"
                        : "bg-amber-50 text-amber-900"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${escenarioActivo?.tiene_serie ? "bg-[#5d849d]" : "bg-amber-500"}`} />
                    {escenarioActivo?.tiene_serie
                      ? "Serie meteorológica lista"
                      : "Falta la serie meteorológica"}
                  </span>
                )}
              </div>
            </div>
            <div className="grid gap-2 md:grid-cols-3">
              {PASOS_EDITOR.map((paso) => {
                const activa = pasoEditor === paso.numero;
                const anterior = pasoEditor > paso.numero;
                return (
                  <button
                    key={paso.numero}
                    type="button"
                    onClick={() => setPasoEditor(paso.numero)}
                    aria-current={activa ? "step" : undefined}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                      activa
                        ? "border-[#0D21A1] bg-[#E8EBF4] ring-2 ring-[#E8EBF4]"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-bold ${
                        activa
                          ? "bg-[#0D21A1] text-white"
                          : anterior
                          ? "bg-slate-200 text-slate-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {`0${paso.numero}`}
                    </span>
                    <span>
                      <span className={`block text-sm font-bold ${activa ? "text-[#173f5a]" : "text-slate-800"}`}>
                        {paso.titulo}
                      </span>
                      <span className="block text-xs text-slate-500">{paso.detalle}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#4c86ad] transition-all"
                style={{ width: `${(pasoEditor / PASOS_EDITOR.length) * 100}%` }}
              />
            </div>
          </section>

          {/* 1. Identificación y parámetros del escenario */}
          {pasoEditor === 1 && (
            <div className="space-y-6">
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              1. {esNuevo ? "Nuevo escenario" : `Parámetros del escenario (${borrador.escenario.id})`}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  ID del escenario
                </label>
                <input
                  type="text"
                  disabled={!esNuevo}
                  placeholder="Sin definir"
                  value={borrador.escenario.id}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      escenario: { ...borrador.escenario, id: e.target.value },
                    })
                  }
                  className="w-full disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Año meteorológico de referencia
                </label>
                <input
                  type="number"
                  placeholder="Sin definir"
                  value={borrador.escenario.anio ?? ""}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      escenario: { ...borrador.escenario, anio: parseNumNullable(e.target.value) },
                    })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Celda de cuadrícula (m)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={borrador.escenario.celda_m}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      escenario: { ...borrador.escenario, celda_m: Number(e.target.value) },
                    })
                  }
                  className="w-full"
                />
              </div>
            </div>
          </section>

          {/* 2. Sitio y coordenadas */}
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <h3 className="text-lg font-bold text-slate-900">2. Sitio y coordenadas (WGS84)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Nombre de la clínica / sitio
                </label>
                <input
                  type="text"
                  placeholder="Sin definir"
                  value={sitio.nombre}
                  onChange={(e) =>
                    setBorrador({ ...borrador, sitio: { ...sitio, nombre: e.target.value } })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Zona horaria (IANA)
                </label>
                <input
                  type="text"
                  placeholder="Sin definir"
                  value={sitio.zona_horaria}
                  onChange={(e) =>
                    setBorrador({ ...borrador, sitio: { ...sitio, zona_horaria: e.target.value } })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Latitud (°)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Sin definir"
                  value={sitio.latitud ?? ""}
                  onChange={(e) => {
                    const val = parseNumNullable(e.target.value);
                    setBorrador({
                      ...borrador,
                      sitio: { ...sitio, latitud: val, lat0: sitio.lat0 ?? val },
                    });
                  }}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Longitud (°)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Sin definir"
                  value={sitio.longitud ?? ""}
                  onChange={(e) => {
                    const val = parseNumNullable(e.target.value);
                    setBorrador({
                      ...borrador,
                      sitio: { ...sitio, longitud: val, lon0: sitio.lon0 ?? val },
                    });
                  }}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Albedo del suelo (adimensional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Sin definir"
                  value={sitio.albedo ?? ""}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      sitio: { ...sitio, albedo: parseNumNullable(e.target.value) },
                    })
                  }
                  className="w-full"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Fuente del sitio
                  </label>
                  <input
                    type="text"
                    placeholder="Sin definir"
                    value={sitio.fuente}
                    onChange={(e) =>
                      setBorrador({ ...borrador, sitio: { ...sitio, fuente: e.target.value } })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Fecha del dato
                  </label>
                  <input
                    type="date"
                    value={sitio.fecha}
                    onChange={(e) =>
                      setBorrador({ ...borrador, sitio: { ...sitio, fecha: e.target.value } })
                    }
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          </section>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setPasoEditor(2)}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-sky-800"
                >
                  Continuar a terreno <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          )}

          {/* 3. Terreno y zonas */}
          {pasoEditor === 2 && (
            <div className="space-y-6">
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900">3. Terreno y zonas</h3>
                <p className="text-sm text-slate-600">
                  Polígonos en formato <code className="bg-slate-100 px-1 rounded">x, y; x, y; ...</code>{" "}
                  ({usarLatLonZonas ? "lat, lon" : "metros locales"}).
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-sm flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={usarLatLonZonas}
                    onChange={(e) => setUsarLatLonZonas(e.target.checked)}
                    className="h-4 w-4 accent-sky-700"
                  />
                  Usar lat/lon WGS84
                </label>
                <button
                  type="button"
                  onClick={agregarZona}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg text-sm font-semibold"
                >
                  + Añadir zona
                </button>
              </div>
            </div>

            {(borrador.zona_terreno ?? []).length === 0 ? (
              <p className="text-slate-600 text-sm">Sin definir — añade al menos una zona del predio.</p>
            ) : (
              <div className="space-y-4">
                {borrador.zona_terreno.map((z, idx) => (
                  <div key={`${z.id}-${idx}`} className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">ID zona</label>
                        <input
                          type="text"
                          value={z.id}
                          onChange={(e) => {
                            const copia = [...borrador.zona_terreno];
                            copia[idx] = { ...z, id: e.target.value };
                            setBorrador({ ...borrador, zona_terreno: copia });
                          }}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Clase</label>
                        <select
                          value={z.clase}
                          onChange={(e) => {
                            const copia = [...borrador.zona_terreno];
                            copia[idx] = {
                              ...z,
                              clase: e.target.value as ZonaTerreno["clase"],
                            };
                            setBorrador({ ...borrador, zona_terreno: copia });
                          }}
                          className="w-full"
                        >
                          <option value="permitida">permitida</option>
                          <option value="condicionada">condicionada</option>
                          <option value="prohibida">prohibida</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tarifa preparación (MXN/m²)
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="Sin definir"
                          value={z.tarifa_preparacion_MXN_m2 ?? ""}
                          onChange={(e) => {
                            const copia = [...borrador.zona_terreno];
                            copia[idx] = {
                              ...z,
                              tarifa_preparacion_MXN_m2: parseNumNullable(e.target.value),
                            };
                            setBorrador({ ...borrador, zona_terreno: copia });
                          }}
                          className="w-full"
                        />
                      </div>
                      <div className="flex items-end justify-end">
                        <button
                          type="button"
                          onClick={() => quitarZona(idx)}
                          className="px-3 py-2 text-sm text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg font-medium"
                        >
                          Quitar zona
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Polígono ({usarLatLonZonas ? "lat, lon; ..." : "x_m, y_m; ..."})
                        </label>
                        <input
                          type="text"
                          placeholder="Sin definir (ej: -5, -5; 5, -5; 5, 5; -5, 5)"
                          value={poligonosTextoZonas[idx] ?? ""}
                          onChange={(e) => {
                            const copia = [...poligonosTextoZonas];
                            copia[idx] = e.target.value;
                            setPoligonosTextoZonas(copia);
                          }}
                          className="w-full font-mono text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Fuente</label>
                          <input
                            type="text"
                            placeholder="Sin definir"
                            value={z.fuente}
                            onChange={(e) => {
                              const copia = [...borrador.zona_terreno];
                              copia[idx] = { ...z, fuente: e.target.value };
                              setBorrador({ ...borrador, zona_terreno: copia });
                            }}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha</label>
                          <input
                            type="date"
                            value={z.fecha}
                            onChange={(e) => {
                              const copia = [...borrador.zona_terreno];
                              copia[idx] = { ...z, fecha: e.target.value };
                              setBorrador({ ...borrador, zona_terreno: copia });
                            }}
                            className="w-full"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4. Obstáculos */}
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">4. Obstáculos y elementos protegidos</h3>
              <button
                type="button"
                onClick={agregarObstaculo}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg text-sm font-semibold"
              >
                + Añadir obstáculo
              </button>
            </div>

            {(borrador.obstaculo ?? []).length === 0 ? (
              <p className="text-slate-600 text-sm">No hay obstáculos registrados en este escenario.</p>
            ) : (
              <div className="space-y-4">
                {borrador.obstaculo.map((o, idx) => (
                  <div key={`${o.id}-${idx}`} className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">ID obstáculo</label>
                        <input
                          type="text"
                          value={o.id}
                          onChange={(e) => {
                            const copia = [...borrador.obstaculo];
                            copia[idx] = { ...o, id: e.target.value };
                            setBorrador({ ...borrador, obstaculo: copia });
                          }}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo</label>
                        <input
                          type="text"
                          placeholder="Sin definir"
                          value={o.tipo}
                          onChange={(e) => {
                            const copia = [...borrador.obstaculo];
                            copia[idx] = { ...o, tipo: e.target.value };
                            setBorrador({ ...borrador, obstaculo: copia });
                          }}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Altura (m)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={o.altura_m}
                          onChange={(e) => {
                            const copia = [...borrador.obstaculo];
                            copia[idx] = { ...o, altura_m: Number(e.target.value) };
                            setBorrador({ ...borrador, obstaculo: copia });
                          }}
                          className="w-full"
                        />
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 pb-2">
                          <input
                            type="checkbox"
                            checked={o.protegido}
                            onChange={(e) => {
                              const copia = [...borrador.obstaculo];
                              copia[idx] = {
                                ...o,
                                protegido: e.target.checked,
                                clase: e.target.checked ? "prohibida" : o.clase,
                              };
                              setBorrador({ ...borrador, obstaculo: copia });
                            }}
                            className="h-4 w-4 accent-sky-700"
                          />
                          Protegido
                        </label>
                        <button
                          type="button"
                          onClick={() => quitarObstaculo(idx)}
                          className="px-3 py-2 text-sm text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg font-medium"
                        >
                          Quitar obstáculo
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Polígono ({usarLatLonZonas ? "lat, lon; ..." : "x_m, y_m; ..."})
                        </label>
                        <input
                          type="text"
                          placeholder="Sin definir"
                          value={poligonosTextoObs[idx] ?? ""}
                          onChange={(e) => {
                            const copia = [...poligonosTextoObs];
                            copia[idx] = e.target.value;
                            setPoligonosTextoObs(copia);
                          }}
                          className="w-full font-mono text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Fuente</label>
                          <input
                            type="text"
                            placeholder="Sin definir"
                            value={o.fuente}
                            onChange={(e) => {
                              const copia = [...borrador.obstaculo];
                              copia[idx] = { ...o, fuente: e.target.value };
                              setBorrador({ ...borrador, obstaculo: copia });
                            }}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha</label>
                          <input
                            type="date"
                            value={o.fecha}
                            onChange={(e) => {
                              const copia = [...borrador.obstaculo];
                              copia[idx] = { ...o, fecha: e.target.value };
                              setBorrador({ ...borrador, obstaculo: copia });
                            }}
                            className="w-full"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 5. Demanda eléctrica */}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setPasoEditor(1)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  ← Volver a sitio
                </button>
                <button
                  type="button"
                  onClick={() => setPasoEditor(3)}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-sky-800"
                >
                  Continuar a demanda y costos <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          )}

          {pasoEditor === 3 && (
            <div className="space-y-6">
              <button
                type="button"
                onClick={() => setPasoEditor(2)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                ← Volver a terreno y obstáculos
              </button>
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <h3 className="text-lg font-bold text-slate-900">5. Perfil de demanda (constante diaria)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Demanda diaria D_día (kWh/día)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Sin definir"
                  value={demanda.D_dia_kWh_dia ?? ""}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      perfil_demanda: {
                        ...demanda,
                        D_dia_kWh_dia: parseNumNullable(e.target.value),
                      },
                    })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Fuente de la demanda
                </label>
                <input
                  type="text"
                  placeholder="Sin definir"
                  value={demanda.fuente}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      perfil_demanda: { ...demanda, fuente: e.target.value },
                    })
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Fecha de estimación
                </label>
                <input
                  type="date"
                  value={demanda.fecha}
                  onChange={(e) =>
                    setBorrador({
                      ...borrador,
                      perfil_demanda: { ...demanda, fecha: e.target.value },
                    })
                  }
                  className="w-full"
                />
              </div>
            </div>
          </section>

          {/* 6. Reglas de costo */}
          <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">6. Reglas de costo (MXN)</h3>
              <button
                type="button"
                onClick={agregarReglaCosto}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg text-sm font-semibold"
              >
                + Añadir regla
              </button>
            </div>
            <div className="space-y-3">
              {(borrador.regla_costo ?? []).map((r, idx) => (
                <div key={`${r.id}-${idx}`} className="grid grid-cols-1 sm:grid-cols-6 gap-3 border border-slate-200 rounded-lg p-3 bg-slate-50">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Concepto</label>
                    <input
                      type="text"
                      placeholder="Sin definir"
                      value={r.concepto}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, concepto: e.target.value };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tarifa (MXN)</label>
                    <input
                      type="number"
                      step="any"
                      placeholder="Sin definir"
                      value={r.tarifa_MXN ?? ""}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, tarifa_MXN: parseNumNullable(e.target.value) };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Unidad</label>
                    <input
                      type="text"
                      placeholder="Sin definir"
                      value={r.unidad}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, unidad: e.target.value };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Calidad</label>
                    <select
                      value={r.calidad}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, calidad: e.target.value as ReglaCosto["calidad"] };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    >
                      <option value="estimado">estimado</option>
                      <option value="medido">medido</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fuente</label>
                    <input
                      type="text"
                      placeholder="Sin definir"
                      value={r.fuente}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, fuente: e.target.value };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha</label>
                    <input
                      type="date"
                      value={r.fecha}
                      onChange={(e) => {
                        const copia = [...borrador.regla_costo];
                        copia[idx] = { ...r, fecha: e.target.value };
                        setBorrador({ ...borrador, regla_costo: copia });
                      }}
                      className="w-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="bg-white border border-slate-300 rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={guardando}
                className="px-6 py-2.5 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg disabled:opacity-60"
              >
                {guardando ? "Guardando..." : esNuevo ? "Crear escenario" : "Guardar cambios del escenario"}
              </button>

              {!esNuevo && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void descargarSerie()}
                    disabled={!enLinea || descargandoSerie}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {descargandoSerie ? "Descargando serie..." : "Descargar serie de NASA POWER"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void actualizarDatosEscenario()}
                    disabled={!enLinea || actualizandoDatos}
                    className="px-4 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {actualizandoDatos ? "Actualizando..." : "Actualizar datos"}
                  </button>
                </div>
              )}
            </div>

            {!esNuevo && (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-slate-200 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={incluirCatalogoActualizar}
                    disabled={!enLinea}
                    onChange={(e) => setIncluirCatalogoActualizar(e.target.checked)}
                    className="h-4 w-4 accent-sky-700"
                  />
                  Al pulsar «Actualizar datos», incluir actualización de fecha del catálogo de paneles
                </label>

                {!enLinea && (
                  <p className="text-amber-900 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded font-medium">
                    Sin conexión: descargar la serie y actualizar datos requieren internet. La geometría del escenario sigue disponible en el mapa (
                    {escenarios.find((s) => s.escenario.id === escenarioActivoId)?.tiene_serie
                      ? `serie ${escenarios.find((s) => s.escenario.id === escenarioActivoId)?.fecha_descarga_serie ?? "guardada"}`
                      : "sin serie aún"}
                    ).
                  </p>
                )}
              </div>
            )}
          </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
