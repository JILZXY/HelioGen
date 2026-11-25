"""Pruebas unitarias para la carga y validación de integridad de HelioGen."""

from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from heliogen.datos import (
    ErrorIntegridadDatos,
    cargar_base_conocimiento,
    validar_integridad,
)

RUTA_BASE = Path(__file__).resolve().parent.parent / "data" / "base-conocimiento.json"
RUTA_CATALOGO = Path(__file__).resolve().parent.parent / "data" / "catalogo.json"
RUTA_ESCENARIO_EJEMPLO = (
    Path(__file__).resolve().parent.parent / "data" / "escenarios" / "escenario-ejemplo.json"
)


def _cargar_copia_base() -> dict:
    return copy.deepcopy(cargar_base_conocimiento(RUTA_BASE))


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


if __name__ == "__main__":
    unittest.main()
