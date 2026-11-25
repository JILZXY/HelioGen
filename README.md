# HelioGen

Sistema basado en algoritmos genéticos multiobjetivo (NSGA-II) para generar y evaluar configuraciones de paneles solares dentro de un terreno delimitado, orientado a clínicas rurales con acceso limitado a la red eléctrica.

## Estructura del proyecto

- `heliogen/app.py`: punto de entrada local (FastAPI).
- `heliogen/datos/`: carga y validación de la base de conocimientos y escenarios.
- `heliogen/evaluacion/`: módulo reservado para evaluación física, espacial y económica (Fase 2).
- `heliogen/evolutivo/`: módulo reservado para NSGA-II (Fase 3).
- `heliogen/api/`: módulo reservado para rutas HTTP (Fase 4).
- `frontend/`: módulo reservado para interfaz web (Fase 5).
- `data/`: catálogo de paneles, base de conocimientos normalizada y escenarios.
- `tests/`: pruebas unitarias.

## Verificación de Fase 0

```bash
python -c "from heliogen.datos import cargar_base_conocimiento, validar_integridad; d = cargar_base_conocimiento('data/base-conocimiento.json'); print(validar_integridad(d))"
pytest
```
