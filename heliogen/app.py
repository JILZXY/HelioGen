"""Punto de entrada local para la aplicación HelioGen."""

from __future__ import annotations

import webbrowser

import uvicorn

from heliogen.api import crear_app

app = crear_app()


def iniciar_servidor(host: str = "127.0.0.1", port: int = 8000, abrir_navegador: bool = True) -> None:
    """Levanta el servidor local de FastAPI y abre la interfaz en el navegador."""
    if abrir_navegador:
        webbrowser.open(f"http://{host}:{port}")
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    iniciar_servidor()
