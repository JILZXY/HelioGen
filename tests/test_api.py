"""Pruebas unitarias y de integración para la API local FastAPI de HelioGen (Fase 4)."""

from __future__ import annotations

import asyncio
import json
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

import httpx

from heliogen.api import crear_app
from heliogen.datos import ErrorConexionNasaPower
from tests.test_datos import RUTA_BASE, RUTA_CATALOGO, _modelo_valido_prueba
from tests.test_evaluacion import _escenario_base_prueba, _serie_anual_sintetica


class _ClienteASGI:
    """Cliente HTTP síncrono ligero sobre httpx.ASGITransport sin usar TestClient."""

    def __init__(self, app: Any) -> None:
        self._app = app

    def request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        async def _call() -> httpx.Response:
            transport = httpx.ASGITransport(app=self._app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                return await client.request(method, url, **kwargs)

        return asyncio.run(_call())

    def get(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("POST", url, **kwargs)

    def put(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("PUT", url, **kwargs)

    def delete(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("DELETE", url, **kwargs)


def _escenario_api_prueba(escenario_id: str = "clinica-api", tamano_terreno_m: float = 5.0) -> dict:
    """Escenario válido sin serie meteorológica para probar creación y flujo vía API."""
    esc = _escenario_base_prueba(d_dia=4.0, con_obstaculo_sur=True, tamano_terreno_m=tamano_terreno_m)
    esc.pop("catalogo", None)
    esc.pop("serie_meteorologica", None)
    esc["escenario"]["id"] = escenario_id
    return esc


class TestApiHelioGen(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir_tmp = Path(self.tmp.name)
        self.ruta_catalogo = self.dir_tmp / "catalogo.json"
        self.ruta_base = self.dir_tmp / "base-conocimiento.json"
        self.dir_escenarios = self.dir_tmp / "escenarios"
        shutil.copy2(RUTA_CATALOGO, self.ruta_catalogo)
        shutil.copy2(RUTA_BASE, self.ruta_base)
        self.dir_escenarios.mkdir()

        self.en_linea = False
        self.simular_sin_internet = True

        def _descargador(
            sitio: dict,
            anio: int,
            escenario_id: str | None = None,
            directorio_escenarios: Path = self.dir_escenarios,
        ):
            if self.simular_sin_internet:
                raise ErrorConexionNasaPower(
                    "No hay conexión a internet para consultar NASA POWER. La serie previa permanece intacta."
                )
            serie = _serie_anual_sintetica()
            serie["anio"] = anio
            serie["sitio_id"] = sitio.get("id")
            serie["fecha_descarga"] = "2026-11-25"
            if escenario_id:
                ruta_serie = Path(directorio_escenarios) / escenario_id / "serie_meteorologica.json"
                ruta_serie.write_text(json.dumps(serie, indent=2), encoding="utf-8")
            return serie

        self.app = crear_app(
            ruta_catalogo=self.ruta_catalogo,
            ruta_base_conocimiento=self.ruta_base,
            directorio_escenarios=self.dir_escenarios,
            verificar_conexion=lambda: self.en_linea,
            descargador_serie=_descargador,
        )
        self.client = _ClienteASGI(self.app)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_estado_y_metadatos(self) -> None:
        resp = self.client.get("/api/estado")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertFalse(body["en_linea"])
        self.assertIn("HelioGen", body["version_datos"])
        self.assertIsNone(body["fecha_ultima_descarga"])
        self.assertEqual(body["parametros_nsga2"]["poblacion"], 100)
        self.assertEqual(body["parametros_nsga2"]["generaciones_max"], 200)

        self.en_linea = True
        resp2 = self.client.get("/api/estado")
        self.assertEqual(resp2.status_code, 200)
        self.assertTrue(resp2.json()["en_linea"])

    def test_crud_catalogo_y_rechazo_sin_noct(self) -> None:
        resp_list = self.client.get("/api/catalogo")
        self.assertEqual(resp_list.status_code, 200)
        self.assertEqual(len(resp_list.json()), 4)

        sin_noct = _modelo_valido_prueba("SIN-NOCT-API")
        del sin_noct["NOCT_C"]
        resp_err = self.client.post("/api/catalogo", json=sin_noct)
        self.assertEqual(resp_err.status_code, 422)
        self.assertIn("NOCT_C", resp_err.json()["detail"])

        valido = _modelo_valido_prueba("API-MODEL-410")
        resp_ok = self.client.post("/api/catalogo", json=valido)
        self.assertEqual(resp_ok.status_code, 201)
        self.assertEqual(resp_ok.json()["id"], "API-MODEL-410")

        resp_put = self.client.put(
            "/api/catalogo/API-MODEL-410",
            json={"precio_ref_MXN": 3750, "fuente": "Cotización API"},
        )
        self.assertEqual(resp_put.status_code, 200)
        self.assertEqual(resp_put.json()["precio_ref_MXN"], 3750)

        resp_del = self.client.delete("/api/catalogo/API-MODEL-410")
        self.assertEqual(resp_del.status_code, 200)
        self.assertTrue(resp_del.json()["eliminado"])
        self.assertEqual(len(self.client.get("/api/catalogo").json()), 4)

    def test_crud_escenarios_y_rechazo_sin_demanda(self) -> None:
        invalido = _escenario_api_prueba("esc-sin-demanda")
        invalido["perfil_demanda"] = None
        resp_err = self.client.post("/api/escenarios", json=invalido)
        self.assertEqual(resp_err.status_code, 422)
        self.assertIn("perfil_demanda", resp_err.json()["detail"])
        self.assertFalse((self.dir_escenarios / "esc-sin-demanda" / "escenario.json").exists())

        valido = _escenario_api_prueba("esc-valido")
        resp_post = self.client.post("/api/escenarios", json=valido)
        self.assertEqual(resp_post.status_code, 201)
        self.assertEqual(resp_post.json()["escenario"]["id"], "esc-valido")

        resp_lista = self.client.get("/api/escenarios")
        self.assertEqual(resp_lista.status_code, 200)
        self.assertEqual(len(resp_lista.json()), 1)
        self.assertFalse(resp_lista.json()[0]["tiene_serie"])

        resp_get = self.client.get("/api/escenarios/esc-valido")
        self.assertEqual(resp_get.status_code, 200)

        resp_put = self.client.put(
            "/api/escenarios/esc-valido",
            json={"perfil_demanda": {**valido["perfil_demanda"], "D_dia_kWh_dia": 5.5}},
        )
        self.assertEqual(resp_put.status_code, 200)
        self.assertEqual(resp_put.json()["perfil_demanda"]["D_dia_kWh_dia"], 5.5)

        resp_del = self.client.delete("/api/escenarios/esc-valido")
        self.assertEqual(resp_del.status_code, 200)
        self.assertEqual(len(self.client.get("/api/escenarios").json()), 0)

    def test_serie_offline_503_conserva_existente_y_mapa_local(self) -> None:
        esc = _escenario_api_prueba("esc-mapa-serie")
        self.assertEqual(self.client.post("/api/escenarios", json=esc).status_code, 201)

        ruta_serie = self.dir_escenarios / "esc-mapa-serie" / "serie_meteorologica.json"
        serie_previa = _serie_anual_sintetica()
        serie_previa["id"] = "PREVIA"
        serie_previa["fecha_descarga"] = "2026-11-20"
        ruta_serie.write_text(json.dumps(serie_previa), encoding="utf-8")

        resp_503 = self.client.post("/api/escenarios/esc-mapa-serie/serie", json={"anio": 2025})
        self.assertEqual(resp_503.status_code, 503)
        self.assertIn("internet", resp_503.json()["detail"].lower())
        self.assertEqual(json.loads(ruta_serie.read_text(encoding="utf-8")), serie_previa)

        self.simular_sin_internet = False
        resp_ok = self.client.post("/api/escenarios/esc-mapa-serie/serie", json={"anio": 2025})
        self.assertEqual(resp_ok.status_code, 200)
        self.assertEqual(resp_ok.json()["total_horas"], 8760)
        self.assertEqual(self.client.get("/api/estado").json()["fecha_ultima_descarga"], "2026-11-25")

        resp_mapa = self.client.get("/api/escenarios/esc-mapa-serie/mapa?incluir_celdas=true")
        self.assertEqual(resp_mapa.status_code, 200)
        mapa = resp_mapa.json()
        self.assertGreater(len(mapa["predio"]), 0)
        self.assertEqual(len(mapa["zonas"]), 1)
        self.assertEqual(len(mapa["obstaculos"]), 1)
        self.assertGreater(mapa["total_celdas_candidatas"], 0)
        self.assertEqual(len(mapa["celdas_candidatas"]), mapa["total_celdas_candidatas"])

    def test_flujo_completo_sin_internet_ejecutar_y_leer_frente(self) -> None:
        nuevo_modelo = _modelo_valido_prueba("API-FULL-455")
        self.assertEqual(self.client.post("/api/catalogo", json=nuevo_modelo).status_code, 201)

        esc = _escenario_api_prueba("esc-ejecucion", tamano_terreno_m=5.0)
        esc["obstaculo"] = []
        self.assertEqual(self.client.post("/api/escenarios", json=esc).status_code, 201)

        resp_sin_serie = self.client.post("/api/escenarios/esc-ejecucion/ejecutar", json={})
        self.assertEqual(resp_sin_serie.status_code, 422)

        serie_local = _serie_anual_sintetica()
        ruta_serie = self.dir_escenarios / "esc-ejecucion" / "serie_meteorologica.json"
        ruta_serie.write_text(json.dumps(serie_local), encoding="utf-8")

        resp_exec = self.client.post("/api/escenarios/esc-ejecucion/ejecutar")
        self.assertEqual(resp_exec.status_code, 202)
        exec_id = resp_exec.json()["id"]
        self.assertTrue(exec_id)

        datos_exec = None
        for _ in range(180):
            r = self.client.get(f"/api/ejecuciones/{exec_id}")
            self.assertEqual(r.status_code, 200)
            datos_exec = r.json()
            if datos_exec["estado"] in ("completado", "error"):
                break
            time.sleep(0.25)

        self.assertIsNotNone(datos_exec)
        self.assertEqual(datos_exec["estado"], "completado", datos_exec.get("error"))
        self.assertTrue(datos_exec["existe_factible"])
        self.assertGreater(len(datos_exec["frente_pareto"]), 1)
        self.assertGreater(len(datos_exec["historial"]), 0)
        self.assertEqual(datos_exec["parametros_usados"]["poblacion"], 100)
        self.assertEqual(datos_exec["parametros_usados"]["generaciones_max"], 200)
        self.assertGreaterEqual(datos_exec["metricas"]["R_peor_min"], 1.0)
        self.assertIn("proporcion_factibles_final", datos_exec["metricas"])
        self.assertIn("tiempo_total_s", datos_exec["metricas"])
        self.assertIn("progreso", datos_exec)
        self.assertEqual(datos_exec["progreso"]["porcentaje"], 100.0)
        self.assertEqual(
            datos_exec["progreso"]["generacion_actual"],
            datos_exec["metricas"]["generaciones_ejecutadas"],
        )

    def test_sirve_frontend_estatico_cuando_existe_dist(self) -> None:
        dist_dir = self.dir_tmp / "dist"
        (dist_dir / "assets").mkdir(parents=True)
        (dist_dir / "index.html").write_text("<html><body><h1>HelioGen UI</h1></body></html>", encoding="utf-8")

        app_con_front = crear_app(
            ruta_catalogo=self.ruta_catalogo,
            ruta_base_conocimiento=self.ruta_base,
            directorio_escenarios=self.dir_escenarios,
            verificar_conexion=lambda: False,
            directorio_frontend=dist_dir,
        )
        cliente = _ClienteASGI(app_con_front)

        r_home = cliente.get("/")
        self.assertEqual(r_home.status_code, 200)
        self.assertIn("HelioGen UI", r_home.text)

        r_api_404 = cliente.get("/api/inexistente")
        self.assertEqual(r_api_404.status_code, 404)


if __name__ == "__main__":
    unittest.main()
