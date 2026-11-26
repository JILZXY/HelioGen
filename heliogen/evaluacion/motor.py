"""Motor de evaluación multiobjetivo (C(X), E(X), A(X), factibilidad) y reparación espacial."""

from __future__ import annotations

import copy
import math
from typing import Any, Sequence

import numpy as np
from shapely.geometry import Point, Polygon
from shapely.geometry.base import BaseGeometry

from .fisica import TablaIrradiancia, irradiancia_plano
from .geometria import (
    OBBPanel,
    TerrenoCuadriculado,
    area_huella_panel,
    calcular_area_ocupada,
    construir_terreno,
    crear_obb_panel,
    huella_panel,
    obb_se_solapan,
    sombreado,
    sombreado_panel_rotado,
)


def _normalizar_configuracion(X: Any) -> list[dict[str, Any]]:
    """Convierte X (lista de dicts, tuplas o dict con 'paneles') a una lista estándar de genes."""
    if isinstance(X, dict) and "paneles" in X:
        items = X["paneles"]
    elif isinstance(X, Sequence) and not isinstance(X, (str, bytes)):
        items = list(X)
    else:
        raise TypeError("La configuración X debe ser una secuencia de paneles o un dict con 'paneles'.")

    normalizados: list[dict[str, Any]] = []
    for item in items:
        if isinstance(item, dict):
            normalizados.append(
                {
                    "a_i": int(item.get("a_i", 1 if item.get("activo", True) else 0)),
                    "c_i": int(item["c_i"]),
                    "f_i": int(item["f_i"]),
                    "phi_i": int(item["phi_i"] if "phi_i" in item else item["φ_i"]),
                    "theta_i": int(item["theta_i"] if "theta_i" in item else item["θ_i"]),
                    "m_i": str(item["m_i"] if "m_i" in item else item["modelo_id"]),
                }
            )
        elif isinstance(item, Sequence) and len(item) == 6:
            a_i, c_i, f_i, phi_i, theta_i, m_i = item
            normalizados.append(
                {
                    "a_i": int(a_i),
                    "c_i": int(c_i),
                    "f_i": int(f_i),
                    "phi_i": int(phi_i),
                    "theta_i": int(theta_i),
                    "m_i": str(m_i),
                }
            )
        else:
            raise ValueError(f"Elemento de panel inválido en X: {item!r}")
    return normalizados


def _resolver_regla_costo(
    reglas: list[dict[str, Any]],
    concepto: str,
    modelo_id: str | None = None,
    zona_clase: str | None = None,
) -> float:
    """Busca la tarifa aplicable en las reglas de costo del escenario sin inventar valores."""
    candidatas = [r for r in reglas if r.get("concepto") == concepto]
    if not candidatas:
        return 0.0

    for regla in candidatas:
        if (
            (regla.get("modelo_id") is None or regla.get("modelo_id") == modelo_id)
            and (regla.get("zona") is None or regla.get("zona") == zona_clase)
            and (regla.get("zona_clase") is None or regla.get("zona_clase") == zona_clase)
        ):
            if regla.get("modelo_id") is not None or regla.get("zona") is not None or regla.get("zona_clase") is not None:
                return float(regla["tarifa_MXN"])

    generales = [
        r
        for r in candidatas
        if r.get("modelo_id") is None and r.get("zona") is None and r.get("zona_clase") is None
    ]
    if generales:
        return float(generales[0]["tarifa_MXN"])
    return float(candidatas[0]["tarifa_MXN"])


def _bounds_solapan(b1: tuple[float, float, float, float], b2: tuple[float, float, float, float]) -> bool:
    return not (b1[2] <= b2[0] or b2[2] <= b1[0] or b1[3] <= b2[1] or b2[3] <= b1[1])


def _panel_choca_zona_prohibida_obb(
    obb: OBBPanel,
    terreno: TerrenoCuadriculado,
    poly_fn: Any,
) -> bool:
    """Verifica invasión a zona prohibida usando OBB por parte y Shapely solo ante duda geométrica."""
    if terreno.zona_prohibida.is_empty:
        return False
    partes = terreno.zona_prohibida_partes
    if not partes:
        zb = terreno.zona_prohibida_bounds
        if zb is not None and not _bounds_solapan(obb[8:12], zb):
            return False
        poly = poly_fn()
        cruza = (
            terreno.zona_prohibida_prep.intersects(poly)
            if terreno.zona_prohibida_prep is not None
            else poly.intersects(terreno.zona_prohibida)
        )
        return bool(cruza and poly.intersection(terreno.zona_prohibida).area > 1e-9)

    p_bounds = obb[8:12]
    necesita_shapely = False
    for _, gb, obb_proh in partes:
        if not _bounds_solapan(p_bounds, gb):
            continue
        if obb_proh is not None:
            if obb_se_solapan(obb, obb_proh):
                return True
        else:
            necesita_shapely = True
    if not necesita_shapely:
        return False

    poly = poly_fn()
    cruza = (
        terreno.zona_prohibida_prep.intersects(poly)
        if terreno.zona_prohibida_prep is not None
        else poly.intersects(terreno.zona_prohibida)
    )
    return bool(cruza and poly.intersection(terreno.zona_prohibida).area > 1e-9)


def _evaluar_panel_espacial(
    panel_geom: Polygon,
    celda_key: tuple[int, int],
    terreno: TerrenoCuadriculado,
    huellas_aceptadas: Sequence[tuple[Polygon, OBBPanel] | tuple[Polygon, tuple[float, float, float, float]] | Polygon],
    obb: OBBPanel | None = None,
) -> tuple[bool, float, str | None]:
    """Evalúa validez espacial de un panel y devuelve (es_valido, area_violacion, motivo)."""
    if celda_key not in terreno.celdas_candidatas:
        return False, float(panel_geom.area), f"Celda {celda_key} no es candidata (permitida/condicionada)."

    violacion = 0.0
    motivos: list[str] = []
    p_bounds = obb[8:12] if obb is not None else panel_geom.bounds

    if obb is not None and terreno.predio_es_rectangulo:
        predio_ok = (
            obb[8] >= terreno.x0 - 1e-7
            and obb[10] <= terreno.xmax + 1e-7
            and obb[9] >= terreno.y0 - 1e-7
            and obb[11] <= terreno.ymax + 1e-7
        )
    else:
        predio_ok = (
            terreno.predio_prep.covers(panel_geom)
            if terreno.predio_prep is not None
            else terreno.predio.covers(panel_geom)
        )
    if not predio_ok:
        fuera = float(panel_geom.difference(terreno.predio).area)
        violacion += max(fuera, 1e-6)
        motivos.append("Panel sale del límite del predio.")

    if not terreno.zona_prohibida.is_empty:
        zb = terreno.zona_prohibida_bounds
        if zb is None or _bounds_solapan(p_bounds, zb):
            cruza_proh = (
                terreno.zona_prohibida_prep.intersects(panel_geom)
                if terreno.zona_prohibida_prep is not None
                else panel_geom.intersects(terreno.zona_prohibida)
            )
            if cruza_proh:
                invasion = float(panel_geom.intersection(terreno.zona_prohibida).area)
                if invasion > 1e-9:
                    violacion += invasion
                    motivos.append("Panel invade zona prohibida o franja de seguridad.")

    for item in huellas_aceptadas:
        if isinstance(item, tuple):
            previa, prev_meta = item
            if obb is not None and len(prev_meta) == 12:
                if not obb_se_solapan(obb, prev_meta):  # type: ignore[arg-type]
                    continue
            elif not _bounds_solapan(p_bounds, prev_meta[:4]):  # type: ignore[index]
                continue
        else:
            previa = item
            if not _bounds_solapan(p_bounds, previa.bounds):
                continue
        if panel_geom.intersects(previa):
            solape = float(panel_geom.intersection(previa).area)
            if solape > 1e-9:
                violacion += solape
                motivos.append("Panel se solapa con otro panel activo.")

    if motivos:
        return False, violacion, " ".join(motivos)
    return True, 0.0, None


def evaluar_configuracion(
    X: Any,
    escenario: dict[str, Any],
    tabla_irradiancia: TablaIrradiancia | None = None,
    terreno: TerrenoCuadriculado | None = None,
) -> dict[str, Any]:
    """Evalúa C(X), E(X), A(X), R_peor, L_sh y factibilidad según 01-modelo.md §§5–9."""
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    tabla = tabla_irradiancia if tabla_irradiancia is not None else irradiancia_plano(escenario, terreno_obj)

    genes = _normalizar_configuracion(X)
    activos = [g for g in genes if g["a_i"] == 1]
    n_activos = len(activos)

    catalogo_por_id = {m["id"]: m for m in escenario["catalogo"]}
    meta = escenario.get("escenario") or {}
    sep_filas = float(meta.get("separacion_filas_m", 0.5))
    pasillo = float(meta.get("pasillo_m", 0.8))

    tecnico = 1 <= n_activos <= terreno_obj.n_max
    motivos: list[str] = []
    if n_activos < 1:
        motivos.append("Configuración sin paneles activos (N = 0).")
    elif n_activos > terreno_obj.n_max:
        motivos.append(f"N = {n_activos} supera el máximo N_max = {terreno_obj.n_max}.")

    huellas: list[Polygon] = []
    huellas_con_obb: list[tuple[Polygon | None, OBBPanel, tuple[float, float, float, float, float, float]]] = []
    zonas_paneles: list[str] = []
    area_huellas = 0.0
    v_espacial = 0.0
    espacial = n_activos >= 1

    reglas_costo = escenario.get("regla_costo") or escenario.get("reglas_costo_estimadas") or []
    c_modulos = 0.0
    c_soportes = 0.0
    c_montaje = 0.0

    n_horas = len(tabla.meses)
    e0_total_hora = np.zeros(n_horas, dtype=float)
    e_total_hora = np.zeros(n_horas, dtype=float)
    sol_tup = (tabla.solar_azimuth, tabla.solar_elevation)
    tiene_obstaculos = bool(terreno_obj.obstaculos)
    usar_obb_perezoso = terreno_obj.predio_es_rectangulo
    regiones_rapidas: list[Polygon] | None = [] if pasillo > 0 and sep_filas / 2.0 <= pasillo else None
    conteos_orientacion: dict[tuple[str, int, int], int] = {}

    for idx, gen in enumerate(activos):
        modelo_id = gen["m_i"]
        modelo = catalogo_por_id.get(modelo_id)
        if modelo is None:
            tecnico = False
            espacial = False
            motivos.append(f"Panel {idx}: modelo {modelo_id!r} inexistente en catálogo.")
            continue

        phi = gen["phi_i"]
        theta = gen["theta_i"]
        if phi not in tabla.indice_azimut or theta not in tabla.indice_inclinacion:
            tecnico = False
            motivos.append(f"Panel {idx}: orientación ({phi}°, {theta}°) fuera del dominio discreto.")
            continue

        celda_key = (gen["c_i"], gen["f_i"])
        cx = terreno_obj.x0 + (gen["c_i"] + 0.5) * terreno_obj.celda_m
        cy = terreno_obj.y0 + (gen["f_i"] + 0.5) * terreno_obj.celda_m
        largo_mm = float(modelo["largo_mm"])
        ancho_mm = float(modelo["ancho_mm"])
        geom_args = (cx, cy, largo_mm, ancho_mm, float(phi), float(theta))

        obb_panel = crear_obb_panel(*geom_args)
        area_huellas += area_huella_panel(largo_mm, ancho_mm, float(theta))

        poly_panel: Polygon | None = None

        def _obtener_poly() -> Polygon:
            nonlocal poly_panel
            if poly_panel is None:
                poly_panel = huella_panel(*geom_args)
            return poly_panel

        if usar_obb_perezoso:
            celda_ok = celda_key in terreno_obj.celdas_candidatas
            predio_ok = (
                obb_panel[8] >= terreno_obj.x0 - 1e-7
                and obb_panel[10] <= terreno_obj.xmax + 1e-7
                and obb_panel[9] >= terreno_obj.y0 - 1e-7
                and obb_panel[11] <= terreno_obj.ymax + 1e-7
            )
            choca_proh = _panel_choca_zona_prohibida_obb(obb_panel, terreno_obj, _obtener_poly)
            choca_obb = any(obb_se_solapan(obb_panel, prev_obb) for _, prev_obb, _ in huellas_con_obb)
            if celda_ok and predio_ok and not choca_proh and not choca_obb:
                panel_valido, viol_panel, motivo_panel = True, 0.0, None
            else:
                _obtener_poly()
                prev_materializados: list[tuple[Polygon, OBBPanel]] = []
                for p_prev, prev_obb, prev_args in huellas_con_obb:
                    if obb_se_solapan(obb_panel, prev_obb):
                        poly_p = p_prev if p_prev is not None else huella_panel(*prev_args)
                        prev_materializados.append((poly_p, prev_obb))
                panel_valido, viol_panel, motivo_panel = _evaluar_panel_espacial(
                    poly_panel,
                    celda_key,
                    terreno_obj,
                    prev_materializados,
                    obb=obb_panel,
                )
        else:
            _obtener_poly()
            prev_materializados = [
                (p_prev if p_prev is not None else huella_panel(*prev_args), prev_obb)
                for p_prev, prev_obb, prev_args in huellas_con_obb
            ]
            panel_valido, viol_panel, motivo_panel = _evaluar_panel_espacial(
                poly_panel,
                celda_key,
                terreno_obj,
                prev_materializados,
                obb=obb_panel,
            )

        if not panel_valido:
            espacial = False
            v_espacial += viol_panel
            if motivo_panel and motivo_panel not in motivos:
                motivos.append(motivo_panel)

        if regiones_rapidas is not None:
            regiones_rapidas.append(
                huella_panel(cx, cy, largo_mm, ancho_mm, float(phi), float(theta), margen_m=pasillo)
            )
        else:
            huellas.append(poly_panel if poly_panel is not None else huella_panel(*geom_args))
        huellas_con_obb.append((poly_panel, obb_panel, geom_args))

        celda_info = terreno_obj.celdas_candidatas.get(celda_key)
        zona_clase = celda_info.clase if celda_info is not None else "prohibida"
        zonas_paneles.append(zona_clase)

        # Costos por panel activo: fórmulas (20)-(22)
        c_modulos += float(modelo["precio_ref_MXN"])
        c_soportes += _resolver_regla_costo(reglas_costo, "soporte", modelo_id=modelo_id, zona_clase=zona_clase)
        c_montaje += _resolver_regla_costo(reglas_costo, "montaje", modelo_id=modelo_id, zona_clase=zona_clase)

        # Energía vectorizada: fórmulas (9)-(15)
        i_az = tabla.indice_azimut[phi]
        i_inc = tabla.indice_inclinacion[theta]
        if tiene_obstaculos:
            clave_sombra = (round(cx, 4), round(cy, 4), largo_mm, ancho_mm, float(phi) % 180.0, float(theta))
            s_panel = tabla.cache_sombreado.get(clave_sombra)
            if s_panel is None:
                if tabla.sombras_vec is not None:
                    s_panel = sombreado_panel_rotado(
                        cx,
                        cy,
                        largo_mm,
                        ancho_mm,
                        float(phi),
                        float(theta),
                        tabla.sombras_vec,
                        tabla.cache_sombras_rotadas,
                    )
                else:
                    if poly_panel is None:
                        poly_panel = huella_panel(*geom_args)
                    s_panel = sombreado(
                        poly_panel,
                        terreno_obj.obstaculos,
                        sol_tup,
                        sombras_precalculadas=tabla.sombras_precalculadas,
                        sombras_vec=tabla.sombras_vec,
                    )
                tabla.cache_sombreado[clave_sombra] = s_panel
            e0_panel = tabla.e0_por_modelo[modelo_id][i_az, i_inc, :]
            e0_total_hora += e0_panel
            e_total_hora += e0_panel * (1.0 - s_panel)
        else:
            clave_or = (modelo_id, i_az, i_inc)
            conteos_orientacion[clave_or] = conteos_orientacion.get(clave_or, 0) + 1

    if not tiene_obstaculos and conteos_orientacion:
        for (modelo_id, i_az, i_inc), cnt in conteos_orientacion.items():
            e0_total_hora += float(cnt) * tabla.e0_por_modelo[modelo_id][i_az, i_inc, :]
        e_total_hora = e0_total_hora

    # Área ocupada A(X): fórmula (25)
    if regiones_rapidas is not None:
        if regiones_rapidas:
            from shapely.ops import unary_union

            union_ocupada = unary_union(regiones_rapidas)
            area_ocupada = float(union_ocupada.area)
        else:
            union_ocupada = Polygon()
            area_ocupada = 0.0
    else:
        area_ocupada, union_ocupada = calcular_area_ocupada(huellas, separacion_filas_m=sep_filas, pasillo_m=pasillo)

    # Costo de terreno y fijo: fórmula (23) y (19)
    tarifa_prep_defecto = _resolver_regla_costo(reglas_costo, "preparacion_terreno")
    c_terreno = 0.0
    zonas_intervenibles = [z for z in terreno_obj.zonas if z.clase in ("permitida", "condicionada")]
    if (
        len(zonas_intervenibles) == 1
        and terreno_obj.predio_es_rectangulo
        and terreno_obj.zona_prohibida.is_empty
        and not union_ocupada.is_empty
    ):
        ub = union_ocupada.bounds
        if (
            ub[0] >= terreno_obj.x0 - 1e-7
            and ub[2] <= terreno_obj.xmax + 1e-7
            and ub[1] >= terreno_obj.y0 - 1e-7
            and ub[3] <= terreno_obj.ymax + 1e-7
        ):
            z0 = zonas_intervenibles[0]
            tarifa_z = z0.tarifa_preparacion_MXN_m2 if z0.tarifa_preparacion_MXN_m2 is not None else tarifa_prep_defecto
            c_terreno = area_ocupada * tarifa_z
        else:
            intervenida = union_ocupada.intersection(zonas_intervenibles[0].poligono)
            tarifa_z = (
                zonas_intervenibles[0].tarifa_preparacion_MXN_m2
                if zonas_intervenibles[0].tarifa_preparacion_MXN_m2 is not None
                else tarifa_prep_defecto
            )
            c_terreno = float(intervenida.area) * tarifa_z
    else:
        ya_cobrada: BaseGeometry = Polygon()
        for zona in zonas_intervenibles:
            if union_ocupada.is_empty:
                continue
            intervenida = union_ocupada.intersection(zona.poligono).difference(ya_cobrada)
            area_z = float(intervenida.area)
            if area_z > 0:
                tarifa_z = zona.tarifa_preparacion_MXN_m2 if zona.tarifa_preparacion_MXN_m2 is not None else tarifa_prep_defecto
                c_terreno += area_z * tarifa_z
                ya_cobrada = ya_cobrada.union(intervenida)

    for obs in terreno_obj.obstaculos:
        if not obs.protegido and obs.cargo_MXN > 0 and not union_ocupada.is_empty and union_ocupada.intersects(obs.poligono):
            c_terreno += obs.cargo_MXN

    c_fijo = _resolver_regla_costo(reglas_costo, "costo_fijo") if n_activos > 0 else 0.0
    c_total = c_modulos + c_soportes + c_montaje + c_terreno + c_fijo

    # Energía anual, sombreado y cobertura mensual: fórmulas (14)-(18)
    e0_anual = float(np.sum(e0_total_hora))
    e_anual = float(np.sum(e_total_hora))
    evaluable = e0_anual > 0.0
    l_sh = (100.0 * (e0_anual - e_anual) / e0_anual) if evaluable else None
    if not evaluable:
        motivos.append("Caso no evaluable energéticamente (E0 = 0).")

    d_dia = float(escenario["perfil_demanda"]["D_dia_kWh_dia"])
    e_mensual: dict[int, float] = {}
    d_mensual: dict[int, float] = {}
    r_mensual: dict[int, float] = {}

    for m in range(1, 13):
        mascara = tabla.meses == m
        e_m = float(np.sum(e_total_hora[mascara])) if np.any(mascara) else 0.0
        d_m = d_dia * float(tabla.dias_por_mes[m])
        r_m = e_m / d_m if d_m > 0 else 0.0
        e_mensual[m] = e_m
        d_mensual[m] = d_m
        r_mensual[m] = r_m

    mes_peor = min(r_mensual, key=lambda m: r_mensual[m])
    r_peor = float(r_mensual[mes_peor])
    v_e = max(0.0, 1.0 - r_peor)
    energetico = evaluable and (r_peor >= 1.0)
    if not energetico and evaluable:
        motivos.append(
            f"Cobertura insuficiente en el peor mes (mes {mes_peor}: R_peor = {r_peor:.4f} < 1)."
        )

    factible = bool(espacial and tecnico and energetico)

    return {
        "N": n_activos,
        "C": float(c_total),
        "E": float(e_anual),
        "A": float(area_ocupada),
        "E0": float(e0_anual),
        "L_sh": float(l_sh) if l_sh is not None else None,
        "R_peor": r_peor,
        "mes_peor": int(mes_peor),
        "R_m": r_mensual,
        "E_m": e_mensual,
        "D_m": d_mensual,
        "area_huellas_m2": float(area_huellas),
        "desglose_costo": {
            "modulos": float(c_modulos),
            "soportes": float(c_soportes),
            "montaje": float(c_montaje),
            "terreno": float(c_terreno),
            "fijo": float(c_fijo),
        },
        "factible": factible,
        "factibilidad": {
            "espacial": bool(espacial),
            "tecnico": bool(tecnico),
            "energetico": bool(energetico),
            "evaluable": bool(evaluable),
            "motivos": motivos,
            "V_E": float(v_e),
            "V_espacial": float(v_espacial),
        },
        "dni_dhi_derivados": bool(tabla.dni_dhi_derivados),
    }


def _panel_valido_obb(
    obb: OBBPanel,
    celda_key: tuple[int, int],
    largo_mm: float,
    ancho_mm: float,
    phi: float,
    theta: float,
    terreno: TerrenoCuadriculado,
    obbs_aceptados: Sequence[OBBPanel],
) -> bool:
    """Valida espacialmente un panel usando OBB + SAT, instanciando Shapely solo si hace falta."""
    if celda_key not in terreno.celdas_candidatas:
        return False

    poly_cache: Polygon | None = None

    def _obtener_poly_val() -> Polygon:
        nonlocal poly_cache
        if poly_cache is None:
            poly_cache = huella_panel(cx, cy, largo_mm, ancho_mm, phi, theta)
        return poly_cache

    cx, cy = obb[0], obb[1]
    if terreno.predio_es_rectangulo:
        if (
            obb[8] < terreno.x0 - 1e-7
            or obb[10] > terreno.xmax + 1e-7
            or obb[9] < terreno.y0 - 1e-7
            or obb[11] > terreno.ymax + 1e-7
        ):
            return False
    else:
        poly = _obtener_poly_val()
        predio_ok = (
            terreno.predio_prep.covers(poly)
            if terreno.predio_prep is not None
            else terreno.predio.covers(poly)
        )
        if not predio_ok:
            return False

    if _panel_choca_zona_prohibida_obb(obb, terreno, _obtener_poly_val):
        return False

    for prev in obbs_aceptados:
        if obb_se_solapan(obb, prev):
            return False

    return True


def reparar(
    X: Any,
    escenario: dict[str, Any],
    terreno: TerrenoCuadriculado | None = None,
) -> list[dict[str, Any]]:
    """Desplaza paneles solapados o fuera de zona a la celda candidata libre más cercana; si no hay, desactiva."""
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    genes = copy.deepcopy(_normalizar_configuracion(X))
    catalogo_por_id = {m["id"]: m for m in escenario["catalogo"]}

    obbs_aceptados: list[OBBPanel] = []
    celdas_ocupadas: set[tuple[int, int]] = set()
    candidatas = terreno_obj.celdas_candidatas
    offsets = terreno_obj.offsets_busqueda

    for gen in genes:
        if gen["a_i"] != 1:
            continue

        modelo = catalogo_por_id.get(gen["m_i"])
        if modelo is None:
            gen["a_i"] = 0
            continue

        largo_mm = float(modelo["largo_mm"])
        ancho_mm = float(modelo["ancho_mm"])
        phi = float(gen["phi_i"])
        theta = float(gen["theta_i"])

        c_actual = gen["c_i"]
        f_actual = gen["f_i"]
        celda_actual = (c_actual, f_actual)
        cx_actual = terreno_obj.x0 + (c_actual + 0.5) * terreno_obj.celda_m
        cy_actual = terreno_obj.y0 + (f_actual + 0.5) * terreno_obj.celda_m
        obb_actual = crear_obb_panel(cx_actual, cy_actual, largo_mm, ancho_mm, phi, theta)

        if celda_actual not in celdas_ocupadas and _panel_valido_obb(
            obb_actual, celda_actual, largo_mm, ancho_mm, phi, theta, terreno_obj, obbs_aceptados
        ):
            obbs_aceptados.append(obb_actual)
            celdas_ocupadas.add(celda_actual)
            continue

        if offsets is not None and 0 <= c_actual < terreno_obj.n_columnas and 0 <= f_actual < terreno_obj.n_filas:
            def _iter_vecinas():
                for dc, df in offsets:
                    key = (c_actual + dc, f_actual + df)
                    celda = candidatas.get(key)
                    if celda is not None and key not in celdas_ocupadas:
                        yield key, celda
        else:
            ordenadas = (
                terreno_obj.celdas_ordenadas
                if terreno_obj.celdas_ordenadas is not None
                else sorted(candidatas.items(), key=lambda kv: (kv[0][0], kv[0][1]))
            )
            vecinas_list = sorted(
                (kv for kv in ordenadas if kv[0] not in celdas_ocupadas),
                key=lambda kv: (
                    math.hypot(kv[1].x - cx_actual, kv[1].y - cy_actual),
                    kv[0][0],
                    kv[0][1],
                ),
            )
            def _iter_vecinas():
                return iter(vecinas_list)

        reubicado = False
        _, _, hx, hy, ux, uy, vx, vy, _, _, _, _ = obb_actual
        ax = obb_actual[10] - cx_actual
        ay = obb_actual[11] - cy_actual
        rect_predio = terreno_obj.predio_es_rectangulo
        if rect_predio:
            min_cx = terreno_obj.x0 + ax - 1e-7
            max_cx = terreno_obj.xmax - ax + 1e-7
            min_cy = terreno_obj.y0 + ay - 1e-7
            max_cy = terreno_obj.ymax - ay + 1e-7

        for key_nueva, celda_nueva in _iter_vecinas():
            nx, ny = celda_nueva.x, celda_nueva.y
            if rect_predio and (nx < min_cx or nx > max_cx or ny < min_cy or ny > max_cy):
                continue
            obb_nueva = (nx, ny, hx, hy, ux, uy, vx, vy, nx - ax, ny - ay, nx + ax, ny + ay)
            if _panel_valido_obb(
                obb_nueva, key_nueva, largo_mm, ancho_mm, phi, theta, terreno_obj, obbs_aceptados
            ):
                gen["c_i"] = key_nueva[0]
                gen["f_i"] = key_nueva[1]
                obbs_aceptados.append(obb_nueva)
                celdas_ocupadas.add(key_nueva)
                reubicado = True
                break

        if not reubicado:
            gen["a_i"] = 0

    return genes
