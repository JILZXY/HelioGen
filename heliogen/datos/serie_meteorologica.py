"""Descarga y almacenamiento local de series meteorológicas desde la API de NASA POWER."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .base_conocimiento import (
    ErrorIntegridadDatos,
    _es_numero,
    _validar_regla_4_serie_meteorologica,
)
from .escenarios import DIR_ESCENARIOS_POR_DEFECTO, _validar_id_escenario

NASA_POWER_ENDPOINT = "https://power.larc.nasa.gov/api/temporal/hourly/point"
PARAMETROS_NASA_POWER = ("ALLSKY_SFC_SW_DWN", "T2M")


class ErrorConexionNasaPower(ConnectionError):
    """Error lanzado cuando no hay conexión a internet o falla la consulta a NASA POWER."""


def _construir_url_nasa_power(latitud: float, longitud: float, anio: int) -> str:
    """Construye la URL de consulta horaria en comunidad RE, formato JSON y zona horaria UTC."""
    query = urllib.parse.urlencode(
        {
            "parameters": ",".join(PARAMETROS_NASA_POWER),
            "community": "RE",
            "longitude": f"{longitud:.6f}",
            "latitude": f"{latitud:.6f}",
            "start": f"{anio}0101",
            "end": f"{anio}1231",
            "format": "JSON",
            "time-standard": "UTC",
        }
    )
    return f"{NASA_POWER_ENDPOINT}?{query}"


def _consultar_json_remoto(url: str, timeout: float) -> dict[str, Any]:
    """Ejecuta la petición HTTP GET usando requests si está disponible o urllib de respaldo."""
    try:
        import requests  # type: ignore

        try:
            resp = requests.get(url, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as exc:
            raise ErrorConexionNasaPower(
                "No se pudo descargar la serie meteorológica desde NASA POWER: "
                "se requiere conexión a internet o el servicio no respondió "
                f"({exc}). La serie guardada previamente no fue modificada ni eliminada."
            ) from exc
    except ImportError:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "HelioGen/0.1"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise ErrorConexionNasaPower(
                "No se pudo descargar la serie meteorológica desde NASA POWER: "
                "se requiere conexión a internet para consultar la API "
                f"({exc}). La serie guardada previamente no fue modificada ni eliminada."
            ) from exc


def _parsear_respuesta_nasa_power(
    payload: dict[str, Any],
    sitio_id: str | None,
    anio: int,
) -> dict[str, Any]:
    """Transforma la respuesta JSON de NASA POWER al esquema de serie_meteorologica."""
    try:
        parametros = payload["properties"]["parameter"]
        ghi_por_hora = parametros["ALLSKY_SFC_SW_DWN"]
        t2m_por_hora = parametros["T2M"]
    except (KeyError, TypeError) as exc:
        raise ErrorIntegridadDatos(
            f"Respuesta inesperada de la API de NASA POWER: faltan parámetros horarios ({exc})."
        ) from exc

    claves_ordenadas = sorted(ghi_por_hora.keys())
    horas: list[dict[str, Any]] = []
    for clave in claves_ordenadas:
        ghi_val = ghi_por_hora.get(clave)
        t2m_val = t2m_por_hora.get(clave)
        ghi = None if ghi_val is None or ghi_val <= -900 else float(ghi_val)
        t2m = None if t2m_val is None or t2m_val <= -900 else float(t2m_val)

        if len(clave) == 10 and clave.isdigit():
            ts = f"{clave[:4]}-{clave[4:6]}-{clave[6:8]}T{clave[8:10]}:00:00Z"
        else:
            ts = clave

        horas.append(
            {
                "timestamp": ts,
                "ALLSKY_SFC_SW_DWN": ghi,
                "T2M": t2m,
            }
        )

    serie = {
        "id": f"NASA-POWER-{sitio_id or 'SITIO'}-{anio}",
        "sitio_id": sitio_id,
        "anio": anio,
        "fuente": "API NASA POWER (temporal/hourly/point, comunidad RE, zona UTC)",
        "fecha_descarga": datetime.now(timezone.utc).date().isoformat(),
        "parametros": list(PARAMETROS_NASA_POWER),
        "horas": horas,
    }
    _validar_regla_4_serie_meteorologica({"serie_meteorologica": serie})
    return serie


def _guardar_json_atomico(destino: Path, contenido: dict[str, Any]) -> None:
    """Escribe primero en un archivo temporal y reemplaza al final para no dañar datos previos."""
    destino.parent.mkdir(parents=True, exist_ok=True)
    temporal = destino.with_suffix(destino.suffix + ".tmp")
    temporal.write_text(json.dumps(contenido, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(temporal, destino)


def descargar_serie_nasa_power(
    sitio: dict[str, Any],
    anio: int,
    escenario_id: str | None = None,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    timeout: float = 30.0,
    http_get: Callable[[str, float], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Descarga la serie meteorológica horaria de NASA POWER y la guarda localmente sin borrar datos previos en error.

    Parámetros según 02-datos-catalogo.md §2:
    - Endpoint: temporal/hourly/point
    - Comunidad: RE
    - Parámetros: ALLSKY_SFC_SW_DWN y T2M
    - Formato: JSON, zona horaria: UTC
    """
    if not isinstance(sitio, dict):
        raise ErrorIntegridadDatos("El parámetro 'sitio' debe ser un diccionario con latitud y longitud.")

    lat = sitio.get("latitud")
    lon = sitio.get("longitud")
    if not _es_numero(lat) or not (-90 <= lat <= 90):
        raise ErrorIntegridadDatos(f"Latitud de sitio inválida para NASA POWER: {lat!r}.")
    if not _es_numero(lon) or not (-180 <= lon <= 180):
        raise ErrorIntegridadDatos(f"Longitud de sitio inválida para NASA POWER: {lon!r}.")
    if not isinstance(anio, int) or isinstance(anio, bool) or anio < 1981:
        raise ErrorIntegridadDatos(f"Año inválido para NASA POWER: {anio!r}.")

    url = _construir_url_nasa_power(float(lat), float(lon), anio)

    if http_get is not None:
        try:
            payload = http_get(url, timeout)
        except (OSError, TimeoutError, urllib.error.URLError) as exc:
            raise ErrorConexionNasaPower(
                "No se pudo descargar la serie meteorológica desde NASA POWER: "
                "se requiere conexión a internet "
                f"({exc}). La serie guardada previamente no fue modificada ni eliminada."
            ) from exc
    else:
        payload = _consultar_json_remoto(url, timeout)

    serie = _parsear_respuesta_nasa_power(payload, sitio.get("id"), anio)

    id_carpeta = escenario_id or sitio.get("escenario_id")
    if id_carpeta is not None:
        id_limpio = _validar_id_escenario(id_carpeta)
        ruta_serie = Path(directorio_escenarios) / id_limpio / "serie_meteorologica.json"
        _guardar_json_atomico(ruta_serie, serie)

    return serie
