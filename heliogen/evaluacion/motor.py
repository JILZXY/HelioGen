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
    TerrenoCuadriculado,
    area_huella_panel,
    calcular_area_ocupada,
    construir_terreno,
    huella_panel,
    sombreado,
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


def _evaluar_panel_espacial(
    panel_geom: Polygon,
    celda_key: tuple[int, int],
    terreno: TerrenoCuadriculado,
    huellas_aceptadas: Sequence[Polygon],
) -> tuple[bool, float, str | None]:
    """Evalúa validez espacial de un panel y devuelve (es_valido, area_violacion, motivo)."""
    if celda_key not in terreno.celdas_candidatas:
        return False, float(panel_geom.area), f"Celda {celda_key} no es candidata (permitida/condicionada)."

    violacion = 0.0
    motivos: list[str] = []

    if not terreno.predio.covers(panel_geom):
        fuera = float(panel_geom.difference(terreno.predio).area)
        violacion += max(fuera, 1e-6)
        motivos.append("Panel sale del límite del predio.")

    if not terreno.zona_prohibida.is_empty and panel_geom.intersects(terreno.zona_prohibida):
        invasion = float(panel_geom.intersection(terreno.zona_prohibida).area)
        if invasion > 1e-9:
            violacion += invasion
            motivos.append("Panel invade zona prohibida o franja de seguridad.")

    for previa in huellas_aceptadas:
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

        poly_panel = huella_panel(
            cx,
            cy,
            float(modelo["largo_mm"]),
            float(modelo["ancho_mm"]),
            float(phi),
            float(theta),
        )
        area_huellas += area_huella_panel(float(modelo["largo_mm"]), float(modelo["ancho_mm"]), float(theta))

        panel_valido, viol_panel, motivo_panel = _evaluar_panel_espacial(
            poly_panel,
            celda_key,
            terreno_obj,
            huellas,
        )
        if not panel_valido:
            espacial = False
            v_espacial += viol_panel
            if motivo_panel and motivo_panel not in motivos:
                motivos.append(motivo_panel)

        huellas.append(poly_panel)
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
        e0_panel = tabla.e0_por_modelo[modelo_id][i_az, i_inc, :]
        s_panel = sombreado(
            poly_panel,
            terreno_obj.obstaculos,
            sol_tup,
            sombras_precalculadas=tabla.sombras_precalculadas,
        )
        e0_total_hora += e0_panel
        e_total_hora += e0_panel * (1.0 - s_panel)

    # Área ocupada A(X): fórmula (25)
    area_ocupada, union_ocupada = calcular_area_ocupada(huellas, separacion_filas_m=sep_filas, pasillo_m=pasillo)

    # Costo de terreno y fijo: fórmula (23) y (19)
    tarifa_prep_defecto = _resolver_regla_costo(reglas_costo, "preparacion_terreno")
    c_terreno = 0.0
    ya_cobrada: BaseGeometry = Polygon()
    for zona in terreno_obj.zonas:
        if zona.clase not in ("permitida", "condicionada") or union_ocupada.is_empty:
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


def reparar(
    X: Any,
    escenario: dict[str, Any],
    terreno: TerrenoCuadriculado | None = None,
) -> list[dict[str, Any]]:
    """Desplaza paneles solapados o fuera de zona a la celda candidata libre más cercana; si no hay, desactiva."""
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    genes = copy.deepcopy(_normalizar_configuracion(X))
    catalogo_por_id = {m["id"]: m for m in escenario["catalogo"]}

    huellas_aceptadas: list[Polygon] = []
    celdas_ocupadas: set[tuple[int, int]] = set()
    candidatas_ordenadas = sorted(
        terreno_obj.celdas_candidatas.items(),
        key=lambda kv: (kv[0][0], kv[0][1]),
    )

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

        celda_actual = (gen["c_i"], gen["f_i"])
        cx_actual = terreno_obj.x0 + (gen["c_i"] + 0.5) * terreno_obj.celda_m
        cy_actual = terreno_obj.y0 + (gen["f_i"] + 0.5) * terreno_obj.celda_m
        poly_actual = huella_panel(cx_actual, cy_actual, largo_mm, ancho_mm, phi, theta)

        valido, _, _ = _evaluar_panel_espacial(poly_actual, celda_actual, terreno_obj, huellas_aceptadas)
        if valido and celda_actual not in celdas_ocupadas:
            huellas_aceptadas.append(poly_actual)
            celdas_ocupadas.add(celda_actual)
            continue

        # Buscar la celda candidata libre más cercana por distancia euclidiana en metros
        vecinas = sorted(
            (kv for kv in candidatas_ordenadas if kv[0] not in celdas_ocupadas),
            key=lambda kv: (
                math.hypot(kv[1].x - cx_actual, kv[1].y - cy_actual),
                kv[0][0],
                kv[0][1],
            ),
        )

        reubicado = False
        for key_nueva, celda_nueva in vecinas:
            poly_nueva = huella_panel(celda_nueva.x, celda_nueva.y, largo_mm, ancho_mm, phi, theta)
            valido_nueva, _, _ = _evaluar_panel_espacial(poly_nueva, key_nueva, terreno_obj, huellas_aceptadas)
            if valido_nueva:
                gen["c_i"] = key_nueva[0]
                gen["f_i"] = key_nueva[1]
                huellas_aceptadas.append(poly_nueva)
                celdas_ocupadas.add(key_nueva)
                reubicado = True
                break

        if not reubicado:
            gen["a_i"] = 0

    return genes
