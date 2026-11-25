# HelioGen — Archivos de contexto para el IDE

Copia esta carpeta completa a tu proyecto (por ejemplo, a `context/` en la
raíz del repositorio) y agrega sus archivos al contexto de tu agente del IDE,
en este orden:

1. `00-contexto.md` — qué es HelioGen, decisiones congeladas y reglas para el agente
2. `01-modelo.md` — especificación formal del problema (representación, N, terreno, objetivos, física, demanda, costos, área, factibilidad, NSGA-II)
3. `02-datos-catalogo.md` — catálogo real, fuentes de datos y base de conocimientos
4. `03-implementacion.md` — stack, parámetros de NSGA-II, módulos, salidas y casos de verificación

También copia `heliogen-base-conocimiento.json` (está en la carpeta del
reporte, un nivel arriba) junto a estos archivos: es la base de conocimientos
que el código debe leer.

## Contenido

| Archivo | Para qué sirve |
|---|---|
| `00-contexto.md` | Contexto general y reglas: no cambiar el modelo, no inventar datos |
| `01-modelo.md` | Toda la formulación matemática, con fórmulas numeradas |
| `02-datos-catalogo.md` | Catálogo de 4 paneles, API de NASA POWER y esquema de la base de conocimientos |
| `03-implementacion.md` | Python 3.12 + pymoo, parámetros adoptados y funciones previstas |

## Versión

Modelo definitivo v2, 25 de noviembre de 2026. Corresponde al reporte
«HelioGen — Optimización de paneles solares para clínicas rurales (FIA)»,
Google Docs `13rf0hCFnox8krCeFeOpD4fQK431zJgcRguJSmGz3k2c` (28 pp.).
Si el modelo cambia, cambia primero el reporte y luego estos archivos.
