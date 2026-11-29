"""Busqueda puntual de ubicaciones y borradores de escenarios con Gemini."""

from __future__ import annotations

import json
import math
import os
import re
import threading
import time
import unicodedata
from datetime import date
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import requests
from dotenv import dotenv_values
from shapely.geometry import MultiPolygon, Polygon, shape


MODELO_GEMINI = "gemini-3.5-flash-lite"
URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"
URL_NOMINATIM_DEFECTO = "https://nominatim.openstreetmap.org/search"
USER_AGENT_NOMINATIM = "HelioGen/0.1 (user-triggered solar scenario location search)"

_CACHE_LOCK = threading.Lock()
_CACHE_BUSQUEDAS: dict[str, list[dict[str, Any]]] = {}
_CACHE_LUGARES: dict[str, dict[str, Any]] = {}
_ULTIMA_CONSULTA_NOMINATIM = 0.0
_TAMANO_MAXIMO_CACHE = 200


class ErrorGeneradorEscenario(RuntimeError):
    """Fallo recuperable al buscar o generar un borrador de escenario."""


def obtener_clave_gemini() -> str:
    """Lee la clave en runtime sin exponerla a la interfaz ni guardarla en el código."""
    clave = os.environ.get("GEMINI_API_KEY", "").strip()
    if clave:
        return clave

    ruta_env = Path(__file__).resolve().parents[2] / ".env"
    if ruta_env.is_file():
        return str(dotenv_values(ruta_env, encoding="utf-8-sig").get("GEMINI_API_KEY") or "").strip()
    return ""


def _poligono_pequeno(geojson: Any) -> list[list[float]] | None:
    """Extrae el anillo exterior de un polígono pequeño, en orden [latitud, longitud]."""
    if not isinstance(geojson, dict):
        return None
    try:
        geometria = shape(geojson)
        if isinstance(geometria, MultiPolygon):
            geometria = max(geometria.geoms, key=lambda poligono: poligono.area, default=None)
        if not isinstance(geometria, Polygon) or geometria.is_empty or not geometria.is_valid:
            return None
        if geometria.bounds[2] - geometria.bounds[0] > 0.003 or geometria.bounds[3] - geometria.bounds[1] > 0.003:
            return None
        simplificada = geometria.simplify(0.00000004, preserve_topology=True)
        anillo = list(simplificada.exterior.coords)
        if len(anillo) < 4 or len(anillo) > 2500:
            return None
        return [[float(lat), float(lon)] for lon, lat in anillo]
    except Exception:
        return None


def buscar_ubicaciones(consulta: str) -> list[dict[str, Any]]:
    """Ejecuta una búsqueda explícita (sin autocompletado) y limita Nominatim a 1 req/s."""
    global _ULTIMA_CONSULTA_NOMINATIM

    texto = " ".join(consulta.split())
    if len(texto) < 3:
        raise ErrorGeneradorEscenario("Escribe al menos 3 caracteres para buscar una ubicación.")
    if len(texto) > 180:
        raise ErrorGeneradorEscenario("La búsqueda no puede superar 180 caracteres.")
    clave_cache = texto.casefold()
    if clave_cache in _CACHE_BUSQUEDAS:
        return [dict(x) for x in _CACHE_BUSQUEDAS[clave_cache]]

    url = os.environ.get("HELIOGEN_NOMINATIM_URL", URL_NOMINATIM_DEFECTO).strip() or URL_NOMINATIM_DEFECTO
    with _CACHE_LOCK:
        if clave_cache in _CACHE_BUSQUEDAS:
            return [dict(x) for x in _CACHE_BUSQUEDAS[clave_cache]]
        espera = 1.05 - (time.monotonic() - _ULTIMA_CONSULTA_NOMINATIM)
        if espera > 0:
            time.sleep(espera)
        _ULTIMA_CONSULTA_NOMINATIM = time.monotonic()
        try:
            respuesta = requests.get(
                url,
                params={
                    "q": texto,
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "extratags": 1,
                    "polygon_geojson": 1,
                    "limit": 5,
                },
                headers={"User-Agent": USER_AGENT_NOMINATIM},
                timeout=15,
            )
            respuesta.raise_for_status()
            datos = respuesta.json()
        except (requests.RequestException, ValueError) as exc:
            raise ErrorGeneradorEscenario("No se pudo consultar el servicio de búsqueda de OpenStreetMap.") from exc

        resultados: list[dict[str, Any]] = []
        for item in datos if isinstance(datos, list) else []:
            try:
                latitud = float(item["lat"])
                longitud = float(item["lon"])
                place_id = str(item["place_id"])
            except (KeyError, TypeError, ValueError):
                continue
            resultado = {
                "place_id": place_id,
                "nombre": str(item.get("name") or item.get("display_name") or texto),
                "direccion": str(item.get("display_name") or texto),
                "latitud": latitud,
                "longitud": longitud,
                "categoria": str(item.get("category") or item.get("class") or "lugar"),
                "tipo": str(item.get("type") or "ubicacion"),
                "pais": str((item.get("address") or {}).get("country") or ""),
                "codigo_pais": str((item.get("address") or {}).get("country_code") or "").lower(),
                "poligono_latlon": _poligono_pequeno(item.get("geojson")),
            }
            resultados.append(resultado)
            _CACHE_LUGARES[place_id] = resultado

        if len(_CACHE_BUSQUEDAS) >= _TAMANO_MAXIMO_CACHE:
            _CACHE_BUSQUEDAS.pop(next(iter(_CACHE_BUSQUEDAS)))
        _CACHE_BUSQUEDAS[clave_cache] = resultados
        while len(_CACHE_LUGARES) > _TAMANO_MAXIMO_CACHE:
            _CACHE_LUGARES.pop(next(iter(_CACHE_LUGARES)))
        return [dict(x) for x in resultados]


def _limpiar_id(texto: str) -> str:
    normalizado = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalizado.lower()).strip("-")
    return slug[:44] or "sitio-solar"


def _poligono_rectangular(latitud: float, longitud: float, largo_m: float, ancho_m: float) -> list[list[float]]:
    coseno = max(0.01, abs(math.cos(math.radians(latitud))))
    delta_lat = ancho_m / 111_320.0
    delta_lon = largo_m / (111_320.0 * coseno)
    return [
        [latitud - delta_lat / 2, longitud - delta_lon / 2],
        [latitud - delta_lat / 2, longitud + delta_lon / 2],
        [latitud + delta_lat / 2, longitud + delta_lon / 2],
        [latitud + delta_lat / 2, longitud - delta_lon / 2],
        [latitud - delta_lat / 2, longitud - delta_lon / 2],
    ]


def _generar_datos_ia(
    clave: str,
    lugar: dict[str, Any],
    tipo_sitio: str,
    demanda_usuario: float | None,
) -> dict[str, Any]:
    esquema = {
        "type": "object",
        "properties": {
            "demanda_diaria_kwh_dia": {"type": "number"},
            "resumen_perfil": {"type": "string"},
            "zona_horaria_iana": {"type": "string"},
            "supuestos": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["demanda_diaria_kwh_dia", "resumen_perfil", "zona_horaria_iana", "supuestos"],
        "propertyOrdering": ["demanda_diaria_kwh_dia", "resumen_perfil", "zona_horaria_iana", "supuestos"],
    }
    demanda_indicada = (
        f"El usuario proporcionó {demanda_usuario} kWh/día: conserva exactamente ese valor."
        if demanda_usuario is not None
        else "Propón un consumo diario orientativo para esa clase de sitio, explicando que es una estimación y no una medición."
    )
    prompt = (
        "Devuelve únicamente un objeto JSON conforme al esquema. Preparas un borrador de escenario fotovoltaico. "
        "No inventes coordenadas, límites de terreno, edificios, obstáculos, precios ni fuentes consultadas. "
        "La aplicación aporta la ubicación y las geometrías por separado; tú estimas solo el consumo si falta y sugieres "
        "la zona horaria IANA más probable a partir de la dirección. No afirmes que la demanda fue medida ni que "
        "inspeccionaste el sitio. Indica en supuestos que la demanda y la zona horaria deben confirmarse.\n"
        f"Ubicación: {lugar['direccion']}\nTipo de instalación: {tipo_sitio}\n"
        f"Coordenadas WGS84: {lugar['latitud']}, {lugar['longitud']}\n"
        f"País detectado: {lugar.get('pais') or 'desconocido'}\n{demanda_indicada}"
    )
    modelo = os.environ.get("GEMINI_MODEL", MODELO_GEMINI).strip() or MODELO_GEMINI
    try:
        respuesta = requests.post(
            URL_GEMINI.format(modelo=modelo),
            headers={"x-goog-api-key": clave, "Content-Type": "application/json"},
            json={
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "responseMimeType": "application/json",
                    "responseJsonSchema": esquema,
                },
            },
            timeout=45,
        )
    except requests.RequestException as exc:
        raise ErrorGeneradorEscenario("No se pudo conectar con Gemini. Revisa tu conexión e inténtalo de nuevo.") from exc

    if respuesta.status_code == 429:
        raise ErrorGeneradorEscenario("Gemini alcanzó el límite de solicitudes de la cuota disponible. Inténtalo más tarde.")
    if respuesta.status_code in (400, 401, 403):
        raise ErrorGeneradorEscenario("Gemini rechazó la solicitud. Revisa que GEMINI_API_KEY sea válida y tenga acceso a este modelo.")
    if not respuesta.ok:
        raise ErrorGeneradorEscenario(f"Gemini no pudo generar el borrador (HTTP {respuesta.status_code}).")

    try:
        candidatos = respuesta.json().get("candidates") or []
        partes = (candidatos[0].get("content") or {}).get("parts") or []
        texto = next(str(parte["text"]) for parte in partes if parte.get("text"))
        resultado = json.loads(texto)
        demanda = float(resultado["demanda_diaria_kwh_dia"])
        if not math.isfinite(demanda) or not 0.1 <= demanda <= 10_000:
            raise ValueError("demanda fuera de rango")
        zona = str(resultado["zona_horaria_iana"]).strip()
        ZoneInfo(zona)
        supuestos = resultado.get("supuestos")
        if not isinstance(supuestos, list):
            supuestos = []
        return {
            "demanda_diaria_kwh_dia": demanda_usuario if demanda_usuario is not None else demanda,
            "resumen_perfil": str(resultado["resumen_perfil"])[:600],
            "zona_horaria_iana": zona,
            "supuestos": [str(x)[:300] for x in supuestos[:8]],
            "modelo": modelo,
        }
    except (KeyError, IndexError, TypeError, ValueError, StopIteration) as exc:
        raise ErrorGeneradorEscenario("Gemini devolvió una respuesta que no se pudo validar como borrador de escenario.") from exc


def generar_borrador_escenario(
    *,
    place_id: str,
    tipo_sitio: str,
    anio: int,
    largo_m: float,
    ancho_m: float,
    demanda_usuario: float | None,
    reglas_costo_base: list[dict[str, Any]],
) -> dict[str, Any]:
    lugar = _CACHE_LUGARES.get(str(place_id))
    if lugar is None:
        raise ErrorGeneradorEscenario("La ubicación expiró. Búscala de nuevo y selecciona un resultado.")
    clave = obtener_clave_gemini()
    if not clave:
        raise ErrorGeneradorEscenario("Falta GEMINI_API_KEY en el archivo .env. Agrégala y reinicia el servicio.")

    datos_ia = _generar_datos_ia(clave, lugar, tipo_sitio, demanda_usuario)
    fecha = date.today().isoformat()
    identificador_sitio = f"SITIO-{lugar['place_id']}"
    id_escenario = f"{_limpiar_id(lugar['nombre'])}-{lugar['place_id']}"
    poligono = lugar.get("poligono_latlon")
    if poligono:
        fuente_zona = "Contorno de OpenStreetMap/Nominatim asociado al resultado; revisar el área utilizable en sitio."
        nota_zona = "El contorno cartográfico es una referencia, no confirma que toda la superficie esté disponible para paneles."
    else:
        poligono = _poligono_rectangular(lugar["latitud"], lugar["longitud"], largo_m, ancho_m)
        fuente_zona = f"Rectángulo provisional de {largo_m:g} × {ancho_m:g} m centrado en la ubicación; dimensiones por confirmar."
        nota_zona = "La superficie se generó con dimensiones provisionales; confirmar y editar el polígono antes de optimizar."

    costo_preparacion = next(
        (float(r.get("tarifa_MXN", 0)) for r in reglas_costo_base if r.get("concepto") == "preparacion_terreno"),
        0.0,
    )
    reglas = [
        {
            "id": f"RC-IA-{idx + 1}",
            "concepto": str(regla.get("concepto") or "costo"),
            "tarifa_MXN": float(regla.get("tarifa_MXN", 0)),
            "unidad": str(regla.get("unidad") or "por proyecto"),
            "calidad": "estimado",
            "fuente": "Base de conocimiento local de HelioGen; valor de referencia estimado.",
            "fecha": fecha,
        }
        for idx, regla in enumerate(reglas_costo_base)
    ]
    advertencias = [
        nota_zona,
        "No se levantaron obstáculos ni alturas automáticamente; agrégalos o confirma que no existen antes de confiar en el sombreado.",
        "La demanda y la zona horaria sugeridas por IA son estimaciones. Contrástalas con consumo medido y hora local del sitio.",
        "Los costos provienen de valores estimados de la base de conocimiento de HelioGen, no de cotizaciones locales.",
    ]
    advertencias.extend(datos_ia["supuestos"])

    escenario = {
        "escenario": {
            "id": id_escenario,
            "sitio_id": identificador_sitio,
            "anio": int(anio),
            "N_max": None,
            "celda_m": 0.5,
            "eta_fija": 0.85,
            "separacion_filas_m": 0.5,
            "pasillo_m": 0.8,
            "moneda": "MXN",
            "fecha_base": fecha,
        },
        "sitio": {
            "id": identificador_sitio,
            "nombre": lugar["nombre"],
            "tipo_uso": tipo_sitio,
            "latitud": lugar["latitud"],
            "longitud": lugar["longitud"],
            "lat0": lugar["latitud"],
            "lon0": lugar["longitud"],
            "zona_horaria": datos_ia["zona_horaria_iana"],
            "albedo": 0.2,
            "fuente": "Geocodificación puntual de OpenStreetMap/Nominatim; resultado seleccionado por el usuario.",
            "fecha": fecha,
        },
        "zona_terreno": [
            {
                "id": "Z-AREA-CANDIDATA",
                "sitio_id": identificador_sitio,
                "poligono_latlon": poligono,
                "clase": "permitida",
                "tarifa_preparacion_MXN_m2": costo_preparacion,
                "fuente": fuente_zona,
                "fecha": fecha,
            }
        ],
        "obstaculo": [],
        "perfil_demanda": {
            "id": f"DEM-{lugar['place_id']}",
            "sitio_id": identificador_sitio,
            "D_dia_kWh_dia": datos_ia["demanda_diaria_kwh_dia"],
            "fuente": (
                "Dato proporcionado por el usuario."
                if demanda_usuario is not None
                else f"Estimación indicativa de Gemini ({datos_ia['modelo']}); revisar con consumo medido."
            ),
            "fecha": fecha,
            "descripcion": datos_ia["resumen_perfil"],
        },
        "regla_costo": reglas,
        "serie_meteorologica": None,
        "nota": (
            f"Borrador asistido por Gemini para {tipo_sitio}. "
            "La ubicación proviene de OpenStreetMap/Nominatim; área, demanda y costos deben revisarse."
        ),
        "generacion_ia": {
            "proveedor": "Google Gemini API",
            "modelo": datos_ia["modelo"],
            "fecha": fecha,
            "supuestos": datos_ia["supuestos"],
            "advertencias": advertencias,
        },
    }
    return {"escenario": escenario, "advertencias": advertencias, "modelo": datos_ia["modelo"]}
