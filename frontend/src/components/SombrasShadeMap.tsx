import { useEffect, useRef, useState } from "react";
import { Pause, Play, Sun } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type ShadeMap from "mapbox-gl-shadow-simulator";
import type { MapaEscenario } from "../types";
import { calcularEstadoSolar, type EstadoSolar } from "../utils/solar";

interface Props { map: MapLibreMap; escenario: MapaEscenario; onEstadoSolar: (estado: EstadoSolar) => void }

// Convierte la hora civil del sitio a un instante UTC, incluso si el navegador usa otra zona.
function instanteSitio(dia: string, minutos: number, zona: string): Date {
  const objetivo = Date.parse(dia + "T00:00:00Z") + minutos * 60000;
  let instante = objetivo;
  const formato = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  for (let i = 0; i < 3; i++) {
    const partes = Object.fromEntries(formato.formatToParts(new Date(instante)).map(p => [p.type, p.value]));
    const local = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute, +partes.second);
    instante += objetivo - local;
  }
  return new Date(instante);
}

export function SombrasShadeMap({ map, escenario, onEstadoSolar }: Props) {
  const zona = escenario.sitio.zona_horaria || "America/Mexico_City";
  const [dia, setDia] = useState(() => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const v = Object.fromEntries(p.map(x => [x.type, x.value]));
    return `${v.year}-${v.month}-${v.day}`;
  });
  const [minutos, setMinutos] = useState(12 * 60);
  const [activa, setActiva] = useState(true);
  const [reproduciendo, setReproduciendo] = useState(false);
  const [clave, setClave] = useState<string | null>(null);
  const [estado, setEstado] = useState("Configurando sombras…");
  const [, setFallo] = useState(false);
  const sombraRef = useRef<ShadeMap | null>(null);
  const fechaRef = useRef({ dia, minutos, zona });
  fechaRef.current = { dia, minutos, zona };

  useEffect(() => {
    const abortar = new AbortController();
    fetch("/api/configuracion/mapa", { cache: "no-store", signal: abortar.signal })
      .then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(config => { setClave(config.shademap_api_key || ""); setEstado(config.shademap_api_key ? "Preparando sombras…" : "Sombras del entorno disponibles al configurar ShadeMap."); })
      .catch(() => { if (!abortar.signal.aborted) { setEstado("No se pudo cargar la configuración de sombras."); setFallo(true); } });
    return () => abortar.abort();
  }, []);

  useEffect(() => {
    if (!clave || !activa) return;
    let cancelado = false;
    let falloActual = false;
    let instancia: ShadeMap | null = null;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    setFallo(false);
    setEstado("Cargando sombras…");
    const alFallo = () => {
      if (cancelado) return;
      falloActual = true;
      clearTimeout(temporizador);
      setFallo(true);
      setReproduciendo(false);
      setEstado("No se pudieron cargar las sombras. Revisa la clave y la conexión.");
      try { instancia?.remove(); } catch { /* La capa puede no haberse añadido todavía. */ }
      if (sombraRef.current === instancia) sombraRef.current = null;
    };
    // El SDK incluye la clave en algunos errores. Evitamos mostrarla en la consola.
    const alRechazo = (evento: PromiseRejectionEvent) => {
      if (String(evento.reason?.message || evento.reason).includes("Could not load ShadeMap")) {
        evento.preventDefault();
        alFallo();
      }
    };
    window.addEventListener("unhandledrejection", alRechazo);
    import("mapbox-gl-shadow-simulator").then(({ default: SDK }) => {
      if (cancelado) return;
      const f = fechaRef.current;
      instancia = new SDK({
        apiKey: clave,
        date: instanteSitio(f.dia, f.minutos, f.zona),
        color: "#011638", opacity: calcularEstadoSolar(instanteSitio(f.dia, f.minutos, f.zona), escenario.sitio.latitud, escenario.sitio.longitud, true).altura > 0 ? 0.48 : 0,
        terrainSource: {
          tileSize: 256, maxZoom: 15,
          getSourceUrl: ({ x, y, z }) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
          getElevation: ({ r, g, b }) => r * 256 + g + b / 256 - 32768,
        },
        getFeatures: async () => {
          if (cancelado) return [];
          const edificios = map.querySourceFeatures("edificios-openfreemap", { sourceLayer: "building" })
            .filter(f => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")
            .map(f => ({ type: "Feature" as const, geometry: f.geometry, properties: { ...f.properties, height: Number(f.properties.render_height ?? f.properties.height) || 6 } }));
          // Las mallas propias se sombrean en Three.js; no duplicarlas como prismas en ShadeMap.
          return edificios.sort((a, b) => a.properties.height - b.properties.height) as Awaited<ReturnType<NonNullable<ConstructorParameters<typeof SDK>[0]["getFeatures"]>>>;
        },
      });
      sombraRef.current = instancia;
      instancia.on("idle", () => { if (!cancelado && !falloActual) { clearTimeout(temporizador); setEstado(""); } });
      instancia.addTo(map as unknown as Parameters<ShadeMap["addTo"]>[0]);
      // La capa de sombras se dibuja bajo los objetos 3D y los rótulos.
      if (map.getLayer("canvas-layer")) map.moveLayer("canvas-layer", "modelos-lowpoly-escenario");
      temporizador = setTimeout(() => { if (!cancelado && !falloActual) setEstado("La carga de sombras está tardando. Revisa la conexión."); }, 30000);
    }).catch(alFallo);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
      window.removeEventListener("unhandledrejection", alRechazo);
      try { instancia?.remove(); } catch { /* El mapa puede haberse desmontado antes que el control. */ }
      if (sombraRef.current === instancia) sombraRef.current = null;
    };
  }, [map, clave, activa]);

  useEffect(() => {
    const fecha = instanteSitio(dia, minutos, zona);
    const estado = calcularEstadoSolar(fecha, escenario.sitio.latitud, escenario.sitio.longitud, activa);
    onEstadoSolar(estado);
    if (!sombraRef.current) return;
    try {
      sombraRef.current.setOpacity(estado.altura > 0 ? 0.48 : 0);
      sombraRef.current.setDate(fecha);
    } catch { setFallo(true); setEstado("No se pudo actualizar la hora de las sombras."); }
  }, [dia, minutos, zona, escenario.sitio.latitud, escenario.sitio.longitud, activa, onEstadoSolar]);

  useEffect(() => {
    if (!reproduciendo || !activa) return;
    const reloj = setInterval(() => setMinutos(m => m >= 1200 ? 360 : m + 15), 800);
    return () => clearInterval(reloj);
  }, [reproduciendo, activa]);

  const hora = `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
  return (
    <div className="shade-controls" aria-label="Estudio de sombras">
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-2 text-xs font-semibold"><Sun size={15} />Sombras solares</span>
        <button type="button" role="switch" aria-checked={activa} aria-label="Mostrar sombras solares" onClick={() => { setActiva(v => !v); setReproduciendo(false); }} className={`shade-switch ${activa ? "active" : ""}`}><span /></button>
      </div>
      {activa && <>
        <div className="mt-3 flex items-center gap-2">
          <input aria-label="Fecha del estudio solar" type="date" value={dia} onChange={e => { if (e.target.value) setDia(e.target.value); }} className="min-w-0 flex-1" />
          <button type="button" aria-label={reproduciendo ? "Pausar recorrido solar" : "Reproducir recorrido solar"} onClick={() => setReproduciendo(v => !v)} className="rounded-full bg-[#0D21A1] p-2 text-white">{reproduciendo ? <Pause size={15} /> : <Play size={15} />}</button>
        </div>
        <div className="mt-2 flex items-center gap-3"><input aria-label="Hora del estudio solar" type="range" min="0" max="1439" step="1" value={minutos} onChange={e => { setReproduciendo(false); setMinutos(Number(e.target.value)); }} /><output className="text-xs tabular-nums">{hora}</output></div>
        <p className="mt-1 text-[10px] text-slate-500">{zona}</p>
      </>}
      {(clave === null || !clave || (activa && estado)) && <p role="status" className="mt-2 text-xs leading-5 text-slate-500">{estado}</p>}
    </div>
  );
}
