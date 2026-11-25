"""Pruebas unitarias para la carga, gestión local y validación de integridad de HelioGen."""

from __future__ import annotations

import copy
import json
import shutil
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

from heliogen.datos import (
    ErrorConexionNasaPower,
    ErrorIntegridadDatos,
    agregar_modelo_catalogo,
    cargar_base_conocimiento,
    cargar_escenario,
    crear_escenario,
    descargar_serie_nasa_power,
    eliminar_escenario,
    eliminar_modelo_catalogo,
    listar_escenarios,
    listar_modelos_catalogo,
    modificar_escenario,
    modificar_modelo_catalogo,
    obtener_modelo_catalogo,
    validar_integridad,
)

RUTA_BASE = Path(__file__).resolve().parent.parent / "data" / "base-conocimiento.json"
RUTA_CATALOGO = Path(__file__).resolve().parent.parent / "data" / "catalogo.json"
RUTA_ESCENARIO_EJEMPLO = (
    Path(__file__).resolve().parent.parent / "data" / "escenarios" / "escenario-ejemplo.json"
)


def _cargar_copia_base() -> dict:
    return copy.deepcopy(cargar_base_conocimiento(RUTA_BASE))


def _escenario_valido_prueba(escenario_id: str = "escenario-prueba") -> dict:
    return {
        "escenario": {
            "id": escenario_id,
            "sitio_id": "SITIO-TEST",
            "anio": 2025,
            "celda_m": 0.5,
            "eta_fija": 0.85,
            "separacion_filas_m": 0.5,
            "pasillo_m": 0.8,
            "moneda": "MXN",
            "fecha_base": "2026-11-25",
        },
        "sitio": {
            "id": "SITIO-TEST",
            "nombre": "Clínica Rural de Prueba",
            "latitud": 17.0,
            "longitud": -96.7,
            "lat0": 17.0,
            "lon0": -96.7,
            "zona_horaria": "America/Mexico_City",
            "albedo": 0.2,
            "fuente": "Levantamiento de prueba",
            "fecha": "2026-11-25",
        },
        "zona_terreno": [
            {
                "id": "Z-PERM",
                "sitio_id": "SITIO-TEST",
                "poligono_latlon": [[17.0, -96.7], [17.0002, -96.7], [17.0002, -96.6998], [17.0, -96.6998]],
                "clase": "permitida",
                "tarifa_preparacion_MXN_m2": 80,
                "fuente": "Plano de prueba",
                "fecha": "2026-11-25",
            }
        ],
        "obstaculo": [
            {
                "id": "OBS-1",
                "sitio_id": "SITIO-TEST",
                "poligono_latlon": [[17.00005, -96.69995], [17.00007, -96.69995], [17.00007, -96.69993], [17.00005, -96.69993]],
                "altura_m": 4.0,
                "tipo": "arbol",
                "protegido": True,
                "clase": "prohibida",
                "fuente": "Levantamiento de prueba",
                "fecha": "2026-11-25",
            }
        ],
        "perfil_demanda": {
            "id": "DEM-TEST",
            "sitio_id": "SITIO-TEST",
            "D_dia_kWh_dia": 12.5,
            "fuente": "Bitácora de prueba",
            "fecha": "2026-11-25",
        },
        "regla_costo": [
            {
                "id": "RC-1",
                "concepto": "soporte",
                "tarifa_MXN": 750,
                "unidad": "por panel",
                "fuente": "Estimado base",
                "fecha": "2026-11-25",
                "calidad": "estimado",
            }
        ],
    }


def _modelo_valido_prueba(modelo_id: str = "QCELLS-G10-410") -> dict:
    return {
        "id": modelo_id,
        "fabricante": "Qcells",
        "modelo": "Q.PEAK DUO BLK ML-G10+ 410",
        "P_STC_W": 410,
        "largo_mm": 1879,
        "ancho_mm": 1045,
        "eficiencia": 0.209,
        "coef_temp_Pmax_pct_C": -0.34,
        "NOCT_C": 43,
        "precio_ref_MXN": 3690,
        "fuente": "Ficha técnica de prueba",
        "fecha": "2026-11-25",
    }


class TestIntegridadDatos(unittest.TestCase):
    def test_cargar_base_conocimiento_real(self) -> None:
        datos = cargar_base_conocimiento(RUTA_BASE)
        self.assertTrue(validar_integridad(datos))
        self.assertEqual(len(datos["catalogo"]), 4)

    def test_cargar_catalogo_y_escenario_ejemplo_vacio(self) -> None:
        catalogo = json.loads(RUTA_CATALOGO.read_text(encoding="utf-8"))
        self.assertEqual(len(catalogo["catalogo"]), 4)

        escenario = json.loads(RUTA_ESCENARIO_EJEMPLO.read_text(encoding="utf-8"))
        self.assertIsNone(escenario["sitio"])
        self.assertIsNone(escenario["perfil_demanda"])
        self.assertIsNone(escenario["serie_meteorologica"])
        self.assertIsNone(escenario["escenario"]["id"])

    def test_rechaza_panel_sin_noct(self) -> None:
        datos = _cargar_copia_base()
        del datos["catalogo"][0]["NOCT_C"]
        with self.assertRaisesRegex(ErrorIntegridadDatos, "NOCT_C"):
            validar_integridad(datos)

        datos_nulo = _cargar_copia_base()
        datos_nulo["catalogo"][1]["NOCT_C"] = None
        with self.assertRaisesRegex(ErrorIntegridadDatos, "NOCT_C"):
            validar_integridad(datos_nulo)

    def test_regla_1_panel_activo_modelo_inexistente(self) -> None:
        datos = _cargar_copia_base()
        datos["paneles"] = [{"a_i": 1, "m_i": "MODELO-INEXISTENTE"}]
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 1"):
            validar_integridad(datos)

    def test_regla_2_celda_candidata_en_zona_prohibida(self) -> None:
        datos = _cargar_copia_base()
        datos["colocacion_candidata"] = [
            {"id": "C1", "escenario_id": "E1", "columna": 0, "fila": 0, "clase_celda": "prohibida"}
        ]
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 2"):
            validar_integridad(datos)

    def test_regla_3_obstaculo_protegido_no_prohibido(self) -> None:
        datos = _cargar_copia_base()
        datos["zona_terreno"] = [{"id": "Z1", "sitio_id": "S1", "clase": "permitida"}]
        datos["obstaculo"] = [{"id": "O1", "sitio_id": "S1", "protegido": True, "zona_id": "Z1"}]
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 3"):
            validar_integridad(datos)

    def test_regla_4_serie_meteorologica_incompleta_o_hueco_mayor_24h(self) -> None:
        datos = _cargar_copia_base()
        datos["serie_meteorologica"] = {"id": "SM1", "horas": [{"GHI": 500}] * 100}
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 4"):
            validar_integridad(datos)

        datos_hueco = _cargar_copia_base()
        horas = [{"GHI": 500}] * 8760
        for i in range(25):
            horas[100 + i] = {"GHI": None}
        datos_hueco["serie_meteorologica"] = {"id": "SM1", "horas": horas}
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 4"):
            validar_integridad(datos_hueco)

    def test_regla_5_tarifa_sin_fuente_fecha_o_calidad(self) -> None:
        datos = _cargar_copia_base()
        datos["regla_costo"] = [
            {"id": "R1", "concepto": "soporte", "tarifa_MXN": 750, "unidad": "por panel", "calidad": "estimado"}
        ]
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 5"):
            validar_integridad(datos)

    def test_regla_6_escenario_activo_incompleto(self) -> None:
        datos = _cargar_copia_base()
        datos["escenario"] = {"id": "ESC-1", "sitio_id": "SITIO-1"}
        with self.assertRaisesRegex(ErrorIntegridadDatos, "Regla 6"):
            validar_integridad(datos)

    def test_cargar_base_desde_archivo_temporal_sin_noct(self) -> None:
        datos = _cargar_copia_base()
        del datos["catalogo"][0]["NOCT_C"]
        with tempfile.TemporaryDirectory() as tmp_dir:
            archivo = Path(tmp_dir) / "sin_noct.json"
            archivo.write_text(json.dumps(datos), encoding="utf-8")
            with self.assertRaisesRegex(ErrorIntegridadDatos, "NOCT_C"):
                cargar_base_conocimiento(archivo)


class TestGestionCatalogoYEscenarios(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir_tmp = Path(self.tmp.name)
        self.ruta_catalogo = self.dir_tmp / "catalogo.json"
        shutil.copy2(RUTA_CATALOGO, self.ruta_catalogo)
        self.dir_escenarios = self.dir_tmp / "escenarios"
        self.dir_escenarios.mkdir()

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_crud_catalogo_local(self) -> None:
        inicial = listar_modelos_catalogo(self.ruta_catalogo)
        self.assertEqual(len(inicial), 4)

        nuevo = _modelo_valido_prueba()
        guardado = agregar_modelo_catalogo(nuevo, ruta_catalogo=self.ruta_catalogo)
        self.assertEqual(guardado["id"], nuevo["id"])
        self.assertEqual(len(listar_modelos_catalogo(self.ruta_catalogo)), 5)

        modificado = modificar_modelo_catalogo(
            nuevo["id"],
            {"precio_ref_MXN": 3800, "fuente": "Cotización actualizada"},
            ruta_catalogo=self.ruta_catalogo,
        )
        self.assertEqual(modificado["precio_ref_MXN"], 3800)
        self.assertEqual(obtener_modelo_catalogo(nuevo["id"], self.ruta_catalogo)["precio_ref_MXN"], 3800)

        self.assertTrue(eliminar_modelo_catalogo(nuevo["id"], ruta_catalogo=self.ruta_catalogo))
        self.assertEqual(len(listar_modelos_catalogo(self.ruta_catalogo)), 4)

    def test_agregar_modelo_sin_noct_se_rechaza(self) -> None:
        modelo = _modelo_valido_prueba("SIN-NOCT-400")
        del modelo["NOCT_C"]

        with self.assertRaisesRegex(ErrorIntegridadDatos, "NOCT_C"):
            agregar_modelo_catalogo(modelo, ruta_catalogo=self.ruta_catalogo)

        self.assertEqual(len(listar_modelos_catalogo(self.ruta_catalogo)), 4)

    def test_precio_referencia_regla_9_mxn_solo_si_se_pide(self) -> None:
        modelo = _modelo_valido_prueba("REGLA-9-450")
        modelo["P_STC_W"] = 450
        del modelo["precio_ref_MXN"]

        with self.assertRaisesRegex(ErrorIntegridadDatos, "precio_ref_MXN"):
            agregar_modelo_catalogo(modelo, ruta_catalogo=self.ruta_catalogo, calcular_precio_referencia=False)

        agregado = agregar_modelo_catalogo(
            modelo,
            ruta_catalogo=self.ruta_catalogo,
            calcular_precio_referencia=True,
        )
        self.assertEqual(agregado["precio_ref_MXN"], 4050.0)

    def test_crud_escenarios_local_sin_internet(self) -> None:
        esc = _escenario_valido_prueba("clinica-sierra")
        creado = crear_escenario(
            esc,
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
        )
        ruta_guardada = self.dir_escenarios / "clinica-sierra" / "escenario.json"
        self.assertTrue(ruta_guardada.is_file())
        self.assertEqual(creado["escenario"]["id"], "clinica-sierra")

        listados = listar_escenarios(self.dir_escenarios)
        self.assertEqual(len(listados), 1)
        self.assertEqual(listados[0]["escenario"]["id"], "clinica-sierra")

        modificado = modificar_escenario(
            "clinica-sierra",
            {"perfil_demanda": {**esc["perfil_demanda"], "D_dia_kWh_dia": 15.0}},
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
        )
        self.assertEqual(modificado["perfil_demanda"]["D_dia_kWh_dia"], 15.0)
        cargado = cargar_escenario(
            "clinica-sierra",
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
        )
        self.assertEqual(cargado["perfil_demanda"]["D_dia_kWh_dia"], 15.0)

        self.assertTrue(eliminar_escenario("clinica-sierra", directorio_escenarios=self.dir_escenarios))
        self.assertFalse(ruta_guardada.exists())

    def test_escenario_sin_perfil_demanda_no_se_guarda(self) -> None:
        esc = _escenario_valido_prueba("sin-demanda")
        esc["perfil_demanda"] = None

        with self.assertRaisesRegex(ErrorIntegridadDatos, "perfil_demanda"):
            crear_escenario(
                esc,
                directorio_escenarios=self.dir_escenarios,
                ruta_catalogo=self.ruta_catalogo,
            )

        ruta_esperada = self.dir_escenarios / "sin-demanda" / "escenario.json"
        self.assertFalse(ruta_esperada.exists())

    def test_descarga_nasa_power_sin_conexion_no_borra_serie_existente(self) -> None:
        esc = _escenario_valido_prueba("clinica-offline")
        crear_escenario(
            esc,
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
        )
        ruta_serie = self.dir_escenarios / "clinica-offline" / "serie_meteorologica.json"
        serie_previa = {
            "id": "SERIE-PREVIA",
            "sitio_id": "SITIO-TEST",
            "anio": 2024,
            "fuente": "Respaldo local previo",
            "fecha_descarga": "2026-11-24",
            "horas": [{"timestamp": "2024-01-01T00:00:00Z", "ALLSKY_SFC_SW_DWN": 0.0, "T2M": 15.0}],
        }
        ruta_serie.write_text(json.dumps(serie_previa), encoding="utf-8")

        def _sin_internet(_url: str, _timeout: float) -> dict:
            raise urllib.error.URLError("Sin red")

        with self.assertRaisesRegex(ErrorConexionNasaPower, "conexión a internet"):
            descargar_serie_nasa_power(
                esc["sitio"],
                2025,
                escenario_id="clinica-offline",
                directorio_escenarios=self.dir_escenarios,
                http_get=_sin_internet,
            )

        self.assertTrue(ruta_serie.is_file())
        contenido_actual = json.loads(ruta_serie.read_text(encoding="utf-8"))
        self.assertEqual(contenido_actual, serie_previa)

    def test_descarga_nasa_power_guarda_serie_con_fuente_y_fecha(self) -> None:
        esc = _escenario_valido_prueba("clinica-online-sim")
        crear_escenario(
            esc,
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
        )

        inicio = datetime(2025, 1, 1, 0, tzinfo=timezone.utc)
        ghi_map: dict[str, float] = {}
        t2m_map: dict[str, float] = {}
        for h in range(8760):
            dt = inicio + timedelta(hours=h)
            clave = dt.strftime("%Y%m%d%H")
            ghi_map[clave] = 500.0 if 6 <= dt.hour <= 18 else 0.0
            t2m_map[clave] = 20.0

        urls_consultadas: list[str] = []

        def _respuesta_simulada(url: str, _timeout: float) -> dict:
            urls_consultadas.append(url)
            return {
                "properties": {
                    "parameter": {
                        "ALLSKY_SFC_SW_DWN": ghi_map,
                        "T2M": t2m_map,
                    }
                }
            }

        serie = descargar_serie_nasa_power(
            esc["sitio"],
            2025,
            escenario_id="clinica-online-sim",
            directorio_escenarios=self.dir_escenarios,
            http_get=_respuesta_simulada,
        )

        self.assertEqual(len(urls_consultadas), 1)
        self.assertIn("community=RE", urls_consultadas[0])
        self.assertIn("ALLSKY_SFC_SW_DWN", urls_consultadas[0])
        self.assertIn("T2M", urls_consultadas[0])
        self.assertIn("time-standard=UTC", urls_consultadas[0])
        self.assertEqual(len(serie["horas"]), 8760)
        self.assertIn("NASA POWER", serie["fuente"])
        self.assertTrue(serie["fecha_descarga"])

        ruta_serie = self.dir_escenarios / "clinica-online-sim" / "serie_meteorologica.json"
        self.assertTrue(ruta_serie.is_file())
        cargado = cargar_escenario(
            "clinica-online-sim",
            directorio_escenarios=self.dir_escenarios,
            ruta_catalogo=self.ruta_catalogo,
            requerir_serie=True,
        )
        self.assertEqual(len(cargado["serie_meteorologica"]["horas"]), 8760)


if __name__ == "__main__":
    unittest.main()
