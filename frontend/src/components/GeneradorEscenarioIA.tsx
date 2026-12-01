import React, { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import { AlertTriangle, Loader2, MapPin, Search, Sparkles } from "lucide-react";
import { api } from "../api/client";
import type { RespuestaGenerarEscenarioIA, UbicacionCandidata } from "../types";
import "leaflet/dist/leaflet.css";

interface GeneradorEscenarioIAProps {
  onEscenarioGenerado: (respuesta: RespuestaGenerarEscenarioIA) => void;
}

function MapaUbicacion({
  ubicacion,
  largoM,
  anchoM,
}: {
  ubicacion: UbicacionCandidata;
  largoM: number;
  anchoM: number;
}) {
  const contenedor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, { zoomControl: false, scrollWheelZoom: false }).setView(
      [ubicacion.latitud, ubicacion.longitud],
      18
    );
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(mapa);
    L.control.zoom({ position: "bottomright" }).addTo(mapa);
    L.circleMarker([ubicacion.latitud, ubicacion.longitud], {
      radius: 7,
      color: "#ffffff",
      weight: 2,
      fillColor: "#0D21A1",
      fillOpacity: 1,
    }).addTo(mapa);

    let limites: L.LatLngBounds | null = null;
    if (ubicacion.poligono_latlon && ubicacion.poligono_latlon.length >= 4) {
      const poligono = L.polygon(ubicacion.poligono_latlon as L.LatLngExpression[], {
        color: "#0D21A1",
        weight: 2,
        fillColor: "#EEC643",
        fillOpacity: 0.32,
      }).addTo(mapa);
      limites = poligono.getBounds();
    } else {
      const dLat = anchoM / 111_320;
      const dLon = largoM / (111_320 * Math.max(0.01, Math.cos((ubicacion.latitud * Math.PI) / 180)));
      const caja = L.rectangle(
        [
          [ubicacion.latitud - dLat / 2, ubicacion.longitud - dLon / 2],
          [ubicacion.latitud + dLat / 2, ubicacion.longitud + dLon / 2],
        ],
        { color: "#9C7900", weight: 2, dashArray: "5 4", fillColor: "#EEC643", fillOpacity: 0.24 }
      ).addTo(mapa);
      limites = caja.getBounds();
    }
    if (limites?.isValid()) mapa.fitBounds(limites.pad(0.55), { maxZoom: 19 });
    const raf = requestAnimationFrame(() => mapa.invalidateSize());
    return () => {
      cancelAnimationFrame(raf);
      mapa.remove();
    };
  }, [ubicacion, largoM, anchoM]);

  return <div ref={contenedor} className="h-[260px] w-full overflow-hidden rounded-xl border border-slate-200" aria-label="Mapa de la ubicación seleccionada" />;
}

export const GeneradorEscenarioIA: React.FC<GeneradorEscenarioIAProps> = ({ onEscenarioGenerado }) => {
  const [consulta, setConsulta] = useState("");
  const [lugares, setLugares] = useState<UbicacionCandidata[]>([]);
  const [seleccion, setSeleccion] = useState<UbicacionCandidata | null>(null);
  const [tipoSitio, setTipoSitio] = useState("clínica");
  const [largoM, setLargoM] = useState(12);
  const [anchoM, setAnchoM] = useState(9);
  const [demanda, setDemanda] = useState("");
  const [configurada, setConfigurada] = useState<boolean | null>(null);
  const [modelo, setModelo] = useState("gemini-3.5-flash-lite");
  const [buscando, setBuscando] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advertencias, setAdvertencias] = useState<string[]>([]);

  useEffect(() => {
    let activa = true;
    void api.estadoGeneradorEscenarios().then((estado) => {
      if (!activa) return;
      setConfigurada(estado.gemini_disponible);
      setModelo(estado.modelo);
    }).catch(() => {
      if (activa) setConfigurada(false);
    });
    return () => { activa = false; };
  }, []);

  const dimensionesValidas = useMemo(
    () => Number.isFinite(largoM) && largoM >= 2 && Number.isFinite(anchoM) && anchoM >= 2,
    [largoM, anchoM]
  );

  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdvertencias([]);
    setSeleccion(null);
    setLugares([]);
    if (consulta.trim().length < 3) {
      setError("Escribe una dirección, establecimiento o localidad más específica.");
      return;
    }
    setBuscando(true);
    try {
      const resultados = await api.buscarUbicaciones(consulta.trim());
      setLugares(resultados);
      if (resultados.length === 0) setError("No se encontraron coincidencias. Prueba con otra dirección o localidad.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo buscar esa ubicación.");
    } finally {
      setBuscando(false);
    }
  };

  const generar = async () => {
    if (!seleccion) return;
    setError(null);
    setAdvertencias([]);
    const demandaNumero = demanda.trim() ? Number(demanda) : null;
    if (demandaNumero !== null && (!Number.isFinite(demandaNumero) || demandaNumero <= 0)) {
      setError("La demanda debe ser un número positivo de kWh por día.");
      return;
    }
    if (!dimensionesValidas) {
      setError("Indica largo y ancho mayores o iguales a 2 m para construir un área inicial válida.");
      return;
    }
    setGenerando(true);
    try {
      const respuesta = await api.generarEscenarioIA({
        place_id: seleccion.place_id,
        tipo_sitio: tipoSitio,
        anio: 2025,
        largo_m: largoM,
        ancho_m: anchoM,
        demanda_diaria_kwh_dia: demandaNumero,
      });
      setAdvertencias(respuesta.advertencias);
      onEscenarioGenerado(respuesta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gemini no pudo generar el borrador.");
    } finally {
      setGenerando(false);
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-[#315e7b]">
            <Sparkles size={14} /> Asistente de escenarios
          </p>
          <h2 className="text-xl font-bold text-slate-950">Generar escenario con IA</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Busca un sitio, genera un borrador con ubicación geográfica y demanda estimada, y revísalo antes de guardarlo.
          </p>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${configurada ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
          {configurada === null ? "Revisando conexión" : configurada ? `Gemini listo · ${modelo}` : "Falta configurar Gemini"}
        </span>
      </div>

      <div className="rounded-xl border border-[#d7e1eb] bg-[#f5f8fb] p-3 text-xs leading-5 text-slate-700">
        <p>
          La búsqueda se hace solo al pulsar el botón; no usa autocompletado y limita las consultas a una por segundo. Servicio público Nominatim: <a className="font-semibold text-[#0D21A1] underline" href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">política de uso y límites</a>. Mapa y resultados: © <a className="font-semibold text-[#0D21A1] underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.
        </p>
        <p className="mt-1">
          Gemini recibe el lugar, el tipo de instalación y la demanda que indiques. En cuota gratuita, Google puede usar las solicitudes para mejorar sus productos; no incluyas datos sensibles. <a className="font-semibold text-[#0D21A1] underline" href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noreferrer">Detalles de uso de datos</a>.
        </p>
      </div>

      {!configurada && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>Agrega <code className="rounded bg-white px-1.5 py-0.5">GEMINI_API_KEY=...</code> al archivo <code className="rounded bg-white px-1.5 py-0.5">.env</code> y reinicia HelioGen para habilitar la generación. La búsqueda de lugares funciona sin esta clave.</p>
        </div>
      )}

      <form onSubmit={(e) => void buscar(e)} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="buscar-ubicacion-ia">Dirección o lugar</label>
        <input
          id="buscar-ubicacion-ia"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Ej. Centro de Salud, Suchiapa, Chiapas"
          className="min-w-0 flex-1"
          maxLength={180}
        />
        <button type="submit" disabled={buscando} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#011638] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0D21A1] disabled:cursor-wait disabled:opacity-60">
          {buscando ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
          {buscando ? "Buscando…" : "Buscar ubicación"}
        </button>
      </form>

      {lugares.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-[1fr_1.15fr]">
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-800">Resultados de búsqueda</h3>
            {lugares.map((lugar) => {
              const activo = seleccion?.place_id === lugar.place_id;
              return (
                <button
                  type="button"
                  key={lugar.place_id}
                  onClick={() => { setSeleccion(lugar); setAdvertencias([]); }}
                  className={`w-full rounded-xl border p-3 text-left transition ${activo ? "border-[#0D21A1] bg-[#edf1fb]" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}
                >
                  <span className="flex items-start gap-2">
                    <MapPin size={16} className={`mt-0.5 shrink-0 ${activo ? "text-[#0D21A1]" : "text-slate-500"}`} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-900">{lugar.nombre}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-slate-600">{lugar.direccion}</span>
                      <span className="mt-1 block text-[11px] text-slate-500">{lugar.categoria} · {lugar.tipo} · {lugar.latitud.toFixed(5)}, {lugar.longitud.toFixed(5)}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {seleccion && (
            <div className="space-y-3">
              <MapaUbicacion ubicacion={seleccion} largoM={largoM} anchoM={anchoM} />
              <p className="text-xs text-slate-500">
                {seleccion.poligono_latlon
                  ? "El contorno amarillo procede de OpenStreetMap; confirma que representa el área disponible para paneles."
                  : "No hay contorno del predio en el resultado. Se dibuja un rectángulo provisional centrado en el punto."}
              </p>
            </div>
          )}
        </div>
      )}

      {seleccion && (
        <div className="grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2 xl:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="ia-tipo-sitio">Tipo de instalación</label>
            <select id="ia-tipo-sitio" value={tipoSitio} onChange={(e) => setTipoSitio(e.target.value)} className="w-full">
              <option value="clínica">Clínica</option>
              <option value="hospital">Hospital</option>
              <option value="escuela">Escuela</option>
              <option value="vivienda">Vivienda</option>
              <option value="comercio">Comercio</option>
              <option value="otro edificio">Otro edificio</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="ia-demanda">Demanda diaria conocida (opcional)</label>
            <input id="ia-demanda" type="number" min="0.1" step="any" value={demanda} onChange={(e) => setDemanda(e.target.value)} placeholder="La puede estimar Gemini" className="w-full" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="ia-largo">Largo provisional del área (m)</label>
            <input id="ia-largo" type="number" min="2" max="500" step="0.5" value={largoM} onChange={(e) => setLargoM(Number(e.target.value))} className="w-full" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="ia-ancho">Ancho provisional del área (m)</label>
            <input id="ia-ancho" type="number" min="2" max="500" step="0.5" value={anchoM} onChange={(e) => setAnchoM(Number(e.target.value))} className="w-full" />
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <p className="mb-3 text-xs leading-5 text-slate-600">
              La IA propone la demanda y zona horaria. HelioGen obtiene el clima de NASA POWER al guardar el borrador. El área, los obstáculos y sus alturas siguen siendo referencias que debes revisar en el mapa.
            </p>
            <button type="button" onClick={() => void generar()} disabled={!configurada || generando || !dimensionesValidas} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D21A1] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#011638] disabled:cursor-not-allowed disabled:opacity-50">
              {generando ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
              {generando ? "Generando borrador…" : "Generar borrador con Gemini"}
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</p>}
      {advertencias.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-bold">Revisa estos supuestos antes de guardar</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">{advertencias.map((item, i) => <li key={`${i}-${item}`}>{item}</li>)}</ul>
        </div>
      )}
    </section>
  );
};
