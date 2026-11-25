# HelioGen — Datos, catálogo y base de conocimientos

> Fuente: reporte FIA, modelo definitivo v2 (25 de noviembre de 2026).
> Ningún dato se inventa: si una fuente no entrega un dato, usa el procedimiento
> de derivación indicado o deja el dato fuera y dilo, nunca lo supongas.

## 1. Catálogo de paneles adoptado

Modelos comerciales elegibles. Potencia, dimensiones, eficiencia, coeficiente
de temperatura y NOCT/NMOT tomados de las fichas técnicas de cada fabricante,
verificadas en noviembre de 2026.

| Modelo | P_STC (W) | Dimensiones (mm) | Eficiencia | Coef. temp. Pmax (%/°C) | NOCT (°C) | Precio ref. (MXN) |
|---|---|---|---|---|---|---|
| Trina Solar Vertex S+ TSM-NEG9RC.27 — 450 W | 450 | 1762 × 1134 × 30 | 22,5 % | −0,29 | 43 | 4 050 |
| JinkoSolar Tiger Neo JKM440N-54HL4R — 440 W | 440 | 1762 × 1134 × 30 | 22,0 % | −0,29 | 45 ± 2 | 3 960 |
| Canadian Solar TOPHiKu6 CS6.2-48TM-460 — 460 W | 460 | 1762 × 1134 × 30 | 23,0 % | −0,29 | 41 ± 3 | 4 140 |
| LONGi Hi-MO X6 Explorer LR5-54HTB-435M — 435 W | 435 | 1722 × 1134 × 30 | 22,3 % | −0,29 | 45 ± 2 | 3 915 |

**IDs en el JSON:** `TRI-NEG9RC27-450`, `JIN-54HL4R-440`, `CSI-48TM-460`,
`LGI-54HTB-435`.

**Precios de referencia.** Regla: `precio = P_STC × 9 MXN/Wp`, con base en los
precios por vatio del mercado mexicano en 2026 (8–10,50 MXN/Wp para paneles
Tier 1; paneles individuales de 450 W vendidos en México entre 2 795 y
5 990 MXN según marca y canal). **El precio es estimado, fecha base noviembre
de 2026, no es una cotización.** Si el escenario dispone de una cotización real
de un distribuidor, esa cotización sustituye al precio de referencia en la base
de conocimientos, sin cambiar ninguna fórmula del modelo.

**Regla de ampliación del catálogo.** Para añadir un modelo, su ficha debe
aportar como mínimo: potencia nominal en STC, dimensiones, eficiencia,
coeficiente de temperatura de Pmax, temperatura nominal de operación y precio
de referencia con fuente y fecha. Sin esos seis datos, el modelo no entra al
catálogo. Un modelo con ficha incompleta no se estima ni se inventa.

## 2. Fuentes de datos adoptadas

| Dato | Fuente adoptada | Cómo se obtiene |
|---|---|---|
| Serie meteorológica horaria (GHI, temperatura) | API de NASA POWER, `temporal/hourly/point`, comunidad `RE` | Petición HTTP con latitud, longitud, año y parámetros `ALLSKY_SFC_SW_DWN` y `T2M`; formato JSON; zona horaria UTC. Un año de referencia para optimizar; años adicionales, si la API los entrega, para comprobar robustez. |
| Componentes DNI y DHI | API de NASA POWER cuando las entrega; si no, modelo de Erbs en pvlib | Si la API entrega DNI/DHI, se usan directamente. Si solo entrega GHI, se descompone con Erbs y se marca como derivada. |
| Posición solar y transposición | pvlib (`solarposition`, `get_total_irradiance`, modelo Hay-Davies) | Cálculo en el código con latitud, longitud y zona horaria del sitio; albedo 0,2 o `ALLSKY_SRF_ALB` de la API. |
| Fichas de paneles | Fichas técnicas publicadas por Trina Solar, JinkoSolar, Canadian Solar y LONGi | Datos transcritos a la base de conocimientos con fuente y fecha (noviembre de 2026). |
| Precios de paneles | Precios de referencia del mercado mexicano 2026 (regla 9 MXN/Wp) | Regla de estimación (§1); sustituible por cotización real del escenario sin cambiar el modelo. |
| Terreno, zonas y obstáculos | Plano del sitio y levantamiento en campo del escenario | Polígonos en coordenadas geográficas (lat, lon) y alturas de obstáculos; se convierten a locales (fórmula de `01-modelo.md` §3) y se cuadriculan. |
| Demanda de la clínica | Perfil de demanda del escenario (kWh/día constante) | Dato de entrada del escenario; se registra con fuente y fecha de estimación. |
| Tarifas de preparación, soporte y montaje | Tarifas estimadas del escenario, cargadas antes de ejecutar | Valores estimados con fuente y fecha; si se obtienen valores reales antes de ejecutar, se cargan en su lugar. |

**Sobre NASA POWER:** entrega datos en una malla global de aproximadamente
0,5° × 0,625° y resolución temporal horaria. Es suficiente para este modelo,
que evalúa energía agregada mensual y anual, no microclima de minutos. La serie
se descarga **una vez por escenario** y se guarda en la base de conocimientos;
el algoritmo **no** llama a la API durante la evolución, para que la ejecución
sea reproducible y no dependa de la red. Endpoint base:
`https://power.larc.nasa.gov/api/temporal/hourly/point`.

## 3. Base de conocimientos normalizada

Archivo: `heliogen-base-conocimiento.json` (en la carpeta del reporte).
Cada entidad tiene una clave única, cada atributo tiene un tipo y una unidad,
y las relaciones se expresan por claves, no por texto libre.

| Entidad | Atributos principales | Se usa en |
|---|---|---|
| `fuente_datos` | `id, tipo, nombre, fecha_consulta, version` | Trazabilidad de cada dato; regla de actualización (§4). |
| `sitio` | `id, nombre, latitud, longitud, lat0, lon0, zona_horaria, albedo` | Conversión geográfica, posición solar, transposición. |
| `zona_terreno` | `id, sitio_id, poligono_latlon, clase, tarifa_preparacion_MXN_m2` | Cuadrícula, factibilidad espacial, costos. |
| `obstaculo` | `id, sitio_id, poligono_latlon, altura_m, tipo, protegido` | Sombreado, zonas prohibidas, franjas de seguridad. |
| `modelo_panel` | `id, fabricante, modelo, P_STC_W, largo_mm, ancho_mm, eficiencia, coef_temp_Pmax_pct_C, NOCT_C, precio_ref_MXN, fuente, fecha` | Catálogo (§1), producción, costos. |
| `serie_meteorologica` | `id, sitio_id, anio, fuente, fecha_descarga, parametros, horas` | Producción, demanda. |
| `perfil_demanda` | `id, sitio_id, D_dia_kWh_dia, fuente, fecha` | Cobertura del peor mes. |
| `regla_costo` | `id, concepto, tarifa_MXN, unidad, fuente, fecha, calidad` | Costo total. |
| `escenario` | `id, sitio_id, anio, N_max, celda_m, eta_fija, separacion_filas_m, pasillo_m, moneda, fecha_base` | Límites y parámetros de la ejecución. |
| `colocacion_candidata` | `id, escenario_id, columna, fila, clase_celda` | Posiciones candidatas de la cuadrícula. |

**Reglas de integridad:**

1. Todo panel activo debe referenciar un modelo del catálogo.
2. Toda celda candidata debe pertenecer a una zona permitida o condicionada.
3. Todo obstáculo protegido debe estar clasificado como zona prohibida.
4. La serie meteorológica debe cubrir el año completo sin huecos mayores de
   24 horas seguidas, o el año se marca como incompleto y no se usa para optimizar.
5. Toda tarifa debe llevar su fuente, su fecha y su calidad.
6. El escenario debe referenciar un sitio, una serie, un perfil de demanda y
   un conjunto de reglas de costo, o no se ejecuta.

**Reglas de costo estimadas (valores del JSON, sustituibles por los del escenario):**

| Concepto | Tarifa (MXN) | Unidad | Calidad |
|---|---|---|---|
| Soporte | 750 | por panel | estimado |
| Montaje | 500 | por panel | estimado |
| Preparación de terreno | 80 | por m² | estimado |
| Costo fijo | 1 200 | por proyecto | estimado |

## 4. Regla de actualización cuando cambia una fuente

La base de conocimientos está diseñada para actualizarse cuando cambia una
fuente, **sin cambiar el modelo**. Si cambia la fuente de un dato, se sustituye
el valor y se actualizan su fuente y su fecha de consulta en la entidad
correspondiente, y se vuelve a ejecutar la validación de integridad (§3).
El modelo —fórmulas, objetivos, restricciones y operadores— no cambia, porque
lee los datos por sus claves y sus unidades, no por sus valores.

Ejemplos: si NASA POWER cambia su versión de la serie, se descarga la serie
nueva y se registra su fecha; si un fabricante publica una ficha revisada, se
actualizan los seis datos del modelo; si el escenario obtiene una cotización
real, sustituye al precio de referencia. Cada actualización se registra en
`fuente_datos` con su fecha. Si un cambio de fuente elimina un dato que el
modelo necesita (por ejemplo, un fabricante retira el NOCT de su ficha), el
modelo afectado no se ejecuta hasta que el dato se complete por otra fuente
verificable; **no se estima en silencio**.

## 5. Bibliografía (fuentes técnicas del modelo)

- NASA POWER. NASA Prediction of Worldwide Energy Resources (POWER): Data
  Access Viewer y API temporal horaria. https://power.larc.nasa.gov/
- NREL. PVWatts Calculator y documentación del modelo fotovoltaico.
  https://pvwatts.nrel.gov/
- Holmgren, W. F., Hansen, C. W., y Mikofski, M. A. pvlib python: a python
  package for modeling solar energy systems. Journal of Open Source Software,
  3(29), 884, 2018.
- Blank, J., y Deb, K. pymoo: Multi-Objective Optimization in Python. IEEE
  Access, 8, 89497–89509, 2020.
- Trina Solar. Vertex S+ TSM-NEG9RC.27, ficha técnica (450 W, 1762 × 1134 ×
  30 mm, 22,5 %, γ = −0,29 %/°C, NOCT 43 °C). 2024.
- JinkoSolar. Tiger Neo JKM440N-54HL4R, ficha técnica (440 W, 1762 × 1134 ×
  30 mm, 22,02 %, γ = −0,29 %/°C, NOCT 45 ± 2 °C). 2022.
- Canadian Solar. TOPHiKu6 CS6.2-48TM-460, ficha técnica (460 W, 1762 × 1134 ×
  30 mm, 23,0 %, γ = −0,29 %/°C, NMOT 41 ± 3 °C). 2025.
- LONGi Solar. Hi-MO X6 Explorer LR5-54HTB-435M, ficha técnica (435 W,
  1722 × 1134 × 30 mm, 22,3 %, γ = −0,29 %/°C, NOCT 45 ± 2 °C).
