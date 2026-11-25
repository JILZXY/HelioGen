"""Pruebas unitarias del motor de evaluación de HelioGen (Fase 2)."""

from __future__ import annotations

import copy
import math
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from heliogen.datos import cargar_base_conocimiento
from heliogen.evaluacion import (
    area_huella_panel,
    calcular_area_ocupada,
    construir_terreno,
    evaluar_configuracion,
    huella_panel,
    irradiancia_plano,
    proyectar_sombra_obstaculo,
    reparar,
)

RUTA_BASE = Path(__file__).resolve().parent.parent / "data" / "base-conocimiento.json"


def _serie_anual_sintetica(incluir_dni_dhi: bool = False) -> dict:
    """Genera una serie horaria completa (8760 h) determinista para pruebas."""
    inicio = datetime(2025, 1, 1, 0, tzinfo=timezone.utc)
    horas = []
    for h in range(8760):
        dt = inicio + timedelta(hours=h)
        # Simular ciclo diurno simple en UTC (mediodía ~18:00 UTC para México)
        hora_local = (dt.hour - 6) % 24
        if 6 <= hora_local <= 18:
            angulo = math.pi * (hora_local - 6) / 12.0
            # Variación estacional suave (menor irradiancia en diciembre)
            factor_estacional = 0.78 + 0.22 * math.sin(2 * math.pi * (dt.timetuple().tm_yday - 80) / 365.0)
            ghi = 900.0 * math.sin(angulo) * factor_estacional
        else:
            ghi = 0.0

        reg = {
            "timestamp": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ALLSKY_SFC_SW_DWN": round(ghi, 3),
            "T2M": 24.0 if ghi > 0 else 16.0,
        }
        if incluir_dni_dhi:
            reg["DNI"] = round(ghi * 0.85, 3)
            reg["DHI"] = round(ghi * 0.20, 3)
        horas.append(reg)

    return {
        "id": "SM-TEST-2025",
        "sitio_id": "SITIO-TEST",
        "anio": 2025,
        "fuente": "Serie determinista de prueba",
        "fecha_descarga": "2026-11-25",
        "parametros": ["ALLSKY_SFC_SW_DWN", "T2M"],
        "horas": horas,
    }


def _escenario_base_prueba(
    d_dia: float = 2.0,
    con_obstaculo_sur: bool = False,
    incluir_dni_dhi: bool = False,
    tamano_terreno_m: float = 20.0,
) -> dict:
    """Construye un escenario de prueba completo en coordenadas locales explícitas."""
    base = cargar_base_conocimiento(RUTA_BASE)
    mitad = tamano_terreno_m / 2.0
    obstaculos = []
    if con_obstaculo_sur:
        obstaculos.append(
            {
                "id": "OBS-SUR",
                "sitio_id": "SITIO-TEST",
                "poligono_local": [[-3.0, -7.0], [3.0, -7.0], [3.0, -5.5], [-3.0, -5.5]],
                "altura_m": 8.0,
                "tipo": "edificio",
                "protegido": True,
                "clase": "prohibida",
                "fuente": "Levantamiento de prueba",
                "fecha": "2026-11-25",
            }
        )

    return {
        "catalogo": copy.deepcopy(base["catalogo"]),
        "escenario": {
            "id": "ESC-TEST-FASE2",
            "sitio_id": "SITIO-TEST",
            "anio": 2025,
            "celda_m": 0.5,
            "eta_fija": 0.85,
            "separacion_filas_m": 0.5,
            "pasillo_m": 0.8,
            "azimut_pasos_grados": 15,
            "inclinacion_pasos_grados": 5,
            "moneda": "MXN",
            "fecha_base": "2026-11-25",
        },
        "sitio": {
            "id": "SITIO-TEST",
            "nombre": "Clínica de Prueba",
            "latitud": 17.065,
            "longitud": -96.723,
            "lat0": 17.065,
            "lon0": -96.723,
            "zona_horaria": "America/Mexico_City",
            "albedo": 0.2,
            "fuente": "Sitio de prueba",
            "fecha": "2026-11-25",
        },
        "zona_terreno": [
            {
                "id": "Z-PERM",
                "sitio_id": "SITIO-TEST",
                "poligono_local": [
                    [-mitad, -mitad],
                    [mitad, -mitad],
                    [mitad, mitad],
                    [-mitad, mitad],
                ],
                "clase": "permitida",
                "tarifa_preparacion_MXN_m2": 80.0,
                "fuente": "Plano de prueba",
                "fecha": "2026-11-25",
            }
        ],
        "obstaculo": obstaculos,
        "perfil_demanda": {
            "id": "DEM-TEST",
            "sitio_id": "SITIO-TEST",
            "D_dia_kWh_dia": d_dia,
            "fuente": "Bitácora de prueba",
            "fecha": "2026-11-25",
        },
        "regla_costo": [
            {
                "id": "RC-SOP",
                "concepto": "soporte",
                "tarifa_MXN": 750.0,
                "unidad": "por panel",
                "fuente": "Estimado base",
                "fecha": "2026-11-25",
                "calidad": "estimado",
            },
            {
                "id": "RC-MON",
                "concepto": "montaje",
                "tarifa_MXN": 500.0,
                "unidad": "por panel",
                "fuente": "Estimado base",
                "fecha": "2026-11-25",
                "calidad": "estimado",
            },
            {
                "id": "RC-PREP",
                "concepto": "preparacion_terreno",
                "tarifa_MXN": 80.0,
                "unidad": "por m2",
                "fuente": "Estimado base",
                "fecha": "2026-11-25",
                "calidad": "estimado",
            },
            {
                "id": "RC-FIJO",
                "concepto": "costo_fijo",
                "tarifa_MXN": 1200.0,
                "unidad": "por proyecto",
                "fuente": "Estimado base",
                "fecha": "2026-11-25",
                "calidad": "estimado",
            },
        ],
        "serie_meteorologica": _serie_anual_sintetica(incluir_dni_dhi=incluir_dni_dhi),
    }


class TestEvaluacionFase2(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.esc_base = _escenario_base_prueba(d_dia=2.0)
        cls.terreno_base = construir_terreno(cls.esc_base)
        cls.tabla_base = irradiancia_plano(cls.esc_base, cls.terreno_base)

    def test_ejemplo_reporte_huella_panel_y_area_ocupada(self) -> None:
        # 01-modelo.md §8: panel 1,762 x 1,134 m con θ = 20° -> a_i ≈ 1,88 m²; 4 paneles ≈ 7,51 m²
        a_i = area_huella_panel(1762, 1134, 20)
        esperado = 1.762 * 1.134 * math.cos(math.radians(20.0))
        self.assertAlmostEqual(a_i, esperado, places=8)
        self.assertAlmostEqual(a_i, 1.88, places=2)
        self.assertAlmostEqual(4 * a_i, 7.51, places=2)

        p1 = huella_panel(0.0, 0.0, 1762, 1134, 180, 20)
        p2 = huella_panel(1.5, 0.0, 1762, 1134, 180, 20)
        self.assertAlmostEqual(p1.area, a_i, places=6)

        a_uno, _ = calcular_area_ocupada([p1], separacion_filas_m=0.5, pasillo_m=0.8)
        a_dos, _ = calcular_area_ocupada([p1, p2], separacion_filas_m=0.5, pasillo_m=0.8)
        # B_i vecinos se solapan, por lo que A([p1, p2]) < 2 * A([p1]) y mayor que suma de huellas
        self.assertGreater(a_dos, 2 * a_i)
        self.assertLess(a_dos, 2 * a_uno)

    def test_irradiancia_plano_erbs_vs_directo_y_noct(self) -> None:
        self.assertEqual(self.tabla_base.g_poa.shape, (24, 19, 8760))
        self.assertTrue(self.tabla_base.dni_dhi_derivados)
        self.assertEqual(self.tabla_base.metodo_descomposicion, "erbs")

        # Verificar fórmula (13) y (11) en una hora diurna para Trina 450 W (NOCT=43, gamma=-0.29 %/°C)
        i_az = self.tabla_base.indice_azimut[180]
        i_inc = self.tabla_base.indice_inclinacion[20]
        h_dia = next(i for i in range(8760) if self.tabla_base.g_poa[i_az, i_inc, i] > 100.0)
        g_val = float(self.tabla_base.g_poa[i_az, i_inc, h_dia])
        t_amb = float(self.esc_base["serie_meteorologica"]["horas"][h_dia]["T2M"])
        t_celda = t_amb + ((43.0 - 20.0) / 800.0) * g_val
        f_t_esperado = max(0.0, 1.0 + (-0.29 / 100.0) * (t_celda - 25.0))
        e0_esperado = (450.0 * (g_val / 1000.0) * f_t_esperado * 0.85) / 1000.0

        self.assertAlmostEqual(
            float(self.tabla_base.f_t_por_modelo["TRI-NEG9RC27-450"][i_az, i_inc, h_dia]),
            f_t_esperado,
            places=9,
        )
        self.assertAlmostEqual(
            float(self.tabla_base.e0_por_modelo["TRI-NEG9RC27-450"][i_az, i_inc, h_dia]),
            e0_esperado,
            places=9,
        )

        esc_con_dni = _escenario_base_prueba(incluir_dni_dhi=True)
        tabla_directa = irradiancia_plano(esc_con_dni, self.terreno_base)
        self.assertFalse(tabla_directa.dni_dhi_derivados)
        self.assertIsNone(tabla_directa.metodo_descomposicion)

    def test_costos_exactos_y_determinismo(self) -> None:
        # 4 paneles Trina 450 W espaciados sin solapamiento dentro del predio 20x20 m
        X = [
            {"a_i": 1, "c_i": 10, "f_i": 20, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
            {"a_i": 1, "c_i": 14, "f_i": 20, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
            {"a_i": 1, "c_i": 10, "f_i": 26, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
            {"a_i": 1, "c_i": 14, "f_i": 26, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
        ]

        res1 = evaluar_configuracion(X, self.esc_base, self.tabla_base, self.terreno_base)
        res2 = evaluar_configuracion(X, self.esc_base, self.tabla_base, self.terreno_base)
        self.assertEqual(res1, res2)

        self.assertTrue(res1["factible"])
        self.assertEqual(res1["N"], 4)
        self.assertEqual(res1["L_sh"], 0.0)
        self.assertGreaterEqual(res1["R_peor"], 1.0)
        self.assertAlmostEqual(res1["area_huellas_m2"], 4 * area_huella_panel(1762, 1134, 20), places=6)

        desg = res1["desglose_costo"]
        self.assertAlmostEqual(desg["modulos"], 4 * 4050.0, places=6)
        self.assertAlmostEqual(desg["soportes"], 4 * 750.0, places=6)
        self.assertAlmostEqual(desg["montaje"], 4 * 500.0, places=6)
        self.assertAlmostEqual(desg["fijo"], 1200.0, places=6)
        self.assertAlmostEqual(desg["terreno"], res1["A"] * 80.0, places=6)
        self.assertAlmostEqual(res1["C"], sum(desg.values()), places=6)

    def test_sombreado_geometrico_obstaculo_sur(self) -> None:
        from shapely.geometry import Polygon

        obs = Polygon([(-1, -1), (1, -1), (1, 1), (-1, 1)])
        sombra = proyectar_sombra_obstaculo(obs, altura_m=10.0, azimut_sol_deg=180.0, elevacion_sol_deg=45.0)
        self.assertIsNotNone(sombra)
        # Con sol al sur (180°) y elevación 45°, L = 10 / tan(45°) = 10 m hacia el norte (+y)
        self.assertAlmostEqual(sombra.bounds[3], 11.0, places=4)

        esc_sombra = _escenario_base_prueba(d_dia=1.0, con_obstaculo_sur=True)
        terreno_sombra = construir_terreno(esc_sombra)
        tabla_sombra = irradiancia_plano(esc_sombra, terreno_sombra)

        # Panel ubicado justo al norte del obstáculo (-5.5 m) en (c=20, f=16) -> y = -1.75 m
        X = [{"a_i": 1, "c_i": 20, "f_i": 16, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"}]
        res_sin = evaluar_configuracion(X, self.esc_base, self.tabla_base, self.terreno_base)
        res_con = evaluar_configuracion(X, esc_sombra, tabla_sombra, terreno_sombra)

        self.assertEqual(res_sin["L_sh"], 0.0)
        self.assertGreater(res_con["L_sh"], 0.0)
        self.assertLess(res_con["E"], res_sin["E"])

    def test_r_peor_menor_uno_es_infactible_por_demanda(self) -> None:
        esc_alta = copy.deepcopy(self.esc_base)
        esc_alta["perfil_demanda"]["D_dia_kWh_dia"] = 200.0
        X = [{"a_i": 1, "c_i": 20, "f_i": 20, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"}]

        res = evaluar_configuracion(X, esc_alta, self.tabla_base, self.terreno_base)
        self.assertFalse(res["factible"])
        self.assertTrue(res["factibilidad"]["espacial"])
        self.assertTrue(res["factibilidad"]["tecnico"])
        self.assertFalse(res["factibilidad"]["energetico"])
        self.assertLess(res["R_peor"], 1.0)
        self.assertAlmostEqual(res["factibilidad"]["V_E"], 1.0 - res["R_peor"], places=8)
        self.assertTrue(any("peor mes" in m.lower() for m in res["factibilidad"]["motivos"]))

    def test_paneles_solapados_infactibles_y_reparacion(self) -> None:
        X_solapado = [
            {"a_i": 1, "c_i": 20, "f_i": 20, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
            {"a_i": 1, "c_i": 20, "f_i": 20, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
        ]

        res_antes = evaluar_configuracion(X_solapado, self.esc_base, self.tabla_base, self.terreno_base)
        self.assertFalse(res_antes["factible"])
        self.assertFalse(res_antes["factibilidad"]["espacial"])
        self.assertGreater(res_antes["factibilidad"]["V_espacial"], 0.0)
        self.assertTrue(any("solapa" in m.lower() for m in res_antes["factibilidad"]["motivos"]))

        X_reparado = reparar(X_solapado, self.esc_base, self.terreno_base)
        res_despues = evaluar_configuracion(X_reparado, self.esc_base, self.tabla_base, self.terreno_base)
        self.assertTrue(res_despues["factibilidad"]["espacial"])
        self.assertEqual(res_despues["factibilidad"]["V_espacial"], 0.0)
        self.assertEqual(res_despues["N"], 2)

        # Terreno diminuto (2.2 m x 2.2 m): solo cabe 1 panel; el segundo debe desactivarse
        esc_chico = _escenario_base_prueba(d_dia=0.5, tamano_terreno_m=2.2)
        terreno_chico = construir_terreno(esc_chico)
        X_chico = [
            {"a_i": 1, "c_i": 2, "f_i": 2, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
            {"a_i": 1, "c_i": 2, "f_i": 2, "phi_i": 180, "theta_i": 20, "m_i": "TRI-NEG9RC27-450"},
        ]
        X_chico_rep = reparar(X_chico, esc_chico, terreno_chico)
        activos_rep = [g for g in X_chico_rep if g["a_i"] == 1]
        self.assertEqual(len(activos_rep), 1)


if __name__ == "__main__":
    unittest.main()
