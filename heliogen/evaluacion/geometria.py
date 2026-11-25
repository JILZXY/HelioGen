"""Geometría continua del terreno, cuadrícula, huellas de paneles, área A(X) y sombreado."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Sequence

import numpy as np
from shapely.affinity import translate
from shapely.geometry import Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union
from shapely.prepared import PreparedGeometry, prep

METROS_POR_GRADO_LAT = 111320.0
AREA_PANEL_REF_M2 = 1.998


@dataclass(frozen=True)
class CeldaCandidata:
    """Representa una celda candidata de la cuadrícula."""

    columna: int
    fila: int
    x: float
    y: float
    clase: str


@dataclass(frozen=True)
class ObstaculoLocal:
    """Representa un obstáculo en coordenadas métricas locales."""

    id: str
    poligono: BaseGeometry
    altura_m: float
    protegido: bool
    tipo: str
    cargo_MXN: float


@dataclass(frozen=True)
class ZonaLocal:
    """Representa una zona del terreno en coordenadas métricas locales."""

    id: str
    clase: str
    poligono: BaseGeometry
    tarifa_preparacion_MXN_m2: float | None


@dataclass
class TerrenoCuadriculado:
    """Terreno convertido a metros locales y su cuadrícula de celdas candidatas."""

    lat0: float
    lon0: float
    celda_m: float
    x0: float
    y0: float
    xmax: float
    ymax: float
    n_columnas: int
    n_filas: int
    predio: BaseGeometry
    zona_permitida: BaseGeometry
    zona_condicionada: BaseGeometry
    zona_prohibida: BaseGeometry
    zonas: list[ZonaLocal]
    obstaculos: list[ObstaculoLocal]
    celdas_candidatas: dict[tuple[int, int], CeldaCandidata]
    area_permitida_m2: float
    n_max: int
    predio_prep: PreparedGeometry | None = None
    zona_prohibida_prep: PreparedGeometry | None = None
    predio_es_rectangulo: bool = False
    zona_prohibida_bounds: tuple[float, float, float, float] | None = None
    celdas_ordenadas: list[tuple[tuple[int, int], CeldaCandidata]] | None = None
    offsets_busqueda: list[tuple[int, int]] | None = None


def latlon_a_local(lat: float, lon: float, lat0: float, lon0: float) -> tuple[float, float]:
    """Convierte (lat, lon) WGS84 a metros locales (x este, y norte) con proyección equirectangular."""
    cos_lat0 = math.cos(math.radians(lat0))
    x = (lon - lon0) * METROS_POR_GRADO_LAT * cos_lat0
    y = (lat - lat0) * METROS_POR_GRADO_LAT
    return x, y


def poligono_latlon_a_local(
    poligono_latlon: Sequence[Sequence[float]],
    lat0: float,
    lon0: float,
) -> Polygon:
    """Convierte una lista de vértices [lat, lon] a un polígono Shapely en metros locales."""
    coords = [latlon_a_local(float(pt[0]), float(pt[1]), lat0, lon0) for pt in poligono_latlon]
    poligono = Polygon(coords)
    if not poligono.is_valid:
        poligono = poligono.buffer(0)
    return poligono


def _extraer_geometria_local(
    entidad: dict[str, Any],
    lat0: float,
    lon0: float,
) -> Polygon:
    """Obtiene el polígono local desde poligono_local o poligono_latlon."""
    if entidad.get("poligono_local"):
        poly = Polygon([(float(p[0]), float(p[1])) for p in entidad["poligono_local"]])
        return poly if poly.is_valid else poly.buffer(0)
    if entidad.get("poligono_latlon"):
        return poligono_latlon_a_local(entidad["poligono_latlon"], lat0, lon0)
    raise ValueError(f"La entidad {entidad.get('id', '?')!r} no define poligono_latlon ni poligono_local.")


def construir_terreno(escenario: dict[str, Any]) -> TerrenoCuadriculado:
    """Construye el terreno en coordenadas locales y la cuadrícula de s = 0,5 m (01-modelo.md §3)."""
    sitio = escenario["sitio"]
    meta = escenario.get("escenario") or {}
    lat0 = float(sitio.get("lat0", sitio["latitud"]))
    lon0 = float(sitio.get("lon0", sitio["longitud"]))
    celda_m = float(meta.get("celda_m", 0.5))

    zonas_locales: list[ZonaLocal] = []
    geoms_permitidas: list[BaseGeometry] = []
    geoms_condicionadas: list[BaseGeometry] = []
    geoms_prohibidas: list[BaseGeometry] = []
    todas_geoms: list[BaseGeometry] = []

    for idx, z in enumerate(escenario.get("zona_terreno") or []):
        poly = _extraer_geometria_local(z, lat0, lon0)
        clase = z["clase"]
        tarifa = z.get("tarifa_preparacion_MXN_m2")
        tarifa_val = float(tarifa) if tarifa is not None else None
        zonas_locales.append(
            ZonaLocal(
                id=str(z.get("id", f"Z-{idx}")),
                clase=clase,
                poligono=poly,
                tarifa_preparacion_MXN_m2=tarifa_val,
            )
        )
        todas_geoms.append(poly)
        if clase == "permitida":
            geoms_permitidas.append(poly)
        elif clase == "condicionada":
            geoms_condicionadas.append(poly)
        elif clase == "prohibida":
            geoms_prohibidas.append(poly)

    obstaculos_locales: list[ObstaculoLocal] = []
    for idx, obs in enumerate(escenario.get("obstaculo") or []):
        poly = _extraer_geometria_local(obs, lat0, lon0)
        protegido = bool(obs.get("protegido", False))
        cargo = float(obs.get("cargo_MXN", obs.get("cargo_obstaculo_MXN", 0.0)) or 0.0)
        obstaculos_locales.append(
            ObstaculoLocal(
                id=str(obs.get("id", f"OBS-{idx}")),
                poligono=poly,
                altura_m=float(obs.get("altura_m", 0.0)),
                protegido=protegido,
                tipo=str(obs.get("tipo", "")),
                cargo_MXN=cargo,
            )
        )
        if protegido or obs.get("clase") == "prohibida":
            geoms_prohibidas.append(poly)
        franja = float(obs.get("franja_seguridad_m", 0.0) or 0.0)
        if franja > 0:
            geoms_prohibidas.append(poly.buffer(franja))

    if not todas_geoms:
        raise ValueError("El escenario no contiene polígonos en 'zona_terreno'.")

    predio = unary_union(todas_geoms)
    zona_prohibida = unary_union(geoms_prohibidas) if geoms_prohibidas else Polygon()
    zona_condicionada = (
        unary_union(geoms_condicionadas).difference(zona_prohibida)
        if geoms_condicionadas
        else Polygon()
    )
    zona_permitida = (
        unary_union(geoms_permitidas).difference(zona_prohibida).difference(zona_condicionada)
        if geoms_permitidas
        else Polygon()
    )

    x0, y0, xmax, ymax = predio.bounds
    n_columnas = max(1, int(math.ceil((xmax - x0) / celda_m)))
    n_filas = max(1, int(math.ceil((ymax - y0) / celda_m)))

    celdas_candidatas: dict[tuple[int, int], CeldaCandidata] = {}
    colocaciones_explicitas = escenario.get("colocacion_candidata") or []
    if colocaciones_explicitas:
        for celda in colocaciones_explicitas:
            c = int(celda["columna"])
            f = int(celda["fila"])
            cx = x0 + (c + 0.5) * celda_m
            cy = y0 + (f + 0.5) * celda_m
            clase = str(celda["clase_celda"])
            if clase in ("permitida", "condicionada"):
                pt = Point(cx, cy)
                if predio.covers(pt) and not zona_prohibida.covers(pt):
                    celdas_candidatas[(c, f)] = CeldaCandidata(c, f, cx, cy, clase)
    else:
        for c in range(n_columnas):
            cx = x0 + (c + 0.5) * celda_m
            for f in range(n_filas):
                cy = y0 + (f + 0.5) * celda_m
                pt = Point(cx, cy)
                if not predio.covers(pt) or zona_prohibida.covers(pt):
                    continue
                if zona_condicionada.covers(pt):
                    celdas_candidatas[(c, f)] = CeldaCandidata(c, f, cx, cy, "condicionada")
                elif zona_permitida.covers(pt):
                    celdas_candidatas[(c, f)] = CeldaCandidata(c, f, cx, cy, "permitida")

    area_permitida = float(zona_permitida.union(zona_condicionada).area)
    n_max_cfg = meta.get("N_max")
    n_max = int(n_max_cfg) if n_max_cfg is not None else max(1, int(math.floor(area_permitida / AREA_PANEL_REF_M2)))

    celdas_ordenadas = sorted(celdas_candidatas.items(), key=lambda kv: (kv[0][0], kv[0][1]))
    max_radio = max(n_columnas, n_filas)
    offsets_busqueda = sorted(
        ((dc, df) for dc in range(-max_radio, max_radio + 1) for df in range(-max_radio, max_radio + 1)),
        key=lambda d: (d[0] * d[0] + d[1] * d[1], d[0], d[1]),
    )

    predio_es_rectangulo = abs(float(predio.area) - float(predio.envelope.area)) <= 1e-6
    zona_prohibida_bounds = tuple(float(v) for v in zona_prohibida.bounds) if not zona_prohibida.is_empty else None

    return TerrenoCuadriculado(
        lat0=lat0,
        lon0=lon0,
        celda_m=celda_m,
        x0=float(x0),
        y0=float(y0),
        xmax=float(xmax),
        ymax=float(ymax),
        n_columnas=n_columnas,
        n_filas=n_filas,
        predio=predio,
        zona_permitida=zona_permitida,
        zona_condicionada=zona_condicionada,
        zona_prohibida=zona_prohibida,
        zonas=zonas_locales,
        obstaculos=obstaculos_locales,
        celdas_candidatas=celdas_candidatas,
        area_permitida_m2=area_permitida,
        n_max=n_max,
        predio_prep=prep(predio),
        zona_prohibida_prep=prep(zona_prohibida) if not zona_prohibida.is_empty else None,
        predio_es_rectangulo=predio_es_rectangulo,
        zona_prohibida_bounds=zona_prohibida_bounds,
        celdas_ordenadas=celdas_ordenadas,
        offsets_busqueda=offsets_busqueda,
    )


def area_huella_panel(largo_mm: float, ancho_mm: float, inclinacion_deg: float) -> float:
    """Fórmula (24): a_i = l_mi * w_mi * cos(θ_i) en m²."""
    largo_m = float(largo_mm) / 1000.0
    ancho_m = float(ancho_mm) / 1000.0
    return largo_m * ancho_m * math.cos(math.radians(float(inclinacion_deg)))


def huella_panel(
    centro_x: float,
    centro_y: float,
    largo_mm: float,
    ancho_mm: float,
    azimut_deg: float,
    inclinacion_deg: float,
    margen_m: float = 0.0,
) -> Polygon:
    """Construye el polígono continuo de la huella proyectada P_i (opcionalmente expandido margen_m)."""
    largo_proy = (float(largo_mm) / 1000.0) * max(0.0, math.cos(math.radians(float(inclinacion_deg))))
    ancho_m = float(ancho_mm) / 1000.0

    # Si inclinación es 90°, la proyección teórica tiene grosor 0; se evita polígono degenerado mínimo para intersección
    largo_proy = max(largo_proy, 1e-6)
    hx = largo_proy / 2.0 + float(margen_m)
    hy = ancho_m / 2.0 + float(margen_m)

    phi = math.radians(float(azimut_deg))
    # Azimut: 0° norte (+y), 90° este (+x), 180° sur (-y), 270° oeste (-x)
    ux, uy = math.sin(phi), math.cos(phi)
    vx, vy = math.cos(phi), -math.sin(phi)

    esquinas = [
        (centro_x + sx * hx * ux + sy * hy * vx, centro_y + sx * hx * uy + sy * hy * vy)
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    return Polygon(esquinas)


OBBPanel = tuple[float, float, float, float, float, float, float, float, float, float, float, float]


def crear_obb_panel(
    centro_x: float,
    centro_y: float,
    largo_mm: float,
    ancho_mm: float,
    azimut_deg: float,
    inclinacion_deg: float,
) -> OBBPanel:
    """Construye la representación OBB + AABB de un panel sin instanciar polígonos Shapely."""
    largo_proy = max((float(largo_mm) / 1000.0) * max(0.0, math.cos(math.radians(float(inclinacion_deg)))), 1e-6)
    hx = largo_proy * 0.5
    hy = (float(ancho_mm) / 1000.0) * 0.5
    phi = math.radians(float(azimut_deg))
    ux = math.sin(phi)
    uy = math.cos(phi)
    vx = uy
    vy = -ux
    ax = hx * abs(ux) + hy * abs(vx)
    ay = hx * abs(uy) + hy * abs(vy)
    cx = float(centro_x)
    cy = float(centro_y)
    return (cx, cy, hx, hy, ux, uy, vx, vy, cx - ax, cy - ay, cx + ax, cy + ay)


def obb_se_solapan(obb1: OBBPanel, obb2: OBBPanel, eps: float = 1e-7) -> bool:
    """Verifica intersección exacta entre dos rectángulos rotados con AABB + SAT en 4 ejes."""
    if (
        obb1[8] >= obb2[10] - eps
        or obb2[8] >= obb1[10] - eps
        or obb1[9] >= obb2[11] - eps
        or obb2[9] >= obb1[11] - eps
    ):
        return False

    cx1, cy1, hx1, hy1, ux1, uy1, vx1, vy1, _, _, _, _ = obb1
    cx2, cy2, hx2, hy2, ux2, uy2, vx2, vy2, _, _, _, _ = obb2
    dx = cx2 - cx1
    dy = cy2 - cy1

    # Eje 1: (ux1, uy1)
    if abs(dx * ux1 + dy * uy1) >= hx1 + hx2 * abs(ux2 * ux1 + uy2 * uy1) + hy2 * abs(vx2 * ux1 + vy2 * uy1) - eps:
        return False
    # Eje 2: (vx1, vy1)
    if abs(dx * vx1 + dy * vy1) >= hy1 + hx2 * abs(ux2 * vx1 + uy2 * vy1) + hy2 * abs(vx2 * vx1 + vy2 * vy1) - eps:
        return False
    # Eje 3: (ux2, uy2)
    if abs(dx * ux2 + dy * uy2) >= hx2 + hx1 * abs(ux1 * ux2 + uy1 * uy2) + hy1 * abs(vx1 * ux2 + vy1 * uy2) - eps:
        return False
    # Eje 4: (vx2, vy2)
    if abs(dx * vx2 + dy * vy2) >= hy2 + hx1 * abs(ux1 * vx2 + uy1 * vy2) + hy1 * abs(vx1 * vx2 + vy1 * vy2) - eps:
        return False

    return True


def poligono_separacion_panel(
    huella: Polygon,
    separacion_filas_m: float = 0.5,
    pasillo_m: float = 0.8,
) -> Polygon:
    """Construye P_i ∪ B_i con separación norte-sur entre filas y pasillo de mantenimiento."""
    if pasillo_m <= 0 and separacion_filas_m <= 0:
        return huella
    if pasillo_m > 0 and separacion_filas_m / 2.0 <= pasillo_m:
        # Un buffer mitre de pasillo_m contiene estrictamente a P_i y a la banda ±separacion_filas_m/2
        return huella.buffer(pasillo_m, join_style="mitre")

    partes: list[BaseGeometry] = [huella]
    if pasillo_m > 0:
        partes.append(huella.buffer(pasillo_m, join_style="mitre"))
    if separacion_filas_m > 0:
        half_sep = separacion_filas_m / 2.0
        norte = translate(huella, xoff=0.0, yoff=half_sep)
        sur = translate(huella, xoff=0.0, yoff=-half_sep)
        partes.append(unary_union([huella, norte, sur]).envelope)
    return unary_union(partes)


def calcular_area_ocupada(
    huellas: Sequence[Polygon],
    separacion_filas_m: float = 0.5,
    pasillo_m: float = 0.8,
) -> tuple[float, BaseGeometry]:
    """Fórmula (25): A(X) = | ∪_i∈activos (P_i ∪ B_i) | en m² sin doble conteo."""
    if not huellas:
        return 0.0, Polygon()
    regiones = [poligono_separacion_panel(h, separacion_filas_m, pasillo_m) for h in huellas]
    union = unary_union(regiones)
    return float(union.area), union


def proyectar_sombra_obstaculo(
    poligono_obs: BaseGeometry,
    altura_m: float,
    azimut_sol_deg: float,
    elevacion_sol_deg: float,
) -> BaseGeometry | None:
    """Proyecta la sombra de un obstáculo de altura h con L = h / tan(elevación) en dirección opuesta al sol."""
    if altura_m <= 0 or elevacion_sol_deg <= 0 or poligono_obs.is_empty:
        return None

    elev_rad = math.radians(max(float(elevacion_sol_deg), 0.1))
    longitud = float(altura_m) / math.tan(elev_rad)
    az_rad = math.radians(float(azimut_sol_deg))
    vx = -longitud * math.sin(az_rad)
    vy = -longitud * math.cos(az_rad)

    desplazado = translate(poligono_obs, xoff=vx, yoff=vy)
    if isinstance(poligono_obs, Polygon) and poligono_obs.equals(poligono_obs.convex_hull):
        return unary_union([poligono_obs, desplazado]).convex_hull

    coords = list(poligono_obs.exterior.coords)
    caras: list[BaseGeometry] = [poligono_obs, desplazado]
    for k in range(len(coords) - 1):
        p0 = coords[k]
        p1 = coords[k + 1]
        cara = Polygon([p0, p1, (p1[0] + vx, p1[1] + vy), (p0[0] + vx, p0[1] + vy)])
        if not cara.is_empty and cara.area > 0:
            caras.append(cara)
    return unary_union(caras)


def precalcular_sombras_obstaculos(
    obstaculos: Sequence[ObstaculoLocal],
    azimut_sol_deg: np.ndarray,
    elevacion_sol_deg: np.ndarray,
    paso_horas: int = 1,
) -> list[BaseGeometry | None]:
    """Precalcula la unión de sombras de obstáculos para cada hora de la serie."""
    n_horas = len(azimut_sol_deg)
    sombras: list[BaseGeometry | None] = [None] * n_horas
    obs_con_altura = [o for o in obstaculos if o.altura_m > 0 and not o.poligono.is_empty]
    if not obs_con_altura:
        return sombras

    paso = max(1, int(paso_horas))
    for t in range(0, n_horas, paso):
        elev = float(elevacion_sol_deg[t])
        if elev <= 0:
            continue
        az = float(azimut_sol_deg[t])
        proyecciones = [
            p
            for o in obs_con_altura
            if (p := proyectar_sombra_obstaculo(o.poligono, o.altura_m, az, elev)) is not None
        ]
        if proyecciones:
            union_t = unary_union(proyecciones)
            for dt in range(paso):
                if t + dt < n_horas:
                    sombras[t + dt] = union_t
    return sombras


def _bounds_se_cruzan(b1: tuple[float, float, float, float], b2: tuple[float, float, float, float]) -> bool:
    return not (b1[2] <= b2[0] or b2[2] <= b1[0] or b1[3] <= b2[1] or b2[3] <= b1[1])


def sombreado(
    panel: BaseGeometry,
    obstaculos: Sequence[ObstaculoLocal],
    sol: tuple[np.ndarray, np.ndarray] | dict[str, np.ndarray],
    sombras_precalculadas: Sequence[BaseGeometry | None] | None = None,
) -> np.ndarray:
    """Calcula la serie horaria s_i,t ∈ [0, 1] de fracción de radiación bloqueada sobre el panel."""
    if isinstance(sol, dict):
        az = np.asarray(sol["azimuth"], dtype=float)
        elev = np.asarray(sol["elevation"], dtype=float)
    else:
        az = np.asarray(sol[0], dtype=float)
        elev = np.asarray(sol[1], dtype=float)

    n_horas = len(az)
    fracciones = np.zeros(n_horas, dtype=float)
    if panel.is_empty or panel.area <= 0 or not obstaculos:
        return fracciones

    sombras = (
        sombras_precalculadas
        if sombras_precalculadas is not None
        else precalcular_sombras_obstaculos(obstaculos, az, elev)
    )
    panel_area = float(panel.area)
    panel_bounds = panel.bounds

    for t in range(n_horas):
        sombra_t = sombras[t]
        if sombra_t is None or sombra_t.is_empty:
            continue
        if not _bounds_se_cruzan(panel_bounds, sombra_t.bounds):
            continue
        area_bloqueada = panel.intersection(sombra_t).area
        if area_bloqueada > 0:
            fracciones[t] = min(1.0, max(0.0, area_bloqueada / panel_area))

    return fracciones
