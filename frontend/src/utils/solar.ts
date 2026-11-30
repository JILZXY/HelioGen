import { getPosition } from "suncalc";

export interface EstadoSolar {
  fecha: Date;
  activo: boolean;
  altura: number;
  direccion: [number, number, number];
  noche: number;
}

export function calcularEstadoSolar(fecha: Date, latitud: number, longitud: number, activo: boolean): EstadoSolar {
  const { altitude, azimuth } = getPosition(fecha, latitud, longitud);
  // SunCalc: azimut desde el sur hacia el oeste. Coordenadas de modelos: X este, Y arriba, Z sur.
  const horizontal = Math.cos(altitude);
  const noche = activo ? Math.min(0.76, Math.max(0, -altitude / (6 * Math.PI / 180)) * 0.76) : 0;
  return { fecha, activo, altura: altitude, direccion: [-Math.sin(azimuth) * horizontal, Math.sin(altitude), Math.cos(azimuth) * horizontal], noche };
}
