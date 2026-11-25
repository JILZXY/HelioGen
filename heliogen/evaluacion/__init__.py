"""Módulo de evaluación física, energética, espacial y económica de HelioGen (Fase 2)."""

from .fisica import TablaIrradiancia, irradiancia_plano
from .geometria import (
    CeldaCandidata,
    ObstaculoLocal,
    TerrenoCuadriculado,
    ZonaLocal,
    area_huella_panel,
    calcular_area_ocupada,
    construir_terreno,
    huella_panel,
    latlon_a_local,
    poligono_latlon_a_local,
    poligono_separacion_panel,
    proyectar_sombra_obstaculo,
    sombreado,
)
from .motor import evaluar_configuracion, reparar

__all__ = [
    "CeldaCandidata",
    "ObstaculoLocal",
    "TablaIrradiancia",
    "TerrenoCuadriculado",
    "ZonaLocal",
    "area_huella_panel",
    "calcular_area_ocupada",
    "construir_terreno",
    "evaluar_configuracion",
    "huella_panel",
    "irradiancia_plano",
    "latlon_a_local",
    "poligono_latlon_a_local",
    "poligono_separacion_panel",
    "proyectar_sombra_obstaculo",
    "reparar",
    "sombreado",
]
