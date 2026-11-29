"""Definición de endpoints FastAPI locales para HelioGen (Fase 4)."""

from __future__ import annotations

import copy
import json
import os
import socket
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable

from fastapi import Body, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from dotenv import dotenv_values
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry

from heliogen.datos import (
    ErrorConexionMapa,
    ErrorConexionNasaPower,
    ErrorIntegridadDatos,
    agregar_modelo_catalogo,
    cargar_escenario,
    cargar_metadatos_mapa,
    crear_escenario,
    descargar_serie_nasa_power,
    eliminar_escenario,
    eliminar_modelo_catalogo,
    guardar_mapa_zona,
    listar_escenarios,
    listar_modelos_catalogo,
    modificar_escenario,
    modificar_modelo_catalogo,
    ruta_tesela_local,
)
from heliogen.datos.catalogo import (
    RUTA_BASE_CONOCIMIENTO_POR_DEFECTO,
    RUTA_CATALOGO_POR_DEFECTO,
)
from heliogen.datos.escenarios import DIR_ESCENARIOS_POR_DEFECTO
from heliogen.evaluacion import construir_terreno, latlon_a_local
from heliogen.evolutivo import cargar_parametros_nsga2
from heliogen.servicios.generador_escenario_ia import (
    MODELO_GEMINI,
    ErrorGeneradorEscenario,
    buscar_ubicaciones,
    generar_borrador_escenario,
    obtener_clave_gemini,
)

from .gestor_ejecuciones import GestorEjecuciones

DIR_FRONTEND_POR_DEFECTO = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


def _verificar_internet_por_defecto(timeout: float = 1.5) -> bool:
    """Comprueba conectividad básica hacia el host de NASA POWER sin lanzar excepciones."""
    try:
        with socket.create_connection(("power.larc.nasa.gov", 443), timeout=timeout):
            return True
    except OSError:
        return False


def _obtener_version_datos(ruta_base: Path, ruta_cat: Path) -> str:
    for ruta in (ruta_base, ruta_cat):
        if ruta.is_file():
            try:
                datos = json.loads(ruta.read_text(encoding="utf-8"))
                if isinstance(datos, dict) and datos.get("documento"):
                    return str(datos["documento"])
            except json.JSONDecodeError:
                pass
    return "HelioGen v2"


def _obtener_fecha_ultima_descarga(dir_escenarios: Path) -> str | None:
    if not dir_escenarios.exists():
        return None
    fechas: list[str] = []
    for carpeta in dir_escenarios.iterdir():
        if not carpeta.is_dir():
            continue
        for nombre in ("serie_meteorologica.json", "escenario.json"):
            archivo = carpeta / nombre
            if not archivo.is_file():
                continue
            try:
                datos = json.loads(archivo.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
            serie = datos if nombre == "serie_meteorologica.json" else datos.get("serie_meteorologica")
            if isinstance(serie, dict) and serie.get("fecha_descarga"):
                fechas.append(str(serie["fecha_descarga"]))
    return max(fechas) if fechas else None


def _geometria_a_poligonos_xy(geom: BaseGeometry) -> list[list[list[float]]]:
    """Convierte Polygon o MultiPolygon de Shapely a listas de anillos exteriores [[x, y], ...]."""
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [[[float(x), float(y)] for x, y in geom.exterior.coords]]
    if isinstance(geom, MultiPolygon):
        return [[[float(x), float(y)] for x, y in poly.exterior.coords] for poly in geom.geoms if not poly.is_empty]
    return []


def crear_app(
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
    ruta_base_conocimiento: str | Path = RUTA_BASE_CONOCIMIENTO_POR_DEFECTO,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    verificar_conexion: Callable[[], bool] | None = None,
    descargador_serie: Callable[..., dict[str, Any]] | None = None,
    descargador_mapa: Callable[..., dict[str, Any]] | None = None,
    directorio_frontend: str | Path | None = DIR_FRONTEND_POR_DEFECTO,
) -> FastAPI:
    """Crea y configura la aplicación FastAPI local con las rutas de HelioGen."""
    ruta_cat = Path(ruta_catalogo)
    ruta_base = Path(ruta_base_conocimiento)
    dir_esc = Path(directorio_escenarios)
    check_net = verificar_conexion or _verificar_internet_por_defecto
    fn_descarga = descargador_serie or descargar_serie_nasa_power
    fn_descarga_mapa = descargador_mapa or guardar_mapa_zona
    gestor = GestorEjecuciones(dir_esc, ruta_base_conocimiento=ruta_base)

    app = FastAPI(
        title="HelioGen API",
        description="API local para gestión de catálogo, escenarios, series meteorológicas y optimización NSGA-II.",
        version="0.1.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:8000", "http://127.0.0.1:8000", "http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(ErrorIntegridadDatos)
    async def _manejar_error_integridad(_request: Any, exc: ErrorIntegridadDatos) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.exception_handler(ErrorConexionNasaPower)
    async def _manejar_error_conexion(_request: Any, exc: ErrorConexionNasaPower) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.exception_handler(ErrorConexionMapa)
    async def _manejar_error_conexion_mapa(_request: Any, exc: ErrorConexionMapa) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.exception_handler(FileNotFoundError)
    async def _manejar_no_encontrado(_request: Any, exc: FileNotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(KeyError)
    async def _manejar_clave_no_encontrada(_request: Any, exc: KeyError) -> JSONResponse:
        mensaje = exc.args[0] if exc.args else str(exc)
        return JSONResponse(status_code=404, content={"detail": str(mensaje)})

    @app.exception_handler(FileExistsError)
    async def _manejar_duplicado(_request: Any, exc: FileExistsError) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(ValueError)
    async def _manejar_valor_invalido(_request: Any, exc: ValueError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.get("/api/configuracion/mapa")
    def api_configuracion_mapa() -> JSONResponse:
        # Es una clave de SDK público: se entrega al navegador, nunca se registra.
        archivo = Path(__file__).resolve().parents[2] / ".env"
        valores = dotenv_values(archivo, encoding="utf-8-sig") if archivo.is_file() else {}
        clave = os.environ.get("SHADEMAP_API_KEY", valores.get("SHADEMAP_API_KEY") or "").strip()
        return JSONResponse({"shademap_api_key": clave}, headers={"Cache-Control": "no-store"})

    @app.get("/api/configuracion/generador-escenarios")
    def api_configuracion_generador_escenarios() -> JSONResponse:
        # Informa solo si hay una clave; nunca devuelve GEMINI_API_KEY al cliente.
        return JSONResponse(
            {
                "gemini_disponible": bool(obtener_clave_gemini()),
                "modelo": os.environ.get("GEMINI_MODEL", MODELO_GEMINI),
                "busqueda": "OpenStreetMap Nominatim",
            },
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/ubicaciones/buscar")
    def api_buscar_ubicaciones(q: str = Query(min_length=3, max_length=180)) -> list[dict[str, Any]]:
        try:
            return buscar_ubicaciones(q)
        except ErrorGeneradorEscenario as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    @app.post("/api/escenarios/generar-ia")
    def api_generar_escenario_ia(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if not obtener_clave_gemini():
            raise HTTPException(
                status_code=503,
                detail="Falta GEMINI_API_KEY en el archivo .env. Agrégala y reinicia el servicio.",
            )
        try:
            place_id = str(payload.get("place_id") or "").strip()
            tipo_sitio = str(payload.get("tipo_sitio") or "").strip()
            if not place_id:
                raise ErrorGeneradorEscenario("Busca y selecciona una ubicación antes de generar el escenario.")
            if len(tipo_sitio) < 2 or len(tipo_sitio) > 80:
                raise ErrorGeneradorEscenario("Selecciona el tipo de instalación para estimar la demanda.")

            def numero(campo: str, defecto: float, minimo: float, maximo: float) -> float:
                try:
                    valor = float(payload.get(campo, defecto))
                except (TypeError, ValueError) as exc:
                    raise ErrorGeneradorEscenario(f"El campo {campo} debe ser numérico.") from exc
                if not (minimo <= valor <= maximo):
                    raise ErrorGeneradorEscenario(f"El campo {campo} debe estar entre {minimo:g} y {maximo:g}.")
                return valor

            anio = int(numero("anio", 2025, 1981, date.today().year))
            largo_m = numero("largo_m", 12, 2, 500)
            ancho_m = numero("ancho_m", 9, 2, 500)
            demanda = payload.get("demanda_diaria_kwh_dia")
            demanda_usuario = None if demanda in (None, "") else numero("demanda_diaria_kwh_dia", 0, 0.1, 10_000)
            base = json.loads(ruta_base.read_text(encoding="utf-8")) if ruta_base.is_file() else {}
            borrador = generar_borrador_escenario(
                place_id=place_id,
                tipo_sitio=tipo_sitio,
                anio=anio,
                largo_m=largo_m,
                ancho_m=ancho_m,
                demanda_usuario=demanda_usuario,
                reglas_costo_base=base.get("reglas_costo_estimadas") or [],
            )
            identificador = borrador["escenario"]["escenario"]["id"]
            base_id = identificador
            sufijo = 2
            while (dir_esc / identificador / "escenario.json").exists():
                identificador = f"{base_id}-{sufijo}"
                sufijo += 1
            borrador["escenario"]["escenario"]["id"] = identificador
            return borrador
        except ErrorGeneradorEscenario as exc:
            mensaje = str(exc)
            codigo = 503 if "GEMINI_API_KEY" in mensaje else 502
            raise HTTPException(status_code=codigo, detail=mensaje) from exc
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.get("/api/estado")
    def obtener_estado() -> dict[str, Any]:
        params_nsga2 = cargar_parametros_nsga2(ruta_base=ruta_base) if ruta_base.is_file() else {}
        return {
            "en_linea": bool(check_net()),
            "version_datos": _obtener_version_datos(ruta_base, ruta_cat),
            "fecha_ultima_descarga": _obtener_fecha_ultima_descarga(dir_esc),
            "parametros_nsga2": params_nsga2,
        }

    # --- Catálogo ---
    @app.get("/api/catalogo")
    def api_listar_catalogo() -> list[dict[str, Any]]:
        return listar_modelos_catalogo(ruta_cat)

    @app.post("/api/catalogo", status_code=201)
    def api_agregar_modelo(
        payload: dict[str, Any] = Body(...),
        calcular_precio_referencia: bool = Query(default=False),
    ) -> dict[str, Any]:
        modelo = copy.deepcopy(payload)
        calc_flag = bool(modelo.pop("calcular_precio_referencia", calcular_precio_referencia))
        return agregar_modelo_catalogo(
            modelo,
            ruta_catalogo=ruta_cat,
            calcular_precio_referencia=calc_flag,
        )

    @app.put("/api/catalogo/{modelo_id}")
    def api_modificar_modelo(
        modelo_id: str,
        payload: dict[str, Any] = Body(...),
        calcular_precio_referencia: bool = Query(default=False),
    ) -> dict[str, Any]:
        cambios = copy.deepcopy(payload)
        calc_flag = bool(cambios.pop("calcular_precio_referencia", calcular_precio_referencia))
        return modificar_modelo_catalogo(
            modelo_id,
            cambios,
            ruta_catalogo=ruta_cat,
            calcular_precio_referencia=calc_flag,
        )

    @app.delete("/api/catalogo/{modelo_id}")
    def api_eliminar_modelo(modelo_id: str) -> dict[str, Any]:
        eliminar_modelo_catalogo(modelo_id, ruta_catalogo=ruta_cat)
        return {"eliminado": True, "id": modelo_id}

    # --- Escenarios ---
    @app.get("/api/escenarios")
    def api_listar_escenarios() -> list[dict[str, Any]]:
        escenarios = listar_escenarios(dir_esc)
        resultado: list[dict[str, Any]] = []
        for esc in escenarios:
            esc_id = esc["escenario"]["id"]
            ruta_serie = dir_esc / esc_id / "serie_meteorologica.json"
            tiene_serie = esc.get("serie_meteorologica") is not None or ruta_serie.is_file()
            fecha_descarga = None
            if isinstance(esc.get("serie_meteorologica"), dict):
                fecha_descarga = esc["serie_meteorologica"].get("fecha_descarga")
            elif ruta_serie.is_file():
                try:
                    serie_json = json.loads(ruta_serie.read_text(encoding="utf-8"))
                    fecha_descarga = serie_json.get("fecha_descarga")
                except json.JSONDecodeError:
                    pass
            resumen = copy.deepcopy(esc)
            resumen["tiene_serie"] = bool(tiene_serie)
            resumen["fecha_descarga_serie"] = fecha_descarga
            meta_mapa = cargar_metadatos_mapa(esc_id, directorio_escenarios=dir_esc)
            resumen["tiene_mapa_guardado"] = meta_mapa is not None
            resumen["fecha_descarga_mapa"] = meta_mapa.get("fecha_descarga") if meta_mapa else None
            resultado.append(resumen)
        return resultado

    @app.post("/api/escenarios", status_code=201)
    def api_crear_escenario(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
        return crear_escenario(
            payload,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
        )

    @app.get("/api/escenarios/{escenario_id}")
    def api_obtener_escenario(escenario_id: str) -> dict[str, Any]:
        return cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
        )

    @app.put("/api/escenarios/{escenario_id}")
    def api_modificar_escenario(
        escenario_id: str,
        payload: dict[str, Any] = Body(...),
    ) -> dict[str, Any]:
        return modificar_escenario(
            escenario_id,
            payload,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
        )

    @app.delete("/api/escenarios/{escenario_id}")
    def api_eliminar_escenario(escenario_id: str) -> dict[str, Any]:
        eliminar_escenario(escenario_id, directorio_escenarios=dir_esc)
        return {"eliminado": True, "id": escenario_id}

    # --- Serie meteorológica NASA POWER ---
    @app.post("/api/escenarios/{escenario_id}/serie")
    def api_descargar_serie(
        escenario_id: str,
        payload: dict[str, Any] | None = Body(default=None),
    ) -> dict[str, Any]:
        esc = cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
            adjuntar_serie=False,
        )
        if not check_net():
            raise ErrorConexionNasaPower(
                "Sin conexión a internet: se necesita red para consultar NASA POWER. "
                "Se conservan los datos y series guardadas previamente en disco."
            )
        anio = (payload or {}).get("anio") if payload else None
        if anio is None:
            anio = (esc.get("escenario") or {}).get("anio")
        if anio is None:
            raise HTTPException(
                status_code=422,
                detail="Debe especificarse el año ('anio') en el cuerpo o en el escenario para descargar la serie.",
            )

        serie = fn_descarga(
            esc["sitio"],
            int(anio),
            escenario_id=escenario_id,
            directorio_escenarios=dir_esc,
        )
        return {
            "escenario_id": escenario_id,
            "anio": int(anio),
            "fuente": serie.get("fuente"),
            "fecha_descarga": serie.get("fecha_descarga"),
            "total_horas": len(serie.get("horas") or []),
            "serie_meteorologica": serie,
        }

    # --- Mapa en coordenadas locales ---
    @app.get("/api/escenarios/{escenario_id}/mapa")
    def api_mapa_escenario(
        escenario_id: str,
        incluir_celdas: bool = Query(default=False),
    ) -> dict[str, Any]:
        esc = cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
        )
        terreno = construir_terreno(esc)

        respuesta: dict[str, Any] = {
            "escenario_id": escenario_id,
            "sitio": {
                "id": esc["sitio"].get("id"),
                "nombre": esc["sitio"].get("nombre"),
                "latitud": esc["sitio"].get("latitud"),
                "longitud": esc["sitio"].get("longitud"),
                "lat0": terreno.lat0,
                "lon0": terreno.lon0,
                "zona_horaria": esc["sitio"].get("zona_horaria", "America/Mexico_City"),
            },
            "celda_m": terreno.celda_m,
            "n_columnas": terreno.n_columnas,
            "n_filas": terreno.n_filas,
            "limites_m": {
                "x0": terreno.x0,
                "y0": terreno.y0,
                "xmax": terreno.xmax,
                "ymax": terreno.ymax,
            },
            "area_permitida_m2": terreno.area_permitida_m2,
            "N_max": terreno.n_max,
            "predio": _geometria_a_poligonos_xy(terreno.predio),
            "zonas": [
                {
                    "id": z.id,
                    "clase": z.clase,
                    "tarifa_preparacion_MXN_m2": z.tarifa_preparacion_MXN_m2,
                    "poligonos_xy": _geometria_a_poligonos_xy(z.poligono),
                }
                for z in terreno.zonas
            ],
            "obstaculos": [
                {
                    "id": o.id,
                    "tipo": o.tipo,
                    "altura_m": o.altura_m,
                    "protegido": o.protegido,
                    "cargo_MXN": o.cargo_MXN,
                    "poligonos_xy": _geometria_a_poligonos_xy(o.poligono),
                }
                for o in terreno.obstaculos
            ],
            "total_celdas_candidatas": len(terreno.celdas_candidatas),
        }

        meta_mapa = cargar_metadatos_mapa(escenario_id, directorio_escenarios=dir_esc)
        if meta_mapa is not None:
            teselas_por_zoom: dict[str, list[dict[str, Any]]] = {}
            for t in meta_mapa.get("teselas") or []:
                z_str = str(t["z"])
                t_sur, t_oeste, t_norte, t_este = t["bounds_latlon"]
                x_min_m, y_min_m = latlon_a_local(t_sur, t_oeste, terreno.lat0, terreno.lon0)
                x_max_m, y_max_m = latlon_a_local(t_norte, t_este, terreno.lat0, terreno.lon0)
                teselas_por_zoom.setdefault(z_str, []).append(
                    {
                        "z": int(t["z"]),
                        "x": int(t["x"]),
                        "y": int(t["y"]),
                        "x_min": x_min_m,
                        "y_min": y_min_m,
                        "x_max": x_max_m,
                        "y_max": y_max_m,
                        "url": f"/api/escenarios/{escenario_id}/mapa/tiles/{t['z']}/{t['x']}/{t['y']}.png",
                    }
                )
            respuesta["mapa_guardado"] = {
                "disponible": True,
                "fuente": meta_mapa.get("fuente"),
                "fecha_descarga": meta_mapa.get("fecha_descarga"),
                "zooms": meta_mapa.get("zooms", []),
                "total_teselas": meta_mapa.get("total_teselas", 0),
                "teselas_por_zoom": teselas_por_zoom,
            }
        else:
            respuesta["mapa_guardado"] = {"disponible": False}

        if incluir_celdas:
            respuesta["celdas_candidatas"] = [
                {
                    "columna": c.columna,
                    "fila": c.fila,
                    "x": c.x,
                    "y": c.y,
                    "clase": c.clase,
                }
                for c in sorted(terreno.celdas_candidatas.values(), key=lambda item: (item.columna, item.fila))
            ]

        return respuesta

    @app.post("/api/escenarios/{escenario_id}/mapa/guardar")
    def api_guardar_mapa_zona(escenario_id: str) -> dict[str, Any]:
        esc = cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
            adjuntar_serie=False,
        )
        if not check_net():
            raise ErrorConexionMapa(
                "Sin conexión a internet: se necesita red para descargar las teselas de OpenStreetMap. "
                "El mapa se sigue dibujando con los polígonos locales guardados."
            )
        return fn_descarga_mapa(
            esc=esc,
            escenario_id=escenario_id,
            directorio_escenarios=dir_esc,
        )

    @app.get("/api/escenarios/{escenario_id}/mapa/tiles/{z}/{x}/{y}.png")
    def api_obtener_tesela_mapa(escenario_id: str, z: int, x: int, y: int) -> FileResponse:
        ruta_png = ruta_tesela_local(
            escenario_id,
            z,
            x,
            y,
            directorio_escenarios=dir_esc,
        )
        return FileResponse(ruta_png, media_type="image/png")

    @app.post("/api/escenarios/{escenario_id}/actualizar-datos")
    def api_actualizar_datos(
        escenario_id: str,
        payload: dict[str, Any] | None = Body(default=None),
    ) -> dict[str, Any]:
        esc = cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
            adjuntar_serie=False,
        )
        if not check_net():
            raise ErrorConexionNasaPower(
                "Sin conexión a internet: no es posible actualizar datos externos. "
                "Se siguen utilizando la serie y fichas del catálogo guardadas localmente."
            )

        cuerpo = payload or {}
        actualizar_serie = bool(cuerpo.get("actualizar_serie", True))
        actualizar_catalogo = bool(cuerpo.get("actualizar_catalogo", False))
        modelos_objetivo = cuerpo.get("modelos_catalogo")
        anio = cuerpo.get("anio") or (esc.get("escenario") or {}).get("anio")

        resumen_serie = None
        if actualizar_serie:
            if anio is None:
                raise HTTPException(
                    status_code=422,
                    detail="Debe especificarse el año ('anio') en el escenario o en la petición para actualizar la serie.",
                )
            serie = fn_descarga(
                esc["sitio"],
                int(anio),
                escenario_id=escenario_id,
                directorio_escenarios=dir_esc,
            )
            resumen_serie = {
                "anio": int(anio),
                "fuente": serie.get("fuente"),
                "fecha_descarga": serie.get("fecha_descarga"),
                "total_horas": len(serie.get("horas") or []),
            }

        modelos_actualizados: list[dict[str, Any]] = []
        modelos_conservados: list[dict[str, Any]] = []
        if actualizar_catalogo:
            hoy = datetime.now(timezone.utc).date().isoformat()
            catalogo_actual = listar_modelos_catalogo(ruta_cat)
            ids_objetivo = (
                set(modelos_objetivo)
                if isinstance(modelos_objetivo, list) and len(modelos_objetivo) > 0
                else {m["id"] for m in catalogo_actual}
            )
            for modelo in catalogo_actual:
                mid = modelo["id"]
                if mid in ids_objetivo:
                    actualizado = modificar_modelo_catalogo(
                        mid,
                        {"fecha": hoy},
                        ruta_catalogo=ruta_cat,
                    )
                    modelos_actualizados.append(
                        {"id": mid, "fuente": actualizado["fuente"], "fecha": actualizado["fecha"]}
                    )
                else:
                    modelos_conservados.append(
                        {"id": mid, "fuente": modelo["fuente"], "fecha": modelo["fecha"]}
                    )

        return {
            "escenario_id": escenario_id,
            "serie_actualizada": resumen_serie,
            "modelos_actualizados": modelos_actualizados,
            "modelos_conservados": modelos_conservados,
        }

    # --- Ejecuciones de NSGA-II ---
    @app.post("/api/escenarios/{escenario_id}/ejecutar", status_code=202)
    def api_ejecutar_escenario(
        escenario_id: str,
        payload: dict[str, Any] | None = Body(default=None),
    ) -> dict[str, Any]:
        esc = cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=True,
        )
        if "catalogo" not in esc:
            esc["catalogo"] = listar_modelos_catalogo(ruta_cat)

        cuerpo = payload or {}
        parametros = cuerpo.get("parametros")
        semilla = cuerpo.get("semilla", 42)
        modo = str(cuerpo.get("modo", "n_variable"))
        sincrono = bool(cuerpo.get("sincrono", False))

        ejecucion = gestor.lanzar_ejecucion(
            escenario=esc,
            escenario_id=escenario_id,
            parametros=parametros,
            semilla=semilla,
            modo=modo,
            sincrono=sincrono,
        )
        return {
            "id": ejecucion["id"],
            "escenario_id": ejecucion["escenario_id"],
            "estado": ejecucion["estado"],
            "modo": ejecucion["modo"],
        }

    @app.get("/api/ejecuciones/{ejecucion_id}")
    def api_obtener_ejecucion(ejecucion_id: str) -> dict[str, Any]:
        ejecucion = gestor.obtener_ejecucion(ejecucion_id)
        if ejecucion is None:
            raise HTTPException(
                status_code=404,
                detail=f"No se encontró la ejecución '{ejecucion_id}'.",
            )
        return ejecucion

    @app.get("/api/escenarios/{escenario_id}/ejecuciones")
    def api_listar_ejecuciones_escenario(escenario_id: str) -> list[dict[str, Any]]:
        cargar_escenario(
            escenario_id,
            directorio_escenarios=dir_esc,
            ruta_catalogo=ruta_cat,
            requerir_serie=False,
        )
        return gestor.listar_ejecuciones(escenario_id)

    # --- Interfaz web compilada (frontend/dist) ---
    if directorio_frontend is not None:
        dir_front = Path(directorio_frontend)
        index_html = dir_front / "index.html"
        if index_html.is_file():
            assets_dir = dir_front / "assets"
            if assets_dir.is_dir():
                app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

            @app.get("/", include_in_schema=False)
            def servir_inicio() -> FileResponse:
                return FileResponse(index_html)

            @app.get("/{ruta_spa:path}", include_in_schema=False)
            def servir_spa(ruta_spa: str) -> FileResponse:
                if ruta_spa == "api" or ruta_spa.startswith("api/"):
                    raise HTTPException(status_code=404, detail="Ruta de API no encontrada.")
                candidato = (dir_front / ruta_spa).resolve()
                if candidato.is_file() and dir_front.resolve() in candidato.parents:
                    return FileResponse(candidato)
                return FileResponse(index_html)

    return app
