"""Módulo de carga y validación de la base de conocimientos, catálogo, escenarios y series meteorológicas."""

from .base_conocimiento import (
    ErrorIntegridadDatos,
    cargar_base_conocimiento,
    validar_integridad,
)
from .catalogo import (
    agregar_modelo_catalogo,
    anadir_modelo_catalogo,
    eliminar_modelo_catalogo,
    listar_modelos_catalogo,
    modificar_modelo_catalogo,
    obtener_modelo_catalogo,
)
from .escenarios import (
    cargar_escenario,
    crear_escenario,
    eliminar_escenario,
    listar_escenarios,
    modificar_escenario,
    obtener_escenario,
    validar_escenario,
)
from .mapa_tiles import (
    ErrorConexionMapa,
    cargar_metadatos_mapa,
    guardar_mapa_zona,
    latlon_a_tile,
    ruta_tesela_local,
    tile_a_bounds_latlon,
)
from .serie_meteorologica import (
    ErrorConexionNasaPower,
    descargar_serie_nasa_power,
)

__all__ = [
    "ErrorConexionMapa",
    "ErrorConexionNasaPower",
    "ErrorIntegridadDatos",
    "agregar_modelo_catalogo",
    "anadir_modelo_catalogo",
    "cargar_base_conocimiento",
    "cargar_escenario",
    "cargar_metadatos_mapa",
    "crear_escenario",
    "descargar_serie_nasa_power",
    "eliminar_escenario",
    "eliminar_modelo_catalogo",
    "guardar_mapa_zona",
    "latlon_a_tile",
    "listar_escenarios",
    "listar_modelos_catalogo",
    "modificar_escenario",
    "modificar_modelo_catalogo",
    "obtener_escenario",
    "obtener_modelo_catalogo",
    "ruta_tesela_local",
    "tile_a_bounds_latlon",
    "validar_escenario",
    "validar_integridad",
]
