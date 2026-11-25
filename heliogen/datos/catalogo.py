"""Gestión local del catálogo de paneles fotovoltaicos (data/catalogo.json)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from .base_conocimiento import (
    ErrorIntegridadDatos,
    _es_numero,
    _es_texto_valido,
    _validar_catalogo,
)

RAIZ_PROYECTO = Path(__file__).resolve().parent.parent.parent
RUTA_CATALOGO_POR_DEFECTO = RAIZ_PROYECTO / "data" / "catalogo.json"
RUTA_BASE_CONOCIMIENTO_POR_DEFECTO = RAIZ_PROYECTO / "data" / "base-conocimiento.json"
REGLA_MXN_POR_WP = 9.0

CAMPOS_MINIMOS_DESCRIPCION = {
    "P_STC_W": "potencia nominal en STC (P_STC_W)",
    "largo_mm": "dimensiones — largo (largo_mm)",
    "ancho_mm": "dimensiones — ancho (ancho_mm)",
    "eficiencia": "eficiencia (eficiencia)",
    "coef_temp_Pmax_pct_C": "coeficiente de temperatura de Pmax (coef_temp_Pmax_pct_C)",
    "NOCT_C": "temperatura nominal de operación (NOCT_C)",
    "precio_ref_MXN": "precio de referencia (precio_ref_MXN)",
    "fuente": "fuente del precio/ficha (fuente)",
    "fecha": "fecha del precio/ficha (fecha)",
}


def _leer_archivo_catalogo(ruta_catalogo: str | Path) -> tuple[Path, dict[str, Any]]:
    """Lee el archivo JSON del catálogo y devuelve (ruta, contenido)."""
    ruta = Path(ruta_catalogo)
    if not ruta.is_file():
        raise FileNotFoundError(f"No se encontró el archivo de catálogo: {ruta}")
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    if not isinstance(datos, dict) or not isinstance(datos.get("catalogo"), list):
        raise ErrorIntegridadDatos(f"Formato inválido en archivo de catálogo '{ruta}'.")
    return ruta, datos


def _guardar_archivo_catalogo(ruta: Path, datos: dict[str, Any]) -> None:
    """Guarda el catálogo en disco y sincroniza data/base-conocimiento.json cuando aplica."""
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(datos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if ruta.resolve() == RUTA_CATALOGO_POR_DEFECTO.resolve() and RUTA_BASE_CONOCIMIENTO_POR_DEFECTO.is_file():
        base = json.loads(RUTA_BASE_CONOCIMIENTO_POR_DEFECTO.read_text(encoding="utf-8"))
        base["catalogo"] = copy.deepcopy(datos["catalogo"])
        RUTA_BASE_CONOCIMIENTO_POR_DEFECTO.write_text(
            json.dumps(base, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )


def _preparar_y_validar_modelo(
    modelo: dict[str, Any],
    calcular_precio_referencia: bool = False,
) -> dict[str, Any]:
    """Valida los 6 datos mínimos de la regla de ampliación y retorna una copia normalizada."""
    if not isinstance(modelo, dict):
        raise ErrorIntegridadDatos("El modelo debe ser un diccionario.")

    candidato = copy.deepcopy(modelo)
    if not _es_texto_valido(candidato.get("id")):
        raise ErrorIntegridadDatos("Falta el identificador obligatorio del modelo ('id').")

    for campo in ("P_STC_W", "largo_mm", "ancho_mm", "eficiencia", "coef_temp_Pmax_pct_C", "NOCT_C"):
        if campo not in candidato or candidato[campo] is None:
            desc = CAMPOS_MINIMOS_DESCRIPCION[campo]
            raise ErrorIntegridadDatos(
                f"No se puede registrar el modelo '{candidato['id']}': falta {desc}."
            )

    if candidato.get("precio_ref_MXN") is None:
        if calcular_precio_referencia:
            p_stc = candidato["P_STC_W"]
            if not _es_numero(p_stc) or p_stc <= 0:
                raise ErrorIntegridadDatos(
                    f"No se puede calcular precio de referencia para '{candidato['id']}': 'P_STC_W' inválido."
                )
            candidato["precio_ref_MXN"] = round(float(p_stc) * REGLA_MXN_POR_WP, 2)
        else:
            raise ErrorIntegridadDatos(
                f"No se puede registrar el modelo '{candidato['id']}': falta {CAMPOS_MINIMOS_DESCRIPCION['precio_ref_MXN']}."
            )

    for campo_meta in ("fuente", "fecha"):
        if not _es_texto_valido(candidato.get(campo_meta)):
            raise ErrorIntegridadDatos(
                f"No se puede registrar el modelo '{candidato['id']}': falta {CAMPOS_MINIMOS_DESCRIPCION[campo_meta]}."
            )

    _validar_catalogo({"catalogo": [candidato]})
    return candidato


def listar_modelos_catalogo(ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO) -> list[dict[str, Any]]:
    """Lista todos los modelos registrados en el catálogo."""
    _, datos = _leer_archivo_catalogo(ruta_catalogo)
    _validar_catalogo(datos)
    return copy.deepcopy(datos["catalogo"])


def obtener_modelo_catalogo(
    modelo_id: str,
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
) -> dict[str, Any]:
    """Obtiene un modelo específico por su ID desde el catálogo."""
    _, datos = _leer_archivo_catalogo(ruta_catalogo)
    for modelo in datos["catalogo"]:
        if modelo.get("id") == modelo_id:
            return copy.deepcopy(modelo)
    raise KeyError(f"No existe el modelo '{modelo_id}' en el catálogo.")


def agregar_modelo_catalogo(
    modelo: dict[str, Any],
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
    calcular_precio_referencia: bool = False,
) -> dict[str, Any]:
    """Añade un modelo al catálogo tras validar los 6 datos mínimos de 02-datos-catalogo.md §1."""
    ruta, datos = _leer_archivo_catalogo(ruta_catalogo)
    nuevo = _preparar_y_validar_modelo(modelo, calcular_precio_referencia=calcular_precio_referencia)

    if any(m.get("id") == nuevo["id"] for m in datos["catalogo"]):
        raise ErrorIntegridadDatos(f"El modelo '{nuevo['id']}' ya existe en el catálogo.")

    datos["catalogo"].append(nuevo)
    _validar_catalogo(datos)
    _guardar_archivo_catalogo(ruta, datos)
    return copy.deepcopy(nuevo)


anadir_modelo_catalogo = agregar_modelo_catalogo


def modificar_modelo_catalogo(
    modelo_id: str,
    cambios: dict[str, Any],
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
    calcular_precio_referencia: bool = False,
) -> dict[str, Any]:
    """Modifica un modelo existente en el catálogo, revalidando sus 6 datos mínimos antes de guardar."""
    if not isinstance(cambios, dict):
        raise ErrorIntegridadDatos("Los cambios del modelo deben proporcionarse como un diccionario.")
    if "id" in cambios and cambios["id"] != modelo_id:
        raise ErrorIntegridadDatos("No se permite cambiar el 'id' de un modelo existente.")

    ruta, datos = _leer_archivo_catalogo(ruta_catalogo)
    indice = next((i for i, m in enumerate(datos["catalogo"]) if m.get("id") == modelo_id), None)
    if indice is None:
        raise KeyError(f"No existe el modelo '{modelo_id}' en el catálogo.")

    actualizado = copy.deepcopy(datos["catalogo"][indice])
    actualizado.update(copy.deepcopy(cambios))
    validado = _preparar_y_validar_modelo(
        actualizado,
        calcular_precio_referencia=calcular_precio_referencia,
    )

    datos["catalogo"][indice] = validado
    _validar_catalogo(datos)
    _guardar_archivo_catalogo(ruta, datos)
    return copy.deepcopy(validado)


def eliminar_modelo_catalogo(
    modelo_id: str,
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
) -> bool:
    """Elimina un modelo del catálogo, evitando dejar el catálogo vacío."""
    ruta, datos = _leer_archivo_catalogo(ruta_catalogo)
    restantes = [m for m in datos["catalogo"] if m.get("id") != modelo_id]
    if len(restantes) == len(datos["catalogo"]):
        raise KeyError(f"No existe el modelo '{modelo_id}' en el catálogo.")
    if not restantes:
        raise ErrorIntegridadDatos("No se puede eliminar el último modelo del catálogo.")

    datos["catalogo"] = restantes
    _validar_catalogo(datos)
    _guardar_archivo_catalogo(ruta, datos)
    return True
