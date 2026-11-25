"""Descarga, almacenamiento y lectura local de teselas de mapa (OpenStreetMap) por escenario."""

from __future__ import annotations

import json
import math
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Sequence

from .escenarios import DIR_ESCENARIOS_POR_DEFECTO, _validar_id_escenario

OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
ZOOMS_MAPA_PERMITIDOS = (17, 18, 19)
METROS_POR_GRADO_LAT = 111320.0


class ErrorConexionMapa(ConnectionError):
    """Error lanzado cuando no hay conexión a internet o falla la descarga de teselas OSM."""


def latlon_a_tile(lat: float, lon: float, zoom: int) -> tuple[int, int]:
    """Convierte coordenadas WGS84 (lat, lon) a índices de tesela Web Mercator (x, y)."""
    lat_clamp = max(-85.05112878, min(85.05112878, float(lat)))
    lat_rad = math.radians(lat_clamp)
    n = 2**zoom
    x = int(math.floor(((float(lon) + 180.0) / 360.0) * n))
    y = int(math.floor((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n))
    x = max(0, min(n - 1, x))
    y = max(0, min(n - 1, y))
    return x, y


def tile_a_bounds_latlon(zoom: int, x: int, y: int) -> tuple[float, float, float, float]:
    """Retorna (lat_sur, lon_oeste, lat_norte, lon_este) de la tesela Web Mercator (z, x, y)."""
    n = 2**zoom
    lon_oeste = (x / n) * 360.0 - 180.0
    lon_este = ((x + 1) / n) * 360.0 - 180.0
    lat_norte = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    lat_sur = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * (y + 1) / n))))
    return lat_sur, lon_oeste, lat_norte, lon_este


def _local_a_latlon(x_m: float, y_m: float, lat0: float, lon0: float) -> tuple[float, float]:
    """Inversa equirectangular de 01-modelo.md §3 para calcular el encuadre geográfico del predio."""
    cos_lat0 = max(1e-6, math.cos(math.radians(lat0)))
    lat = lat0 + y_m / METROS_POR_GRADO_LAT
    lon = lon0 + x_m / (METROS_POR_GRADO_LAT * cos_lat0)
    return lat, lon


def calcular_limites_latlon_escenario(
    escenario: dict[str, Any],
    margen_m: float = 15.0,
) -> tuple[float, float, float, float]:
    """Calcula (lat_sur, lon_oeste, lat_norte, lon_este) del rectángulo del escenario."""
    from heliogen.evaluacion import construir_terreno

    terreno = construir_terreno(escenario)
    lat_sur, lon_oeste = _local_a_latlon(
        terreno.x0 - margen_m,
        terreno.y0 - margen_m,
        terreno.lat0,
        terreno.lon0,
    )
    lat_norte, lon_este = _local_a_latlon(
        terreno.xmax + margen_m,
        terreno.ymax + margen_m,
        terreno.lat0,
        terreno.lon0,
    )
    return lat_sur, lon_oeste, lat_norte, lon_este


def _descargar_bytes_url(url: str, timeout: float) -> bytes:
    """Descarga bytes PNG de una URL usando requests si está disponible o urllib de respaldo."""
    headers = {"User-Agent": "HelioGen/0.1 (uso academico local FIA)"}
    try:
        import requests  # type: ignore

        try:
            resp = requests.get(url, headers=headers, timeout=timeout)
            resp.raise_for_status()
            return bytes(resp.content)
        except requests.RequestException as exc:
            raise ErrorConexionMapa(
                "No se pudo descargar el mapa de OpenStreetMap: se requiere conexión a internet "
                f"({exc}). El mapa guardado previamente permanece intacto."
            ) from exc
    except ImportError:
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return bytes(resp.read())
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise ErrorConexionMapa(
                "No se pudo descargar el mapa de OpenStreetMap: se requiere conexión a internet "
                f"({exc}). El mapa guardado previamente permanece intacto."
            ) from exc


def _guardar_bytes_atomico(destino: Path, contenido: bytes) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    temporal = destino.with_suffix(destino.suffix + ".tmp")
    temporal.write_bytes(contenido)
    os.replace(temporal, destino)


def _guardar_json_atomico(destino: Path, contenido: dict[str, Any]) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    temporal = destino.with_suffix(destino.suffix + ".tmp")
    temporal.write_text(json.dumps(contenido, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(temporal, destino)


def guardar_mapa_zona(
    escenario: dict[str, Any],
    escenario_id: str,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    zooms: Sequence[int] = ZOOMS_MAPA_PERMITIDOS,
    timeout: float = 15.0,
    http_get_bytes: Callable[[str, float], bytes] | None = None,
) -> dict[str, Any]:
    """Descarga teselas OSM (z=17,18,19) de la zona y guarda mapa.json + mapa_tiles/{z}/{x}/{y}.png."""
    id_limpio = _validar_id_escenario(escenario_id)
    lat_sur, lon_oeste, lat_norte, lon_este = calcular_limites_latlon_escenario(escenario)

    carpeta_escenario = Path(directorio_escenarios) / id_limpio
    carpeta_tiles = carpeta_escenario / "mapa_tiles"

    pendientes: list[tuple[int, int, int, str, Path]] = []
    for z in zooms:
        z_int = int(z)
        x_min, y_min = latlon_a_tile(lat_norte, lon_oeste, z_int)
        x_max, y_max = latlon_a_tile(lat_sur, lon_este, z_int)
        if x_min > x_max:
            x_min, x_max = x_max, x_min
        if y_min > y_max:
            y_min, y_max = y_max, y_min

        for tx in range(x_min, x_max + 1):
            for ty in range(y_min, y_max + 1):
                url = OSM_TILE_URL.format(z=z_int, x=tx, y=ty)
                destino = carpeta_tiles / str(z_int) / str(tx) / f"{ty}.png"
                pendientes.append((z_int, tx, ty, url, destino))

    descargadas: list[tuple[int, int, int, Path, bytes]] = []
    for z_int, tx, ty, url, destino in pendientes:
        if http_get_bytes is not None:
            try:
                datos_png = http_get_bytes(url, timeout)
            except (OSError, TimeoutError, urllib.error.URLError) as exc:
                raise ErrorConexionMapa(
                    "No se pudo descargar el mapa de OpenStreetMap: se requiere conexión a internet "
                    f"({exc}). El mapa guardado previamente permanece intacto."
                ) from exc
        else:
            datos_png = _descargar_bytes_url(url, timeout)
        descargadas.append((z_int, tx, ty, destino, datos_png))

    # Persistir solo después de descargar todas las teselas para no dejar estado corrupto ante fallos de red
    teselas_meta: list[dict[str, Any]] = []
    for z_int, tx, ty, destino, datos_png in descargadas:
        _guardar_bytes_atomico(destino, datos_png)
        t_sur, t_oeste, t_norte, t_este = tile_a_bounds_latlon(z_int, tx, ty)
        teselas_meta.append(
            {
                "z": z_int,
                "x": tx,
                "y": ty,
                "bounds_latlon": [t_sur, t_oeste, t_norte, t_este],
            }
        )

    metadatos = {
        "escenario_id": id_limpio,
        "fuente": "OpenStreetMap Standard Tile Layer (tile.openstreetmap.org)",
        "fecha_descarga": datetime.now(timezone.utc).date().isoformat(),
        "zooms": [int(z) for z in zooms],
        "limites_latlon": {
            "lat_sur": lat_sur,
            "lon_oeste": lon_oeste,
            "lat_norte": lat_norte,
            "lon_este": lon_este,
        },
        "total_teselas": len(teselas_meta),
        "teselas": teselas_meta,
    }
    _guardar_json_atomico(carpeta_escenario / "mapa.json", metadatos)
    return metadatos


def cargar_metadatos_mapa(
    escenario_id: str,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
) -> dict[str, Any] | None:
    """Lee mapa.json del escenario indicado (o None si no tiene mapa guardado)."""
    id_limpio = _validar_id_escenario(escenario_id)
    ruta_meta = Path(directorio_escenarios) / id_limpio / "mapa.json"
    if not ruta_meta.is_file():
        return None
    return json.loads(ruta_meta.read_text(encoding="utf-8"))


def ruta_tesela_local(
    escenario_id: str,
    z: int,
    x: int,
    y: int,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
) -> Path:
    """Retorna la ruta local validada de una tesela PNG de OpenStreetMap."""
    id_limpio = _validar_id_escenario(escenario_id)
    if z not in ZOOMS_MAPA_PERMITIDOS or x < 0 or y < 0:
        raise ValueError(f"Coordenadas de tesela inválidas: z={z}, x={x}, y={y}.")
    ruta = Path(directorio_escenarios) / id_limpio / "mapa_tiles" / str(z) / str(x) / f"{y}.png"
    if not ruta.is_file():
        raise FileNotFoundError(
            f"No existe la tesela local {z}/{x}/{y}.png para el escenario '{id_limpio}'."
        )
    return ruta
