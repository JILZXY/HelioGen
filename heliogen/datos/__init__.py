"""Módulo de carga y validación de la base de conocimientos y escenarios."""

from .base_conocimiento import (
    ErrorIntegridadDatos,
    cargar_base_conocimiento,
    validar_integridad,
)

__all__ = [
    "ErrorIntegridadDatos",
    "cargar_base_conocimiento",
    "validar_integridad",
]
