import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import { Building2, Crosshair, Grid2X2, Layers3, Maximize2, Minimize2, PanelsTopLeft, Satellite, Trees } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type { MapaEscenario, ModeloPanel, PanelActivo } from "../types";

const MapaUrbano3D = lazy(() =>
  import("./MapaUrbano3D").then((modulo) => ({ default: modulo.MapaUrbano3D }))
);

interface MapaTerrenoProps {
  mapa: MapaEscenario | null;
  cargando: boolean;
  error: string | null;
  panelesActivos?: PanelActivo[];
  catalogo?: ModeloPanel[];
  titulo?: string;
}

type LatLng = L.LatLngTuple;
type PuntoXY = [number, number];
type VistaTerreno = "mapa" | "urbano3d";
type FondoMapa = "satelital" | "calles" | "local";

const PANELES_VACIOS: PanelActivo[] = [];
const CATALOGO_VACIO: ModeloPanel[] = [];

const URL_IMAGENES_ESRI =
  "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const URL_CALLES_OSM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATRIBUCION_ESRI =
  "Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community";
const ATRIBUCION_OSM =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const ESTILOS_ZONA: Record<string, L.PathOptions> = {
  permitida: { color: "#0D21A1", fillColor: "#0D21A1", fillOpacity: 0.2, weight: 2 },
  condicionada: { color: "#9C7900", fillColor: "#EEC643", fillOpacity: 0.34, weight: 2 },
  prohibida: {
    color: "#011638",
    fillColor: "#011638",
    fillOpacity: 0.28,
    weight: 2,
    dashArray: "5 4",
  },
};

function localALatLng([x, y]: PuntoXY, mapa: MapaEscenario): LatLng {
  const lat0Rad = (mapa.sitio.lat0 * Math.PI) / 180;
  const lat = mapa.sitio.lat0 + y / 111320;
  const lon = mapa.sitio.lon0 + x / (111320 * Math.cos(lat0Rad));
  return [lat, lon];
}

function puntosDeGeometrias(mapa: MapaEscenario): LatLng[] {
  const xy = [
    ...mapa.predio.flat(),
    ...mapa.zonas.flatMap((zona) => zona.poligonos_xy.flat()),
    ...mapa.obstaculos.flatMap((obstaculo) => obstaculo.poligonos_xy.flat()),
  ];
  return xy.map((punto) => localALatLng(punto as PuntoXY, mapa));
}

function verticesPanel(
  panel: PanelActivo,
  mapa: MapaEscenario,
  catalogoPorId: Map<string, ModeloPanel>
): LatLng[] | null {
  const modelo = catalogoPorId.get(panel.m_i);
  if (!modelo) return null;

  const centroX = mapa.limites_m.x0 + (panel.c_i + 0.5) * mapa.celda_m;
  const centroY = mapa.limites_m.y0 + (panel.f_i + 0.5) * mapa.celda_m;
  const medioLargo =
    (modelo.largo_mm / 1000) * Math.max(0, Math.cos((panel.theta_i * Math.PI) / 180)) / 2;
  const medioAncho = modelo.ancho_mm / 2000;
  const phi = (panel.phi_i * Math.PI) / 180;
  const ux = Math.sin(phi);
  const uy = Math.cos(phi);
  const vx = Math.cos(phi);
  const vy = -Math.sin(phi);

  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([signoLargo, signoAncho]) =>
    localALatLng(
      [
        centroX + signoLargo * medioLargo * ux + signoAncho * medioAncho * vx,
        centroY + signoLargo * medioLargo * uy + signoAncho * medioAncho * vy,
      ],
      mapa
    )
  );
}

function agregarPoligonos(
  grupo: L.LayerGroup,
  geometria: number[][][],
  mapa: MapaEscenario,
  estilo: L.PathOptions,
  etiqueta: string,
  detalle?: string
) {
  for (const anillo of geometria) {
    const vertices = anillo.map((punto) => localALatLng(punto as PuntoXY, mapa));
    const poligono = L.polygon(vertices, estilo).bindTooltip(etiqueta, { sticky: true });
    if (detalle) poligono.bindPopup(detalle);
    poligono.addTo(grupo);
  }
}

export const MapaTerreno: React.FC<MapaTerrenoProps> = ({
  mapa,
  cargando,
  error,
  panelesActivos = PANELES_VACIOS,
  catalogo = CATALOGO_VACIO,
  titulo = "Mapa geográfico del escenario",
}) => {
  const seccionMapaRef = useRef<HTMLElement>(null);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capasBaseRef = useRef<Record<string, L.TileLayer>>({});
  const overlaysRef = useRef<L.LayerGroup | null>(null);
  const [mapaListo, setMapaListo] = useState(false);
  const [mostrarZonas, setMostrarZonas] = useState(true);
  const [mostrarObstaculos, setMostrarObstaculos] = useState(true);
  const [mostrarPaneles, setMostrarPaneles] = useState(true);
  const [mostrarCuadricula, setMostrarCuadricula] = useState(false);
  const [errorImagenes, setErrorImagenes] = useState(false);
  const [vistaActiva, setVistaActiva] = useState<VistaTerreno>("mapa");
  const [fondoActivo, setFondoActivo] = useState<FondoMapa>("satelital");
  const [pantallaCompleta, setPantallaCompleta] = useState(false);

  const catalogoPorId = new Map(catalogo.map((modelo) => [modelo.id, modelo]));

  const enfocarPlano = () => {
    const mapaLeaflet = mapaRef.current;
    if (!mapaLeaflet || !mapa) return;

    const puntos = puntosDeGeometrias(mapa);
    if (puntos.length > 0) {
      mapaLeaflet.fitBounds(L.latLngBounds(puntos).pad(0.22), { maxZoom: 19 });
    } else {
      mapaLeaflet.setView([mapa.sitio.latitud, mapa.sitio.longitud], 18);
    }
  };

  const elegirFondo = (fondo: FondoMapa) => {
    const map = mapaRef.current;
    const capa = capasBaseRef.current[fondo];
    if (!map || !capa) return;
    Object.values(capasBaseRef.current).forEach((otra) => { if (map.hasLayer(otra)) map.removeLayer(otra); });
    capa.addTo(map);
    setFondoActivo(fondo);
  };

  const alternarPantallaCompleta = async () => {
    try {
      if (document.fullscreenElement === seccionMapaRef.current) {
        await document.exitFullscreen();
      } else if (seccionMapaRef.current?.requestFullscreen) {
        await seccionMapaRef.current.requestFullscreen();
      }
    } catch {
      // El navegador puede denegar fullscreen si la llamada no viene de una interacción directa.
    }
  };

  useEffect(() => {
    const alCambiarPantalla = () => {
      const activa = document.fullscreenElement === seccionMapaRef.current;
      setPantallaCompleta(activa);
      window.requestAnimationFrame(() => mapaRef.current?.invalidateSize());
    };
    document.addEventListener("fullscreenchange", alCambiarPantalla);
    return () => document.removeEventListener("fullscreenchange", alCambiarPantalla);
  }, []);

  useEffect(() => {
    if (vistaActiva !== "mapa" || !mapa || !contenedorRef.current) return;

    const centro: LatLng = [mapa.sitio.latitud, mapa.sitio.longitud];
    const map = L.map(contenedorRef.current, {
      center: centro,
      zoom: 19,
      minZoom: 3,
      maxZoom: 20,
      zoomControl: false,
      preferCanvas: true,
      scrollWheelZoom: true,
    });

    const imagenes = L.tileLayer(URL_IMAGENES_ESRI, {
      maxZoom: 20,
      // La cobertura de Esri para los sitios del proyecto llega hasta este nivel.
      // Leaflet amplía esa imagen al acercar para evitar sus teselas vacías.
      maxNativeZoom: 18,
      attribution: ATRIBUCION_ESRI,
    });
    const calles = L.tileLayer(URL_CALLES_OSM, {
      maxZoom: 23,
      maxNativeZoom: 19,
      attribution: ATRIBUCION_OSM,
      noWrap: true,
    });

    const capasBase: Record<string, L.Layer> = {
      "Imagen satelital": imagenes,
      "Calles (OpenStreetMap)": calles,
    };
    const teselasGuardadas = Object.values(mapa.mapa_guardado?.teselas_por_zoom ?? {}).flat();
    const zoomsGuardados = Object.keys(mapa.mapa_guardado?.teselas_por_zoom ?? {}).map(Number);
    if (teselasGuardadas.length > 0 && zoomsGuardados.length > 0) {
      const limitesTeselas = teselasGuardadas.flatMap((tesela) => [
        localALatLng([tesela.x_min, tesela.y_min], mapa),
        localALatLng([tesela.x_max, tesela.y_max], mapa),
      ]);
      capasBase["OpenStreetMap guardado (local)"] = L.tileLayer(
        `/api/escenarios/${encodeURIComponent(mapa.escenario_id)}/mapa/tiles/{z}/{x}/{y}.png`,
        {
          minZoom: Math.min(...zoomsGuardados),
          maxZoom: Math.max(...zoomsGuardados),
          minNativeZoom: Math.min(...zoomsGuardados),
          maxNativeZoom: Math.max(...zoomsGuardados),
          bounds: L.latLngBounds(limitesTeselas),
          attribution: ATRIBUCION_OSM,
          noWrap: true,
        }
      );
    }

    imagenes.on("tileerror", () => setErrorImagenes(true));
    imagenes.on("tileload", () => setErrorImagenes(false));
    const capasMosaico = Object.fromEntries(Object.entries(capasBase).map(([nombre, capa]) => [
      nombre.includes("Imagen satelital") ? "satelital" : nombre.includes("local") ? "local" : "calles",
      capa as L.TileLayer,
    ]));
    capasBaseRef.current = capasMosaico;
    (capasMosaico[fondoActivo] ?? imagenes).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomleft", metric: true, imperial: false }).addTo(map);

    const puntos = puntosDeGeometrias(mapa);
    if (puntos.length > 0) {
      map.fitBounds(L.latLngBounds(puntos).pad(0.22), { maxZoom: 19 });
    } else {
      map.setView(centro, 18);
    }

    mapaRef.current = map;
    setMapaListo(true);
    const frame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(frame);
      overlaysRef.current?.remove();
      overlaysRef.current = null;
      map.remove();
      mapaRef.current = null;
      capasBaseRef.current = {};
      setMapaListo(false);
    };
  }, [vistaActiva, mapa?.escenario_id, mapa?.sitio.latitud, mapa?.sitio.longitud]);

  useEffect(() => {
    const map = mapaRef.current;
    if (vistaActiva !== "mapa" || !mapa || !mapaListo || !map) return;

    overlaysRef.current?.remove();
    const overlays = L.layerGroup();

    if (mostrarZonas) {
      for (const zona of mapa.zonas) {
        const estilo = ESTILOS_ZONA[zona.clase] ?? ESTILOS_ZONA.permitida;
        agregarPoligonos(
          overlays,
          zona.poligonos_xy,
          mapa,
          estilo,
          `${zona.id} · ${zona.clase}`,
          `<strong>${zona.id}</strong><br>Zona ${zona.clase}${
            zona.tarifa_preparacion_MXN_m2 == null
              ? ""
              : `<br>Preparación: ${zona.tarifa_preparacion_MXN_m2} MXN/m²`
          }`
        );
      }
    }

    for (const poligono of mapa.predio) {
      L.polygon(poligono.map((punto) => localALatLng(punto as PuntoXY, mapa)), {
        color: "#011638",
        fill: false,
        weight: 3,
        dashArray: "7 5",
      })
        .bindTooltip("Límite del predio", { sticky: true })
        .addTo(overlays);
    }

    if (mostrarObstaculos) {
      for (const obstaculo of mapa.obstaculos) {
        agregarPoligonos(
          overlays,
          obstaculo.poligonos_xy,
          mapa,
          {
          color: obstaculo.protegido ? "#011638" : "#596271",
          fillColor: obstaculo.protegido ? "#011638" : "#E2E5E9",
            fillOpacity: 0.72,
            weight: 2,
          },
          `${obstaculo.tipo || "Obstáculo"} · ${obstaculo.altura_m} m`,
          `<strong>${obstaculo.id}</strong><br>${obstaculo.tipo || "Obstáculo"}<br>Altura: ${obstaculo.altura_m} m`
        );
      }
    }

    if (mostrarCuadricula) {
      const { x0, y0, xmax, ymax } = mapa.limites_m;
      const columnas = Math.round((xmax - x0) / mapa.celda_m);
      const filas = Math.round((ymax - y0) / mapa.celda_m);
      for (let columna = 0; columna <= columnas; columna += 1) {
        const x = x0 + columna * mapa.celda_m;
        L.polyline(
          [localALatLng([x, y0], mapa), localALatLng([x, ymax], mapa)],
          { color: "#011638", opacity: 0.22, weight: 1, interactive: false }
        ).addTo(overlays);
      }
      for (let fila = 0; fila <= filas; fila += 1) {
        const y = y0 + fila * mapa.celda_m;
        L.polyline(
          [localALatLng([x0, y], mapa), localALatLng([xmax, y], mapa)],
          { color: "#011638", opacity: 0.22, weight: 1, interactive: false }
        ).addTo(overlays);
      }
    }

    if (mostrarPaneles) {
      panelesActivos.forEach((panel, indice) => {
        const vertices = verticesPanel(panel, mapa, catalogoPorId);
        if (!vertices) return;
        const modelo = catalogoPorId.get(panel.m_i);
        L.polygon(vertices, {
          color: "#011638",
          fillColor: "#EEC643",
          fillOpacity: 0.9,
          weight: 2,
        })
          .bindTooltip(`Panel ${indice + 1} · ${panel.m_i}`, { sticky: true })
          .bindPopup(
            `<strong>Panel ${indice + 1}</strong><br>${modelo?.fabricante ?? ""} ${modelo?.modelo ?? panel.m_i}<br>Azimut: ${panel.phi_i}°<br>Inclinación: ${panel.theta_i}°`
          )
          .addTo(overlays);
      });
    }

    L.circleMarker([mapa.sitio.latitud, mapa.sitio.longitud], {
      radius: 7,
      color: "#ffffff",
      weight: 2,
      fillColor: "#0D21A1",
      fillOpacity: 1,
    })
      .bindTooltip(mapa.sitio.nombre || "Sitio", { direction: "top" })
      .addTo(overlays);

    overlays.addTo(map);
    overlaysRef.current = overlays;

    return () => {
      overlays.remove();
      if (overlaysRef.current === overlays) overlaysRef.current = null;
    };
  }, [
    mapa,
    mapaListo,
    vistaActiva,
    panelesActivos,
    catalogo,
    mostrarZonas,
    mostrarObstaculos,
    mostrarPaneles,
    mostrarCuadricula,
  ]);

  if (cargando) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-slate-600 shadow-sm">
        Cargando el mapa geográfico del sitio…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
        <p className="font-bold">No se pudo cargar la geometría del escenario</p>
        <p className="mt-1 text-sm">{error}</p>
      </div>
    );
  }

  if (!mapa) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-slate-600 shadow-sm">
        Guarda o selecciona un escenario con coordenadas y terreno para mostrarlo sobre el mapa.
      </div>
    );
  }

  return (
    <section ref={seccionMapaRef} className="mapa-fullscreen flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#D8DCE2] bg-white shadow-sm">
      <div className="flex flex-col justify-between gap-4 border-b border-[#D8DCE2] px-5 py-5 sm:flex-row sm:items-center sm:px-7">
        <div>
          <h3 className="text-lg font-bold text-slate-950">{titulo}</h3>
          <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Vista del terreno">
            <button
              type="button"
              aria-pressed={vistaActiva === "mapa"}
              onClick={() => setVistaActiva("mapa")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                vistaActiva === "mapa" ? "bg-white text-[#0D21A1] shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Satellite size={14} className="mr-1.5 inline" />Satelital
            </button>
            <button
              type="button"
              aria-pressed={vistaActiva === "urbano3d"}
              onClick={() => setVistaActiva("urbano3d")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                vistaActiva === "urbano3d" ? "bg-white text-[#0D21A1] shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Building2 size={14} className="mr-1.5 inline" />Ciudad 3D
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={alternarPantallaCompleta}
          aria-label={pantallaCompleta ? "Salir de pantalla completa" : "Ver mapa a pantalla completa"}
          aria-pressed={pantallaCompleta}
          title={pantallaCompleta ? "Salir de pantalla completa" : "Ver mapa a pantalla completa"}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-[#D8DCE2] bg-white px-3 py-2 text-sm font-semibold text-[#011638] transition hover:border-[#0D21A1] hover:text-[#0D21A1] sm:self-auto"
        >
          {pantallaCompleta ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          <span>{pantallaCompleta ? "Salir de pantalla completa" : "Pantalla completa"}</span>
        </button>
      </div>
      <div className="mapa-viewport relative w-full flex-1 bg-[#EEF0F2]" style={pantallaCompleta ? undefined : { height: "min(660px, calc(100dvh - 290px))", minHeight: 390 }}>
        <div className="absolute left-3 top-3 z-[500] flex max-h-[calc(100%-1.5rem)] flex-col gap-1 rounded-2xl border border-white/70 bg-white/95 p-2 shadow-xl backdrop-blur sm:left-4 sm:top-4" role="toolbar" aria-label="Capas del mapa">
          <span className="px-2 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Capas</span>
          <button type="button" aria-pressed={mostrarZonas} title="Mostrar u ocultar zonas" onClick={() => setMostrarZonas(v => !v)} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${mostrarZonas ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Layers3 size={16} />Zonas</button>
          <button type="button" aria-pressed={mostrarObstaculos} title="Mostrar u ocultar obstáculos" onClick={() => setMostrarObstaculos(v => !v)} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${mostrarObstaculos ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Trees size={16} />Obstáculos</button>
          <button type="button" aria-pressed={mostrarCuadricula} title={`Mostrar u ocultar la cuadrícula de ${mapa.celda_m} m`} onClick={() => setMostrarCuadricula(v => !v)} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${mostrarCuadricula ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Grid2X2 size={16} />Cuadrícula</button>
          {panelesActivos.length > 0 && <button type="button" aria-pressed={mostrarPaneles} title="Mostrar u ocultar paneles" onClick={() => setMostrarPaneles(v => !v)} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${mostrarPaneles ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><PanelsTopLeft size={16} />Paneles</button>}
        </div>
        {vistaActiva === "mapa" && <>
          <div className="absolute right-3 top-3 z-[500] flex flex-col gap-1 rounded-xl border border-white/70 bg-white/95 p-2 shadow-lg backdrop-blur sm:right-4 sm:top-4" role="group" aria-label="Fondo cartográfico">
            <span className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Fondo</span>
            <button type="button" aria-pressed={fondoActivo === "satelital"} title="Imagen satelital" onClick={() => elegirFondo("satelital")} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold ${fondoActivo === "satelital" ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Satellite size={16} />Satélite</button>
            <button type="button" aria-pressed={fondoActivo === "calles"} title="Mapa de calles" onClick={() => elegirFondo("calles")} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold ${fondoActivo === "calles" ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Building2 size={16} />Calles</button>
            {capasBaseRef.current.local && <button type="button" aria-pressed={fondoActivo === "local"} title="Mapa guardado localmente" onClick={() => elegirFondo("local")} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold ${fondoActivo === "local" ? "bg-[#0D21A1] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Layers3 size={16} />Mapa local</button>}
            <div className="my-1 border-t border-slate-200" />
            <button type="button" onClick={enfocarPlano} title="Centrar el mapa en el terreno" className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"><Crosshair size={16} />Centrar terreno</button>
          </div>
        </>}
          {vistaActiva === "mapa" ? (
          <>
            <div ref={contenedorRef} className="absolute inset-0 z-0" aria-label="Mapa interactivo con imágenes satelitales" />
            {errorImagenes && (
              <div className="absolute left-3 top-3 z-[500] max-w-sm rounded-xl border border-amber-200 bg-white/95 px-3 py-2 text-xs font-semibold text-amber-950 shadow-lg">
                No se pudieron cargar algunas imágenes satelitales. Puedes cambiar a la capa de calles.
              </div>
            )}
          </>
        ) : (
          <Suspense
            fallback={
              <div className="absolute inset-0 grid place-items-center bg-slate-100 text-sm font-semibold text-slate-600">
                Cargando calles, edificios y terreno 3D…
              </div>
            }
          >
            <MapaUrbano3D
              mapa={mapa}
              panelesActivos={panelesActivos}
              catalogo={catalogo}
              mostrarZonas={mostrarZonas}
              mostrarObstaculos={mostrarObstaculos}
              mostrarPaneles={mostrarPaneles}
              mostrarCuadricula={mostrarCuadricula}
            />
          </Suspense>
        )}
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-600 sm:px-7">
        {vistaActiva === "mapa" ? (
          <>
            <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full border border-[#526b7d] bg-white" /> Sitio</span>
            <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#0D21A1]" /> Disponible</span>
            <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#EEC643]" /> Condicionada</span>
            <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#011638]" /> Restringida</span>
            {panelesActivos.length > 0 && <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#EEC643] ring-1 ring-[#011638]" /> Paneles</span>}
          </>
        ) : (
          <>
            {panelesActivos.length > 0 && <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#0D21A1]" /> Paneles</span>}
            {mostrarObstaculos && <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#7e8e7a]" /> Vegetación</span>}
            {mostrarObstaculos && <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#9a8d7e]" /> Estructuras</span>}
          </>
        )}
      </div>
    </section>
  );
};
