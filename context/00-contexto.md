# HelioGen — Contexto para el IDE

> **Lee este archivo primero.** Es el contexto general del proyecto. Los archivos
> `01-modelo.md`, `02-datos-catalogo.md` y `03-implementacion.md` son la
> especificación completa. **No cambies el modelo**: está congelado en la versión
> definitiva del 25 de noviembre de 2026. Si algo falta, pregunta antes de inventarlo.

## 1. Qué es HelioGen

Sistema basado en algoritmos genéticos que genera y evalúa configuraciones de
paneles solares dentro de un terreno delimitado, para clínicas rurales con
acceso limitado a la red eléctrica.

- **Entrada:** un escenario (terreno cuadriculado, zonas, obstáculos, catálogo,
  serie meteorológica horaria del año de referencia, demanda constante,
  reglas de costo).
- **Salida:** el frente de Pareto de configuraciones factibles, con su N, su
  costo desglosado, su producción anual y mensual, su área ocupada, su cobertura
  del peor mes, el plano del arreglo y las gráficas de evolución.
- **Método:** algoritmo genético multiobjetivo **NSGA-II** sobre el vector
  `[C(X), -E(X), A(X)]`. La aptitud escalar es solo una opción secundaria
  (Anexo B del reporte); **no** es la función nativa.

## 2. Problema en una frase

Encontrar configuraciones de paneles (cuántos, dónde, con qué orientación,
inclinación y modelo) que cubran la demanda de la clínica en el peor mes del
año, minimizando el costo total y el área ocupada, y maximizando la producción
anual.

## 3. Objetivos (los tres, siempre juntos)

| Objetivo | Sentido | Unidad |
|---|---|---|
| `C(X)` — costo total | minimizar | MXN |
| `E(X)` — producción fotovoltaica anual | maximizar | kWh/año |
| `A(X)` — área ocupada | minimizar | m² |

- **N(X) no es un objetivo**: es un resultado del algoritmo (ver `01-modelo.md` §2).
- **El sombreado no es un objetivo**: reduce `E(X)` y se reporta como dato
  informativo `L_sh(X)`, nada más.
- **El excedente no se penaliza** ni invalida una configuración.

## 4. Decisiones congeladas (no reabrir)

| Decisión | Valor adoptado |
|---|---|
| Cantidad de paneles N | Resultado del algoritmo (gen de activación); primer modelo con `N0` fijo como semilla |
| Optimización | Vector de objetivos con NSGA-II; escalar solo opcional |
| Terreno | Cuadrícula de celdas de 0,5 m; solo celdas permitidas o condicionadas son candidatas |
| Coordenadas locales | Ancladas a la posición geográfica `(lat0, lon0)` WGS84, conversión equirectangular |
| Demanda | Constante (kWh/día); revisión anual; restricción: peor mes `R_peor >= 1` |
| Costos | Estimados, cargados antes de ejecutar; el agente no consulta precios en ejecución |
| Catálogo | 4 modelos reales (ver `02-datos-catalogo.md`) |
| Serie meteorológica | API de NASA POWER, horaria, año de referencia |
| Modelo térmico | NOCT |
| Transposición | Hay-Davies (pvlib); Erbs si la API no entrega DNI/DHI |
| Separación en A(X) | 0,5 m entre filas; pasillo de 0,8 m |
| Stack | Python 3.12 + NumPy, pandas, pvlib, Shapely, pymoo, Matplotlib |
| Parámetros NSGA-II | Población 100; 200 generaciones máx.; torneo 3; cruce 0,9; mutación 0,1; activación 0,05; convergencia 30 generaciones sin cambio del frente |

## 5. Alcance (qué NO hace el sistema)

- No dimensiona baterías, inversores ni instalación eléctrica completa.
- No garantiza suministro continuo durante la noche: verifica energía agregada
  mensual dentro de una revisión anual, no continuidad horaria.
- No instala paneles, no compra material, no mueve nada físico.
- No presenta resultados experimentales: este contexto es la especificación
  que el código debe cumplir.

## 6. Documentos de referencia

- **Reporte formal (modelo definitivo, 28 pp.):** Google Docs
  `13rf0hCFnox8krCeFeOpD4fQK431zJgcRguJSmGz3k2c` — «HelioGen — Optimización
  de paneles solares para clínicas rurales (FIA)».
- **Copia de trabajo:** `HelioGen-Reporte-FIA.docx` (misma carpeta que este contexto).
- **Base de conocimientos (JSON):** `heliogen-base-conocimiento.json` — catálogo,
  reglas de costo estimadas, parámetros y esquema de entidades. El código la
  lee; ningún dato del escenario va escrito en el código.
- **Generador del reporte:** `build_doc_v2.py` (no es parte del sistema).

## 7. Reglas para el agente del IDE

1. **No inventes datos.** Si falta un dato del escenario (sitio, terreno,
   demanda, tarifas), pide el dato o deja el campo en `null` en el JSON.
   Nunca supongas valores de sitio.
2. **No cambies el modelo.** Fórmulas, objetivos, restricciones y operadores
   son los de `01-modelo.md`. Si una fórmula no encaja con una librería,
   adapta la implementación, no la fórmula, y avisa.
3. **No escribas datos en el código.** Precios, tarifas, coordenadas y
   parámetros del escenario se leen de `heliogen-base-conocimiento.json`
   (o del archivo de escenario que lo extienda).
4. **No presentes resultados inventados.** Los casos del Anexo C del reporte
   son de verificación, no resultados.
5. **Valida contra el modelo.** Cada función debe cumplir su fórmula
   correspondiente; los casos de verificación están en `03-implementacion.md` §4.
6. **Portada del reporte:** solo figura Jeshua Isaac Luna Zúñiga — 243764.
   Los demás integrantes del equipo aún no están confirmados.

## 8. Orden de lectura sugerido

1. `00-contexto.md` (este archivo)
2. `01-modelo.md` (la especificación formal)
3. `02-datos-catalogo.md` (catálogo, fuentes y base de conocimientos)
4. `03-implementacion.md` (stack, módulos, parámetros y salidas)
