import React, { useMemo, useState } from "react";
import type { MapaEscenario, ModeloPanel, PanelActivo } from "../types";

interface MapaTerrenoProps {
  mapa: MapaEscenario | null;
  cargando: boolean;
  error: string | null;
  panelesActivos?: PanelActivo[];
  catalogo?: ModeloPanel[];
  titulo?: string;
}

function puntosSvg(anillo: number[][], yMax: number, yMin: number): string {
  // Invertir eje Y para que norte (+y) quede arriba en SVG
  return anillo.map(([x, y]) => `${x.toFixed(3)},${(yMax + yMin - y).toFixed(3)}`).join(" ");
}

function poligonoPanelSvg(
  panel: PanelActivo,
  mapa: MapaEscenario,
  catalogoPorId: Map<string, ModeloPanel>
): string | null {
  const modelo = catalogoPorId.get(panel.m_i);
  if (!modelo) return null;

  const cx = mapa.limites_m.x0 + (panel.c_i + 0.5) * mapa.celda_m;
  const cy = mapa.limites_m.y0 + (panel.f_i + 0.5) * mapa.celda_m;
  const largoProy = Math.max(
    (modelo.largo_mm / 1000) * Math.max(0, Math.cos((panel.theta_i * Math.PI) / 180)),
    0.05
  );
  const anchoM = modelo.ancho_mm / 1000;
  const hx = largoProy / 2;
  const hy = anchoM / 2;
  const phi = (panel.phi_i * Math.PI) / 180;
  const ux = Math.sin(phi);
  const uy = Math.cos(phi);
  const vx = Math.cos(phi);
  const vy = -Math.sin(phi);

  const signos: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const esquinas = signos.map(([sx, sy]) => [
    cx + sx * hx * ux + sy * hy * vx,
    cy + sx * hx * uy + sy * hy * vy,
  ]);
  return puntosSvg(esquinas, mapa.limites_m.ymax, mapa.limites_m.y0);
}

const ESTILOS_ZONA: Record<string, { fill: string; stroke: string; etiqueta: string }> = {
  permitida: { fill: "#dcfce7", stroke: "#15803d", etiqueta: "Permitida" },
  condicionada: { fill: "#fef3c7", stroke: "#b45309", etiqueta: "Condicionada" },
  prohibida: { fill: "#fee2e2", stroke: "#b91c1c", etiqueta: "Prohibida" },
};

export const MapaTerreno: React.FC<MapaTerrenoProps> = ({
  mapa,
  cargando,
  error,
  panelesActivos = [],
  catalogo = [],
  titulo = "Plano del terreno en coordenadas locales",
}) => {
  const [mostrarCuadricula, setMostrarCuadricula] = useState(true);
  const [mostrarMapaGuardado, setMostrarMapaGuardado] = useState(true);
  const [zoomSeleccionado, setZoomSeleccionado] = useState<string>("18");

  const catalogoPorId = useMemo(
    () => new Map(catalogo.map((m) => [m.id, m])),
    [catalogo]
  );

  if (cargando) {
    return (
      <div className="bg-white border border-slate-300 rounded-xl p-6 text-slate-700">
        Cargando mapa del terreno...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-xl p-5 text-amber-900">
        <p className="font-semibold">No se pudo dibujar el mapa todavía</p>
        <p className="text-sm mt-1">{error}</p>
      </div>
    );
  }

  if (!mapa) {
    return (
      <div className="bg-white border border-slate-300 rounded-xl p-6 text-slate-600">
        Guarda o selecciona un escenario con zonas definidas para visualizar el plano del terreno.
      </div>
    );
  }

  const { x0, y0, xmax, ymax } = mapa.limites_m;
  const ancho = Math.max(1, xmax - x0);
  const alto = Math.max(1, ymax - y0);
  const margen = Math.max(1, Math.max(ancho, alto) * 0.08);
  const viewBox = `${(x0 - margen).toFixed(3)} ${(y0 - margen).toFixed(3)} ${(ancho + 2 * margen).toFixed(3)} ${(alto + 2 * margen).toFixed(3)}`;
  const trazoBase = Math.max(ancho, alto) * 0.005;

  const lineasX: number[] = [];
  for (let c = 0; c <= mapa.n_columnas; c += 1) {
    lineasX.push(x0 + c * mapa.celda_m);
  }
  const lineasY: number[] = [];
  for (let f = 0; f <= mapa.n_filas; f += 1) {
    lineasY.push(y0 + f * mapa.celda_m);
  }

  const mapaGuardado = mapa.mapa_guardado;
  const zoomsDisponibles = Object.keys(mapaGuardado?.teselas_por_zoom ?? {});
  const zoomActivo = zoomsDisponibles.includes(zoomSeleccionado)
    ? zoomSeleccionado
    : zoomsDisponibles[0] ?? "18";
  const teselasActivas =
    mapaGuardado?.disponible && mostrarMapaGuardado
      ? mapaGuardado.teselas_por_zoom?.[zoomActivo] ?? []
      : [];

  return (
    <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">{titulo}</h3>
          <p className="text-sm text-slate-600">
            Área útil: {mapa.area_permitida_m2.toFixed(2)} m² · N_max: {mapa.N_max} paneles · Celdas candidatas:{" "}
            {mapa.total_celdas_candidatas} (paso {mapa.celda_m} m)
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {mapaGuardado?.disponible
              ? `Fondo guardado: ${mapaGuardado.fuente} (descargado ${mapaGuardado.fecha_descarga ?? "sin fecha"}, ${mapaGuardado.total_teselas ?? 0} teselas).`
              : "Sin mapa de fondo guardado — usando esquema vectorial local."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {mapaGuardado?.disponible && (
            <>
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mostrarMapaGuardado}
                  onChange={(e) => setMostrarMapaGuardado(e.target.checked)}
                  className="h-4 w-4 accent-sky-700"
                />
                Mostrar mapa guardado de la zona
              </label>
              {mostrarMapaGuardado && zoomsDisponibles.length > 0 && (
                <select
                  value={zoomActivo}
                  onChange={(e) => setZoomSeleccionado(e.target.value)}
                  className="py-1 px-2 text-xs font-semibold"
                  aria-label="Nivel de zoom del mapa guardado"
                >
                  {zoomsDisponibles.map((z) => (
                    <option key={z} value={z}>
                      Zoom {z}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mostrarCuadricula}
              onChange={(e) => setMostrarCuadricula(e.target.checked)}
              className="h-4 w-4 accent-sky-700"
            />
            Mostrar cuadrícula de {mapa.celda_m} m
          </label>
        </div>
      </div>

      <div className="border border-slate-300 rounded-lg bg-slate-50 overflow-hidden">
        <svg
          viewBox={viewBox}
          className="w-full h-[380px] block"
          role="img"
          aria-label="Mapa vectorial del terreno, zonas, obstáculos y paneles"
        >
          <defs>
            <pattern
              id="patron-prohibida"
              width={mapa.celda_m}
              height={mapa.celda_m}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width={mapa.celda_m} height={mapa.celda_m} fill="#fee2e2" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={mapa.celda_m}
                stroke="#fca5a5"
                strokeWidth={trazoBase * 0.8}
              />
            </pattern>
          </defs>

          {/* Teselas locales guardadas de OpenStreetMap (fondo sin conexión) */}
          {teselasActivas.length > 0 && (
            <g opacity={0.75}>
              {teselasActivas.map((t) => {
                const anchoTile = Math.max(0.1, t.x_max - t.x_min);
                const altoTile = Math.max(0.1, t.y_max - t.y_min);
                const yTileSvg = ymax + y0 - t.y_max;
                return (
                  <image
                    key={`${t.z}-${t.x}-${t.y}`}
                    href={t.url}
                    x={t.x_min}
                    y={yTileSvg}
                    width={anchoTile}
                    height={altoTile}
                    preserveAspectRatio="none"
                  />
                );
              })}
            </g>
          )}

          {/* Zonas del terreno */}
          {mapa.zonas.map((zona) => {
            const estilo = ESTILOS_ZONA[zona.clase] ?? ESTILOS_ZONA.permitida;
            return zona.poligonos_xy.map((anillo, idx) => (
              <polygon
                key={`${zona.id}-${idx}`}
                points={puntosSvg(anillo, ymax, y0)}
                fill={zona.clase === "prohibida" ? "url(#patron-prohibida)" : estilo.fill}
                fillOpacity={teselasActivas.length > 0 ? 0.55 : 0.95}
                stroke={estilo.stroke}
                strokeWidth={trazoBase * 1.4}
              />
            ));
          })}

          {/* Cuadrícula de 0,5 m */}
          {mostrarCuadricula && (
            <g stroke="#94a3b8" strokeOpacity="0.35" strokeWidth={trazoBase * 0.35}>
              {lineasX.map((x) => (
                <line key={`vx-${x}`} x1={x} y1={y0} x2={x} y2={ymax} />
              ))}
              {lineasY.map((y) => {
                const ySvg = ymax + y0 - y;
                return <line key={`hy-${y}`} x1={x0} y1={ySvg} x2={xmax} y2={ySvg} />;
              })}
            </g>
          )}

          {/* Contorno del predio */}
          {mapa.predio.map((anillo, idx) => (
            <polygon
              key={`predio-${idx}`}
              points={puntosSvg(anillo, ymax, y0)}
              fill="none"
              stroke="#0f172a"
              strokeWidth={trazoBase * 1.6}
            />
          ))}

          {/* Obstáculos */}
          {mapa.obstaculos.map((obs) =>
            obs.poligonos_xy.map((anillo, idx) => {
              const cx = anillo.reduce((acc, p) => acc + p[0], 0) / Math.max(1, anillo.length);
              const cy = anillo.reduce((acc, p) => acc + p[1], 0) / Math.max(1, anillo.length);
              const cySvg = ymax + y0 - cy;
              return (
                <g key={`${obs.id}-${idx}`}>
                  <polygon
                    points={puntosSvg(anillo, ymax, y0)}
                    fill={obs.protegido ? "#7f1d1d" : "#475569"}
                    fillOpacity="0.82"
                    stroke="#0f172a"
                    strokeWidth={trazoBase * 1.2}
                  />
                  <text
                    x={cx}
                    y={cySvg}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#ffffff"
                    fontSize={Math.max(0.35, trazoBase * 7)}
                    fontWeight="bold"
                  >
                    {obs.altura_m}m
                  </text>
                </g>
              );
            })
          )}

          {/* Paneles seleccionados */}
          {panelesActivos.map((panel, idx) => {
            const pts = poligonoPanelSvg(panel, mapa, catalogoPorId);
            if (!pts) return null;
            return (
              <polygon
                key={`panel-${idx}`}
                points={pts}
                fill="#0284c7"
                fillOpacity="0.85"
                stroke="#0c4a6e"
                strokeWidth={trazoBase * 1.2}
              />
            );
          })}

          {/* Brújula Norte */}
          <g transform={`translate(${xmax + margen * 0.45}, ${y0 + margen * 0.35})`}>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fill="#0f172a"
              fontSize={Math.max(0.45, trazoBase * 9)}
              fontWeight="bold"
            >
              N ↑
            </text>
          </g>
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-5 text-sm text-slate-800 pt-1">
        <span className="inline-flex items-center gap-2">
          <span className="h-4 w-4 rounded border border-emerald-700 bg-emerald-100" />
          Permitida
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-4 w-4 rounded border border-amber-700 bg-amber-100" />
          Condicionada
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-4 w-4 rounded border border-red-700 bg-red-100" />
          Prohibida
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-4 w-4 rounded border border-slate-900 bg-slate-700" />
          Obstáculo (altura en m)
        </span>
        {panelesActivos.length > 0 && (
          <span className="inline-flex items-center gap-2">
            <span className="h-4 w-4 rounded border border-sky-900 bg-sky-600" />
            Paneles activos ({panelesActivos.length})
          </span>
        )}
      </div>
    </section>
  );
};
