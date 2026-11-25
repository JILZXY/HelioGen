"""Punto de entrada local para la aplicación HelioGen."""

from __future__ import annotations

import webbrowser

import uvicorn
from fastapi import FastAPI

app = FastAPI(
    title="HelioGen",
    description="Optimización multiobjetivo de arreglos solares fotovoltaicos para clínicas rurales.",
    version="0.1.0",
)


def iniciar_servidor(host: str = "127.0.0.1", port: int = 8000, abrir_navegador: bool = True) -> None:
    """Levanta el servidor local de FastAPI y abre la interfaz en el navegador."""
    if abrir_navegador:
        webbrowser.open(f"http://{host}:{port}")
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    iniciar_servidor()
