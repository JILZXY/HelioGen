"""Gestión local de escenarios en data/escenarios/<id>/escenario.json."""

from __future__ import annotations

import copy
import json
import shutil
from pathlib import Path
from typing import Any

from .base_conocimiento import (
    ErrorIntegridadDatos,
    _es_texto_valido,
    validar_integridad,
)
from .catalogo import RUTA_CATALOGO_POR_DEFECTO, listar_modelos_catalogo

RAIZ_PROYECTO = Path(__file__).resolve().parent.parent.parent
DIR_ESCENARIOS_POR_DEFECTO = RAIZ_PROYECTO / "data" / "escenarios"


def _validar_id_escenario(escenario_id: Any) -> str:
    """Valida que el ID del escenario sea un nombre de carpeta seguro y no vacío."""
    if not _es_texto_valido(escenario_id):
        raise ErrorIntegridadDatos("El escenario debe tener un 'escenario.id' válido y no vacío.")
    limpio = escenario_id.strip()
    if any(sep in limpio for sep in ("/", "\\", "..")):
        raise ErrorIntegridadDatos(f"Identificador de escenario inválido: {escenario_id!r}.")
    return limpio


def _ruta_carpeta_escenario(escenario_id: str, directorio_escenarios: str | Path) -> Path:
    """Devuelve la ruta de la carpeta data/escenarios/<id>."""
    limpio = _validar_id_escenario(escenario_id)
    return Path(directorio_escenarios) / limpio


def _normalizar_escenario(datos_escenario: dict[str, Any]) -> dict[str, Any]:
    """Construye una copia normalizada con las claves esperadas del escenario."""
    if not isinstance(datos_escenario, dict):
        raise ErrorIntegridadDatos("El escenario debe ser un diccionario.")

    copia = copy.deepcopy(datos_escenario)
    copia.setdefault("zona_terreno", [])
    copia.setdefault("obstaculo", [])
    copia.setdefault("colocacion_candidata", [])
    copia.setdefault("serie_meteorologica", None)
    return copia


def validar_escenario(
    datos_escenario: dict[str, Any],
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
    requerir_serie: bool = False,
) -> dict[str, Any]:
    """Valida la integridad completa de un escenario contra el catálogo y las 6 reglas."""
    escenario_norm = _normalizar_escenario(datos_escenario)
    meta = escenario_norm.get("escenario")
    if not isinstance(meta, dict):
        raise ErrorIntegridadDatos("Falta el bloque 'escenario' con su 'id' y parámetros.")
    _validar_id_escenario(meta.get("id"))
    if "nombre" in meta:
        nombre = meta["nombre"]
        if not _es_texto_valido(nombre):
            raise ErrorIntegridadDatos("El nombre visible del escenario no puede estar vacío.")
        if len(nombre.strip()) > 100:
            raise ErrorIntegridadDatos("El nombre visible del escenario no puede superar 100 caracteres.")
        meta["nombre"] = nombre.strip()

    para_validar = copy.deepcopy(escenario_norm)
    if "catalogo" not in para_validar and "modelo_panel" not in para_validar:
        para_validar["catalogo"] = listar_modelos_catalogo(ruta_catalogo)

    validar_integridad(para_validar, requerir_serie=requerir_serie)
    return escenario_norm


def _escribir_escenario_json(ruta_archivo: Path, escenario_norm: dict[str, Any]) -> None:
    """Escribe escenario.json en disco creando la carpeta solo cuando es válido."""
    ruta_archivo.parent.mkdir(parents=True, exist_ok=True)
    ruta_archivo.write_text(
        json.dumps(escenario_norm, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def crear_escenario(
    datos_escenario: dict[str, Any],
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
) -> dict[str, Any]:
    """Crea un escenario en data/escenarios/<id>/escenario.json tras validar su integridad."""
    validado = validar_escenario(datos_escenario, ruta_catalogo=ruta_catalogo, requerir_serie=False)
    escenario_id = validado["escenario"]["id"]
    carpeta = _ruta_carpeta_escenario(escenario_id, directorio_escenarios)
    ruta_archivo = carpeta / "escenario.json"

    if ruta_archivo.exists():
        raise FileExistsError(f"Ya existe el escenario '{escenario_id}' en '{ruta_archivo}'.")

    _escribir_escenario_json(ruta_archivo, validado)
    return copy.deepcopy(validado)


def listar_escenarios(
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
) -> list[dict[str, Any]]:
    """Lista los escenarios guardados en data/escenarios/<id>/escenario.json."""
    raiz = Path(directorio_escenarios)
    if not raiz.exists():
        return []

    resultados: list[dict[str, Any]] = []
    for carpeta in sorted(raiz.iterdir()):
        archivo = carpeta / "escenario.json"
        if carpeta.is_dir() and archivo.is_file():
            datos = json.loads(archivo.read_text(encoding="utf-8"))
            resultados.append(datos)
    return resultados


def cargar_escenario(
    escenario_id: str,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
    requerir_serie: bool = False,
    adjuntar_serie: bool = True,
) -> dict[str, Any]:
    """Carga un escenario por su ID (y su serie_meteorologica.json si existe) validando su integridad."""
    carpeta = _ruta_carpeta_escenario(escenario_id, directorio_escenarios)
    ruta_archivo = carpeta / "escenario.json"
    if not ruta_archivo.is_file():
        raise FileNotFoundError(f"No se encontró el escenario '{escenario_id}' en '{ruta_archivo}'.")

    datos = json.loads(ruta_archivo.read_text(encoding="utf-8"))
    ruta_serie = carpeta / "serie_meteorologica.json"
    if adjuntar_serie and datos.get("serie_meteorologica") is None and ruta_serie.is_file():
        datos["serie_meteorologica"] = json.loads(ruta_serie.read_text(encoding="utf-8"))

    return validar_escenario(datos, ruta_catalogo=ruta_catalogo, requerir_serie=requerir_serie)


obtener_escenario = cargar_escenario


def modificar_escenario(
    escenario_id: str,
    cambios: dict[str, Any],
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
    ruta_catalogo: str | Path = RUTA_CATALOGO_POR_DEFECTO,
) -> dict[str, Any]:
    """Actualiza un escenario existente y lo guarda solo si supera la validación de integridad."""
    if not isinstance(cambios, dict):
        raise ErrorIntegridadDatos("Los cambios del escenario deben proporcionarse como un diccionario.")

    actual = cargar_escenario(
        escenario_id,
        directorio_escenarios=directorio_escenarios,
        ruta_catalogo=ruta_catalogo,
        requerir_serie=False,
    )
    actualizado = copy.deepcopy(actual)
    for clave, valor in cambios.items():
        if clave == "escenario" and isinstance(valor, dict) and isinstance(actualizado.get("escenario"), dict):
            if "id" in valor and valor["id"] != escenario_id:
                raise ErrorIntegridadDatos("No se permite cambiar el 'id' de un escenario existente.")
            actualizado["escenario"].update(copy.deepcopy(valor))
        else:
            actualizado[clave] = copy.deepcopy(valor)

    validado = validar_escenario(actualizado, ruta_catalogo=ruta_catalogo, requerir_serie=False)
    ruta_archivo = _ruta_carpeta_escenario(escenario_id, directorio_escenarios) / "escenario.json"
    _escribir_escenario_json(ruta_archivo, validado)
    return copy.deepcopy(validado)


def eliminar_escenario(
    escenario_id: str,
    directorio_escenarios: str | Path = DIR_ESCENARIOS_POR_DEFECTO,
) -> bool:
    """Elimina la carpeta del escenario indicado en data/escenarios/<id>."""
    carpeta = _ruta_carpeta_escenario(escenario_id, directorio_escenarios)
    if not carpeta.is_dir():
        raise FileNotFoundError(f"No existe el escenario '{escenario_id}' en '{carpeta}'.")
    shutil.rmtree(carpeta)
    return True
