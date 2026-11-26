"""Modelo físico y energético solar (Hay-Davies, Erbs y NOCT) con pvlib y NumPy."""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
import pvlib

from .geometria import (
    TerrenoCuadriculado,
    construir_terreno,
    indice_sombras_vectorizado,
    precalcular_sombras_obstaculos,
)


@dataclass
class TablaIrradiancia:
    """Tablas precalculadas de irradiancia, energía por orientación y sombras del escenario."""

    azimuts_deg: np.ndarray
    inclinaciones_deg: np.ndarray
    indice_azimut: dict[int, int]
    indice_inclinacion: dict[int, int]
    g_poa: np.ndarray
    f_t_por_modelo: dict[str, np.ndarray]
    e0_por_modelo: dict[str, np.ndarray]
    dni_dhi_derivados: bool
    metodo_descomposicion: str | None
    meses: np.ndarray
    dias_por_mes: dict[int, int]
    solar_azimuth: np.ndarray
    solar_elevation: np.ndarray
    sombras_precalculadas: list[Any]
    sombras_vec: tuple[np.ndarray, np.ndarray, np.ndarray] | None = None
    cache_sombreado: dict[tuple[float, float, float, float, float, float], np.ndarray] = field(
        default_factory=dict
    )
    cache_sombras_rotadas: dict[float, tuple[np.ndarray, np.ndarray, float, float]] = field(
        default_factory=dict
    )


def _extraer_valor_horario(registro: dict[str, Any], claves: tuple[str, ...]) -> float | None:
    """Busca el primer campo numérico presente entre claves candidatas."""
    for clave in claves:
        if clave in registro and registro[clave] is not None:
            return float(registro[clave])
    return None


def _construir_indice_tiempo(horas: list[dict[str, Any]], anio_fallback: int) -> pd.DatetimeIndex:
    """Construye un DatetimeIndex en UTC a partir de las marcas temporales de la serie."""
    timestamps = []
    for idx, reg in enumerate(horas):
        ts = reg.get("timestamp") or reg.get("fecha_hora") or reg.get("datetime")
        if ts is not None:
            timestamps.append(pd.Timestamp(ts))
        else:
            base = pd.Timestamp(f"{anio_fallback}-01-01T00:00:00Z")
            timestamps.append(base + pd.Timedelta(hours=idx))
    idx_dt = pd.DatetimeIndex(timestamps)
    if idx_dt.tz is None:
        idx_dt = idx_dt.tz_localize("UTC")
    else:
        idx_dt = idx_dt.tz_convert("UTC")
    return idx_dt


def irradiancia_plano(
    escenario: dict[str, Any],
    terreno: TerrenoCuadriculado | None = None,
) -> TablaIrradiancia:
    """Precalcula G_POA (Hay-Davies / Erbs) y factor térmico NOCT para las 24 × 19 orientaciones."""
    sitio = escenario["sitio"]
    meta = escenario.get("escenario") or {}
    serie = escenario["serie_meteorologica"]
    horas = serie["horas"]
    catalogo = escenario["catalogo"]

    lat = float(sitio["latitud"])
    lon = float(sitio["longitud"])
    albedo_defecto = float(sitio.get("albedo") if sitio.get("albedo") is not None else 0.2)
    eta_fija = float(meta.get("eta_fija", 0.85))
    paso_az = int(meta.get("azimut_pasos_grados", 15))
    paso_inc = int(meta.get("inclinacion_pasos_grados", 5))
    anio = int(serie.get("anio") or meta.get("anio") or 2025)

    times = _construir_indice_tiempo(horas, anio)
    n_horas = len(times)

    ghi_vals = np.array(
        [_extraer_valor_horario(h, ("ALLSKY_SFC_SW_DWN", "GHI", "ghi")) or 0.0 for h in horas],
        dtype=float,
    )
    t_amb_vals = np.array(
        [
            val
            if (val := _extraer_valor_horario(h, ("T2M", "T_amb", "temp_amb"))) is not None
            else 20.0
            for h in horas
        ],
        dtype=float,
    )

    albedo_serie = [
        _extraer_valor_horario(h, ("ALLSKY_SRF_ALB", "albedo")) for h in horas
    ]
    if any(v is not None for v in albedo_serie):
        albedo = pd.Series(
            [v if v is not None else albedo_defecto for v in albedo_serie],
            index=times,
            dtype=float,
        )
    else:
        albedo = albedo_defecto

    solpos = pvlib.solarposition.get_solarposition(times, lat, lon)
    apparent_zenith = solpos["apparent_zenith"]
    zenith = solpos["zenith"]
    solar_azimuth = solpos["azimuth"]
    solar_elevation = solpos["apparent_elevation"]

    ghi_series = pd.Series(np.maximum(0.0, ghi_vals), index=times, dtype=float)
    dni_raw = [_extraer_valor_horario(h, ("DNI", "dni")) for h in horas]
    dhi_raw = [_extraer_valor_horario(h, ("DHI", "dhi")) for h in horas]
    tiene_dni_dhi = all(v is not None for v in dni_raw) and all(v is not None for v in dhi_raw)

    if tiene_dni_dhi:
        dni = pd.Series(np.maximum(0.0, np.asarray(dni_raw, dtype=float)), index=times)
        dhi = pd.Series(np.maximum(0.0, np.asarray(dhi_raw, dtype=float)), index=times)
        dni_dhi_derivados = False
        metodo_descomposicion = None
    else:
        erbs_res = pvlib.irradiance.erbs(ghi_series, zenith, times)
        dni = erbs_res["dni"].fillna(0.0).clip(lower=0.0)
        dhi = erbs_res["dhi"].fillna(0.0).clip(lower=0.0)
        dni_dhi_derivados = True
        metodo_descomposicion = "erbs"

    dni_extra = pvlib.irradiance.get_extra_radiation(times)

    azimuts = np.arange(0, 360, paso_az, dtype=int)
    inclinaciones = np.arange(0, 91, paso_inc, dtype=int)
    g_poa = np.zeros((len(azimuts), len(inclinaciones), n_horas), dtype=float)

    for i_az, az in enumerate(azimuts):
        for i_inc, inc in enumerate(inclinaciones):
            poa = pvlib.irradiance.get_total_irradiance(
                surface_tilt=float(inc),
                surface_azimuth=float(az),
                solar_zenith=apparent_zenith,
                solar_azimuth=solar_azimuth,
                dni=dni,
                ghi=ghi_series,
                dhi=dhi,
                dni_extra=dni_extra,
                albedo=albedo,
                model="haydavies",
            )
            g_poa[i_az, i_inc, :] = np.maximum(
                0.0,
                np.nan_to_num(poa["poa_global"].to_numpy(dtype=float), nan=0.0),
            )

    t_amb_3d = t_amb_vals[np.newaxis, np.newaxis, :]
    f_t_por_modelo: dict[str, np.ndarray] = {}
    e0_por_modelo: dict[str, np.ndarray] = {}

    for modelo in catalogo:
        modelo_id = modelo["id"]
        noct = float(modelo["NOCT_C"])
        gamma = float(modelo["coef_temp_Pmax_pct_C"]) / 100.0
        p_stc = float(modelo["P_STC_W"])

        # Fórmula (13): T_celda = T_amb + ((NOCT - 20) / 800) * G_POA
        t_celda = t_amb_3d + ((noct - 20.0) / 800.0) * g_poa
        # Fórmula (11): f_T = max(0, 1 + gamma * (T_celda - 25))
        f_t = np.maximum(0.0, 1.0 + gamma * (t_celda - 25.0))
        # Fórmulas (10) y (12): P0 = P_STC * (G_POA / 1000) * f_T * eta_fija; E0 = (P0 / 1000) * 1 h
        p0 = p_stc * (g_poa / 1000.0) * f_t * eta_fija
        e0 = (p0 / 1000.0) * 1.0

        f_t_por_modelo[modelo_id] = f_t
        e0_por_modelo[modelo_id] = e0

    meses = times.month.to_numpy(dtype=int)
    dias_por_mes = {m: calendar.monthrange(anio, m)[1] for m in range(1, 13)}

    sol_az_np = solar_azimuth.to_numpy(dtype=float)
    sol_el_np = solar_elevation.to_numpy(dtype=float)
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    paso_sombreado = int(meta.get("paso_sombreado_horas", 1))
    sombras = precalcular_sombras_obstaculos(
        terreno_obj.obstaculos,
        sol_az_np,
        sol_el_np,
        paso_horas=paso_sombreado,
    )
    sombras_vec = indice_sombras_vectorizado(sombras)

    return TablaIrradiancia(
        azimuts_deg=azimuts,
        inclinaciones_deg=inclinaciones,
        indice_azimut={int(v): idx for idx, v in enumerate(azimuts)},
        indice_inclinacion={int(v): idx for idx, v in enumerate(inclinaciones)},
        g_poa=g_poa,
        f_t_por_modelo=f_t_por_modelo,
        e0_por_modelo=e0_por_modelo,
        dni_dhi_derivados=dni_dhi_derivados,
        metodo_descomposicion=metodo_descomposicion,
        meses=meses,
        dias_por_mes=dias_por_mes,
        solar_azimuth=sol_az_np,
        solar_elevation=sol_el_np,
        sombras_precalculadas=sombras,
        sombras_vec=sombras_vec,
    )
