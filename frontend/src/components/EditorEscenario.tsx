import React, { useEffect, useState } from "react";
import { api } from "../api/client";
import type {
  Escenario,
  MapaEscenario,
  ModeloPanel,
  Obstaculo,
  ReglaCosto,
  ZonaTerreno,
} from "../types";
import { MapaTerreno } from "./MapaTerreno";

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
  const [guardandoMapa, setGuardandoMapa] = useState(false);
  const [actualizandoDatos, setActualizandoDatos] = useState(false);
  const [incluirCatalogoActualizar, setIncluirCatalogoActualizar] = useState(false);
  const [confirmarEliminarId, setConfirmarEliminarId] = useState<string | null>(null);

  const cargarDetalleYMapa = async (id: string) => {
    setMensajeError(null);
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
        setMensajeOk(`Escenario '${idEsc}' creado y validado correctamente en disco.`);
        setEsNuevo(false);
        await onRefrescarEscenarios(idEsc);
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

  const guardarMapaDeZona = async () => {
    if (!escenarioActivoId) return;
    setMensajeOk(null);
    setMensajeError(null);
    setGuardandoMapa(true);
    try {
      const res = await api.guardarMapaZona(escenarioActivoId);
      setMensajeOk(
        `Mapa de esta zona guardado en disco (${res.total_teselas} teselas en zooms ${res.zooms.join(", ")}) — fuente: ${res.fuente} (${res.fecha_descarga}).`
      );
      await onRefrescarEscenarios(escenarioActivoId);
      await cargarDetalleYMapa(escenarioActivoId);
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "No se pudo guardar el mapa de la zona.");
    } finally {
      setGuardandoMapa(false);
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

  const sitio = borrador.sitio ?? crearPlantillaEscenario().sitio!;
  const demanda = borrador.perfil_demanda ?? crearPlantillaEscenario().perfil_demanda!;

  return (
    <div className="space-y-6">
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
            Nuevo escenario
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
                    <tr key={id} className={activo ? "bg-sky-50" : ""}>
                      <td className="py-2.5 pr-4 font-semibold text-slate-900">{id}</td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        {esc.sitio?.nombre || "Sin definir"}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        {esc.perfil_demanda?.D_dia_kWh_dia ?? "Sin definir"}
                      </td>
                      <td className="py-2.5 pr-4">
                        {esc.tiene_serie ? (
                          <span className="inline-block px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-medium">
                            Guardada ({esc.fecha_descarga_serie ?? "sin fecha"})
                          </span>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded bg-slate-200 text-slate-800">
                            Sin definir
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEsNuevo(false);
                            onSeleccionarEscenario(id);
                          }}
                          className="px-3 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded font-medium text-slate-800"
                        >
                          {activo ? "Editando" : "Abrir"}
                        </button>
                        {confirmarEliminarId === id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void confirmarEliminacion(id)}
                              className="px-3 py-1 bg-red-700 hover:bg-red-800 text-white rounded font-semibold"
                            >
                              Confirmar eliminación
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmarEliminarId(null)}
                              className="px-2.5 py-1 bg-slate-200 rounded text-slate-800"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmarEliminarId(id)}
                            className="px-3 py-1 bg-red-50 hover:bg-red-100 border border-red-300 text-red-800 rounded font-medium"
                          >
                            Eliminar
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

      {(esNuevo || escenarioActivoId) && (
        <form onSubmit={guardarEscenario} className="space-y-6">
          {/* 1. Identificación y parámetros del escenario */}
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

          {/* 3. Terreno y zonas */}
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
                    onClick={() => void guardarMapaDeZona()}
                    disabled={!enLinea || guardandoMapa}
                    className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {guardandoMapa ? "Guardando mapa..." : "Guardar mapa de esta zona"}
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
                    Sin conexión: descargar serie, guardar mapa (zoom 17–19) y actualizar datos requieren internet. Se usan los datos locales guardados (
                    {escenarios.find((s) => s.escenario.id === escenarioActivoId)?.tiene_serie
                      ? `serie ${escenarios.find((s) => s.escenario.id === escenarioActivoId)?.fecha_descarga_serie ?? "guardada"}`
                      : "sin serie aún"}
                    {" · "}
                    {mapa?.mapa_guardado?.disponible
                      ? `mapa OSM ${mapa.mapa_guardado.fecha_descarga ?? "guardado"}`
                      : "mapa vectorial local"}
                    ).
                  </p>
                )}
              </div>
            )}
          </div>
        </form>
      )}

      {/* Mapa del escenario guardado */}
      {!esNuevo && escenarioActivoId && (
        <MapaTerreno
          mapa={mapa}
          cargando={cargandoMapa}
          error={errorMapa}
          catalogo={catalogo}
        />
      )}
    </div>
  );
};
