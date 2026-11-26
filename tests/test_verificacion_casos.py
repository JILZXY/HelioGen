"""Casos de verificación oficiales del modelo (03-implementacion.md §4) ejecutados vía API local."""

from __future__ import annotations

import json
import math
import shutil
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from shapely.geometry import Polygon

from heliogen.api import crear_app
from heliogen.evaluacion import huella_panel
from tests.test_api import _ClienteASGI, _escenario_api_prueba
from tests.test_datos import RUTA_BASE, RUTA_CATALOGO, _modelo_valido_prueba
from tests.test_evaluacion import _serie_anual_sintetica


def _serie_con_peor_mes_severo(factor_diciembre: float = 0.40) -> dict:
    """Serie anual completa determinista con diciembre desfavorable."""
    inicio = datetime(2025, 1, 1, 0, tzinfo=timezone.utc)
    horas = []
    for h in range(8760):
        dt = inicio + timedelta(hours=h)
        hora_local = (dt.hour - 6) % 24
        if 6 <= hora_local <= 18:
            angulo = math.pi * (hora_local - 6) / 12.0
            factor_estacional = 0.80 + 0.20 * math.sin(2 * math.pi * (dt.timetuple().tm_yday - 80) / 365.0)
            ghi = 900.0 * math.sin(angulo) * factor_estacional
            if dt.month == 12:
                ghi *= factor_diciembre
        else:
            ghi = 0.0

        horas.append(
            {
                "timestamp": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "ALLSKY_SFC_SW_DWN": round(ghi, 3),
                "T2M": 24.0 if ghi > 0 else 16.0,
            }
        )

    return {
        "id": "SM-PEOR-MES-DIC",
        "sitio_id": "SITIO-TEST",
        "anio": 2025,
        "fuente": "Serie sintética de verificación peor mes",
        "fecha_descarga": "2026-11-25",
        "parametros": ["ALLSKY_SFC_SW_DWN", "T2M"],
        "horas": horas,
    }


def _domina(a: dict, b: dict) -> bool:
    mejor_o_igual = a["C"] <= b["C"] and a["E"] >= b["E"] and a["A"] <= b["A"]
    estricto = a["C"] < b["C"] or a["E"] > b["E"] or a["A"] < b["A"]
    return mejor_o_igual and estricto


class TestCasosVerificacionModelo(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir_tmp = Path(self.tmp.name)
        self.ruta_catalogo = self.dir_tmp / "catalogo.json"
        self.ruta_base = self.dir_tmp / "base-conocimiento.json"
        self.dir_escenarios = self.dir_tmp / "escenarios"
        shutil.copy2(RUTA_CATALOGO, self.ruta_catalogo)
        shutil.copy2(RUTA_BASE, self.ruta_base)
        self.dir_escenarios.mkdir()

        self.app = crear_app(
            ruta_catalogo=self.ruta_catalogo,
            ruta_base_conocimiento=self.ruta_base,
            directorio_escenarios=self.dir_escenarios,
            verificar_conexion=lambda: False,
        )
        self.client = _ClienteASGI(self.app)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _esperar_ejecucion(self, exec_id: str, timeout_s: float = 300.0) -> dict:
        inicio = time.perf_counter()
        while time.perf_counter() - inicio < timeout_s:
            r = self.client.get(f"/api/ejecuciones/{exec_id}")
            self.assertEqual(r.status_code, 200)
            datos = r.json()
            if datos["estado"] in ("completado", "error"):
                return datos
            time.sleep(0.25)
        self.fail(f"Tiempo agotado esperando la ejecución {exec_id}")

    def _ejecutar_escenario_local(self, esc: dict, serie: dict) -> dict:
        esc_id = esc["escenario"]["id"]
        resp_post = self.client.post("/api/escenarios", json=esc)
        self.assertEqual(resp_post.status_code, 201, resp_post.text)

        ruta_serie = self.dir_escenarios / esc_id / "serie_meteorologica.json"
        ruta_serie.write_text(json.dumps(serie), encoding="utf-8")

        resp_exec = self.client.post(f"/api/escenarios/{esc_id}/ejecutar", json={})
        self.assertEqual(resp_exec.status_code, 202, resp_exec.text)
        res = self._esperar_ejecucion(resp_exec.json()["id"])
        self.assertEqual(res["estado"], "completado", res.get("error"))
        return res

    def test_casos_1_2_3_y_recorrido_sin_internet(self) -> None:
        serie_normal = _serie_anual_sintetica()
        serie_dic_bajo = _serie_con_peor_mes_severo(factor_diciembre=0.40)

        # --- CASO 1: Escenario base ---
        esc1 = _escenario_api_prueba("caso-1-base", tamano_terreno_m=6.0)
        esc1["obstaculo"] = []
        esc1["perfil_demanda"]["D_dia_kWh_dia"] = 6.0
        res1 = self._ejecutar_escenario_local(esc1, serie_normal)

        frente1 = res1["frente_pareto"]
        self.assertTrue(res1["existe_factible"])
        self.assertGreater(len(frente1), 1)
        for sol in frente1:
            self.assertTrue(sol["factible"])
            self.assertGreaterEqual(sol["R_peor"], 1.0)
        for i, a in enumerate(frente1):
            for j, b in enumerate(frente1):
                if i != j:
                    self.assertFalse(_domina(a, b))

        min_n_caso1 = min(s["N"] for s in frente1)
        print(
            f"\n[CASO 1] frente={len(frente1)} soluciones, N=[{min_n_caso1}..{max(s['N'] for s in frente1)}], "
            f"C=[{min(s['C'] for s in frente1):.2f}..{max(s['C'] for s in frente1):.2f}], "
            f"E=[{min(s['E'] for s in frente1):.2f}..{max(s['E'] for s in frente1):.2f}], "
            f"A=[{min(s['A'] for s in frente1):.2f}..{max(s['A'] for s in frente1):.2f}], "
            f"R_peor=[{res1['metricas']['R_peor_min']:.3f}..{res1['metricas']['R_peor_max']:.3f}], "
            f"gens={res1['metricas']['generaciones_ejecutadas']}, t={res1['metricas']['tiempo_total_s']}s",
            flush=True,
        )

        # --- CASO 2: Terreno restringido (zona prohibida central + obstáculo alto al sur) ---
        esc2 = _escenario_api_prueba("caso-2-restringido", tamano_terreno_m=8.0)
        esc2["escenario"]["paso_sombreado_horas"] = 3
        esc2["perfil_demanda"]["D_dia_kWh_dia"] = 5.0
        esc2["zona_terreno"] = [
            {
                "id": "Z-PERM",
                "sitio_id": "SITIO-TEST",
                "poligono_local": [[-4.0, -4.0], [4.0, -4.0], [4.0, 4.0], [-4.0, 4.0]],
                "clase": "permitida",
                "tarifa_preparacion_MXN_m2": 80.0,
                "fuente": "Plano de verificación",
                "fecha": "2026-11-25",
            },
            {
                "id": "Z-PROH-CENTRO",
                "sitio_id": "SITIO-TEST",
                "poligono_local": [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]],
                "clase": "prohibida",
                "tarifa_preparacion_MXN_m2": 0.0,
                "fuente": "Restricción central",
                "fecha": "2026-11-25",
            },
        ]
        esc2["obstaculo"] = [
            {
                "id": "OBS-ALTO-SUR",
                "sitio_id": "SITIO-TEST",
                "poligono_local": [[-3.5, -4.0], [3.5, -4.0], [3.5, -3.0], [-3.5, -3.0]],
                "altura_m": 8.0,
                "tipo": "edificio",
                "protegido": True,
                "clase": "prohibida",
                "fuente": "Levantamiento de verificación",
                "fecha": "2026-11-25",
            }
        ]
        res2 = self._ejecutar_escenario_local(esc2, serie_normal)
        frente2 = res2["frente_pareto"]
        self.assertTrue(res2["existe_factible"])
        self.assertGreater(len(frente2), 0)

        mapa2 = self.client.get("/api/escenarios/caso-2-restringido/mapa").json()
        self.assertEqual(len(mapa2["zonas"]), 2)
        self.assertEqual(len(mapa2["obstaculos"]), 1)

        poly_proh = Polygon([[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]])
        catalogo_por_id = {m["id"]: m for m in self.client.get("/api/catalogo").json()}
        x0 = mapa2["limites_m"]["x0"]
        y0 = mapa2["limites_m"]["y0"]
        celda_m = mapa2["celda_m"]

        l_sh_max = 0.0
        for sol in frente2:
            self.assertTrue(sol["factible"])
            self.assertTrue(sol["factibilidad"]["espacial"])
            self.assertEqual(sol["factibilidad"]["V_espacial"], 0.0)
            if sol["L_sh"] is not None:
                l_sh_max = max(l_sh_max, sol["L_sh"])
            for p in sol["paneles_activos"]:
                mod = catalogo_por_id[p["m_i"]]
                cx = x0 + (p["c_i"] + 0.5) * celda_m
                cy = y0 + (p["f_i"] + 0.5) * celda_m
                hp = huella_panel(cx, cy, mod["largo_mm"], mod["ancho_mm"], p["phi_i"], p["theta_i"])
                self.assertEqual(hp.intersection(poly_proh).area, 0.0)

        self.assertGreater(l_sh_max, 0.0, "El obstáculo alto al sur debe reflejar pérdidas L_sh > 0.")
        print(
            f"[CASO 2] frente={len(frente2)} soluciones, N=[{min(s['N'] for s in frente2)}..{max(s['N'] for s in frente2)}], "
            f"C=[{min(s['C'] for s in frente2):.2f}..{max(s['C'] for s in frente2):.2f}], "
            f"E=[{min(s['E'] for s in frente2):.2f}..{max(s['E'] for s in frente2):.2f}], "
            f"A=[{min(s['A'] for s in frente2):.2f}..{max(s['A'] for s in frente2):.2f}], "
            f"V_espacial=0, L_sh_max={l_sh_max:.2f}%, "
            f"gens={res2['metricas']['generaciones_ejecutadas']}, t={res2['metricas']['tiempo_total_s']}s",
            flush=True,
        )

        # --- CASO 3A: Demanda elevada y peor mes desfavorable (factible con mayor N) ---
        esc3a = _escenario_api_prueba("caso-3a-demanda-alta", tamano_terreno_m=7.0)
        esc3a["obstaculo"] = []
        esc3a["perfil_demanda"]["D_dia_kWh_dia"] = 12.0
        res3a = self._ejecutar_escenario_local(esc3a, serie_dic_bajo)
        frente3a = res3a["frente_pareto"]
        self.assertTrue(res3a["existe_factible"])
        min_n_caso3 = min(s["N"] for s in frente3a)
        self.assertGreater(min_n_caso3, min_n_caso1)
        for sol in frente3a:
            self.assertGreaterEqual(sol["R_peor"], 1.0)
        print(
            f"[CASO 3A] frente={len(frente3a)} soluciones, N=[{min_n_caso3}..{max(s['N'] for s in frente3a)}] "
            f"(> Caso 1 min_N={min_n_caso1}), C=[{min(s['C'] for s in frente3a):.2f}..{max(s['C'] for s in frente3a):.2f}], "
            f"E=[{min(s['E'] for s in frente3a):.2f}..{max(s['E'] for s in frente3a):.2f}], "
            f"A=[{min(s['A'] for s in frente3a):.2f}..{max(s['A'] for s in frente3a):.2f}], "
            f"R_peor=[{res3a['metricas']['R_peor_min']:.3f}..{res3a['metricas']['R_peor_max']:.3f}], "
            f"mes_peor={frente3a[0]['mes_peor']}, gens={res3a['metricas']['generaciones_ejecutadas']}, "
            f"t={res3a['metricas']['tiempo_total_s']}s",
            flush=True,
        )

        # --- CASO 3B: Demanda extrema infactible (demuestra infactibilidad y reporta peor mes) ---
        esc3b = _escenario_api_prueba("caso-3b-infactible", tamano_terreno_m=6.0)
        esc3b["obstaculo"] = []
        esc3b["perfil_demanda"]["D_dia_kWh_dia"] = 80.0
        res3b = self._ejecutar_escenario_local(esc3b, serie_dic_bajo)
        self.assertFalse(res3b["existe_factible"])
        self.assertEqual(res3b["frente_pareto"], [])
        diag = res3b["diagnostico_infactibilidad"]
        self.assertIsNotNone(diag)
        self.assertEqual(diag["mes_limitante"], 12)
        self.assertGreater(diag["menor_violacion_energia"], 0.0)
        print(
            f"[CASO 3B] infactible confirmado, mes_limitante={diag['mes_limitante']}, "
            f"menor_violacion_energia={diag['menor_violacion_energia']:.4f}, "
            f"R_peor_max={diag['R_peor_max_alcanzado']:.4f}, t={res3b['metricas']['tiempo_total_s']}s",
            flush=True,
        )

        # --- Recorrido completo sin internet: modelo + escenario + ejecutar + mapa + datos exportables ---
        estado = self.client.get("/api/estado").json()
        self.assertFalse(estado["en_linea"])
        modelo_nuevo = _modelo_valido_prueba("OFFLINE-455")
        self.assertEqual(self.client.post("/api/catalogo", json=modelo_nuevo).status_code, 201)
        self.assertEqual(self.client.post("/api/escenarios/caso-1-base/serie").status_code, 503)
        self.assertEqual(self.client.post("/api/escenarios/caso-1-base/mapa/guardar").status_code, 503)
        mapa1 = self.client.get("/api/escenarios/caso-1-base/mapa").json()
        self.assertFalse(mapa1["mapa_guardado"]["disponible"])
        self.assertIn("desglose_costo", frente1[0])
        self.assertIn("paneles_activos", frente1[0])


if __name__ == "__main__":
    unittest.main()
