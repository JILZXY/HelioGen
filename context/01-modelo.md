# HelioGen — Modelo del problema (especificación formal)

> Fuente: reporte FIA, modelo definitivo v2 (25 de noviembre de 2026).
> Este archivo es la especificación que el código debe cumplir. No la modifiques.

## 1. Representación del individuo

Un individuo es una lista de `N_max` posiciones de panel, cada una con un gen
de activación. Solo los paneles activos (`a_i = 1`) forman la configuración
evaluada; los inactivos no se instalan, no cuestan, no producen y no ocupan área.

```
x_i = (a_i, c_i, f_i, φ_i, θ_i, m_i)
X   = {x_1, ..., x_Nmax}
N(X) = sum(a_i)
```

| Gen | Dominio | Interpretación |
|---|---|---|
| `a_i` | Activación `{0, 1}` | 1 si el panel se instala; 0 si la posición queda vacía. Es el gen que hace variable a N. |
| `c_i` | Columna de cuadrícula (entero) | Columna de la celda donde se ubica el centro del panel. |
| `f_i` | Fila de cuadrícula (entero) | Fila de la celda donde se ubica el centro del panel. |
| `φ_i` | Azimut `{0°, 15°, ..., 345°}` | Orientación; 0° norte, 90° este, 180° sur, 270° oeste. |
| `θ_i` | Inclinación `{0°, 5°, ..., 90°}` | Ángulo respecto a la horizontal, en pasos de 5°. |
| `m_i` | ID de catálogo | Modelo del panel (potencia, dimensiones, coeficiente de temperatura, precio de referencia). |

La configuración puede generarse panel por panel o por patrones de filas, pero
se evalúa como una lista de módulos ubicados. El cromosoma tiene longitud fija
(`N_max` posiciones), lo que permite usar los operadores estándar de NSGA-II;
la longitud variable de la configuración se logra con el gen de activación.

## 2. Cantidad de paneles N: un resultado del algoritmo

- `N` **no** se fija por escenario ni la modifica un parámetro externo durante
  la ejecución: es un derivado del resultado del algoritmo.
- Cada individuo lleva su propio `N(X)`; el algoritmo lo hace evolucionar con
  activación/desactivación, y el frente final contiene configuraciones con
  distintos `N`.
- Comparar configuraciones con distinto `N` se hace por los objetivos y por la
  cobertura, no por `N`. Métricas secundarias: `C(X)/E(X)` (MXN/kWh·año) y
  `A(X)/E(X)` (m²/kWh·año).

**Límites:**

```
N_max = piso(A_permitida / A_panel_ref),   A_panel_ref = 1,998 m²
N_min = 1   (N(X) = 0 es infactible por demanda)
```

`A_panel_ref` es el área nominal del panel de 1762 × 1134 mm del catálogo.
`N_max` es una cota superior de capacidad, no un objetivo.

**Primer modelo con N fijo (semilla de validación):**

```
N0 = techo(D_peor_mes / E_mes_panel_ref)
```

`D_peor_mes` = demanda del mes de menor recurso solar (kWh/mes);
`E_mes_panel_ref` = producción mensual estimada de un panel de referencia de
450 Wp en ese mismo mes (fórmula §5). En esta corrida, los primeros `N0`
puestos tienen activación 1, el resto 0, y no se muta la activación. `N0` es
una semilla, no la respuesta: la corrida definitiva habilita la mutación de
activación.

## 3. Terreno cuadriculado y coordenadas geográficas

- El rectángulo que encierra el terreno se divide en celdas cuadradas de lado
  **`s = 0,5 m`** (menor que la mitad de la menor dimensión de los paneles del
  catálogo, 1134 mm).
- Cada celda tiene una clase —permitida, condicionada o prohibida— heredada de
  los polígonos del terreno: prohibida si su centro cae en zona prohibida o en
  franja de seguridad; condicionada si cae en zona condicionada; en otro caso,
  permitida. Solo celdas permitidas y condicionadas son posiciones candidatas.
- Las coordenadas locales se anclan a la posición geográfica `(lat0, lon0)`
  en WGS84, registrada en la base de conocimientos. Conversión
  (aproximación equirectangular, válida para terrenos de decenas de metros):

```
x = (lon - lon0) * 111320 * cos(lat0)   [m, hacia el este]
y = (lat - lat0) * 111320               [m, hacia el norte]
```

- Centro de la celda `(c, f)` a metros, con `(x0, y0)` la esquina suroeste del
  rectángulo cuadriculado:

```
x = x0 + (c + 0,5) * s
y = y0 + (f + 0,5) * s
```

- La geometría exacta de cada panel (huella, solapamiento, sombreado) se
  calcula en metros continuos a partir de su centro, azimut, inclinación y
  dimensiones. La cuadrícula define las posiciones candidatas, no sustituye a
  la geometría.

## 4. Objetivos

```
Minimizar C(X)  |  Maximizar E(X)  |  Minimizar A(X)
Vector: F(X) = [C(X), -E(X), A(X)]
```

| Indicador | Sentido | Unidad |
|---|---|---|
| `C(X)` | Minimizar | MXN |
| `E(X)` | Maximizar | kWh/año |
| `A(X)` | Minimizar | m² |

## 5. Modelo físico y energético

Serie meteorológica horaria del año de referencia (NASA POWER, ver
`02-datos-catalogo.md`). Para cada hora `t`: GHI, temperatura ambiente, y
DNI/DHI cuando la API las entrega; si solo entrega GHI, descomposición de
Erbs (pvlib), marcada como derivada.

Transposición a plano inclinado: **Hay-Davies** (`pvlib.get_total_irradiance`,
`model='haydavies'`), reflexión del suelo isotrópica, albedo 0,2 (o
`ALLSKY_SRF_ALB` de la API). Posición solar con `pvlib.solarposition`.

```
G_POA,i,t = G_directa,i,t + G_difusa,i,t + G_reflejada,i,t   [W/m²]
P0_i,t    = P_STC,mi * (G_POA,i,t / 1000) * f_T,i,t * η_fija
f_T,i,t   = max(0, 1 + γ_mi * (T_celda,i,t - 25 °C))
E0_i,t    = (P0_i,t / 1000) * Δt   [kWh],  Δt = 1 h
T_celda,i,t = T_amb,t + ((NOCT_mi - 20) / 800) * G_POA,i,t   [°C]
```

- `η_fija = 0,85` (factor fijo de pérdidas ajenas al sombreado).
- No aplicar dos veces la eficiencia nominal: si se usa `P_STC`, no se
  multiplica de nuevo por la eficiencia del catálogo.
- `NOCT_mi` es el de la ficha técnica de cada modelo (41–45 °C en el catálogo).

**Sombreado** (por geometría de rayos solares y proyección de sombras;
aproximación, no se simulan celdas ni diodos de bypass): para cada hora,
posición solar (azimut y elevación); cada obstáculo proyecta una sombra de
longitud `L = h / tan(elevación)` en dirección opuesta al azimut solar;
`s_i,t ∈ [0, 1]` es la fracción efectiva de radiación bloqueada.

```
E_i,t   = E0_i,t * (1 - s_i,t)
E0(X)   = sum_t sum_i∈activos E0_i,t
E(X)    = sum_t sum_i∈activos E_i,t
L_sh(X) = 100 * (E0(X) - E(X)) / E0(X)   [%]  — solo dato informativo
```

Si `E0(X) = 0`, el caso se marca como no evaluable, no se asigna 0 % artificial.

**Rendimiento:** la evaluación se implementa vectorizada con NumPy. G_POA y el
factor de temperatura se precalculan por cada combinación discreta de azimut
e inclinación (24 × 19) una vez por escenario.

## 6. Demanda: revisión anual, peor mes como restricción

Demanda constante: `D_día` (kWh/día). Verificación en revisión anual, mes a mes:

```
D_m = D_día * d_m            (d_m = días del mes m)
R_m(X) = E_m(X) / D_m
R_peor(X) = min_m R_m(X)
Restricción energética: R_peor(X) >= 1
```

- Una gran generación en una temporada no compensa un mes insuficiente.
- El excedente no se penaliza ni invalida.
- Si hay series de varios años, la revisión anual se repite por año y se
  reporta el peor año; el año de referencia es el que se usa para optimizar.
- Advertencia: el cumplimiento mensual **no** equivale a suministro continuo
  durante la noche. Sin almacenamiento, el modelo verifica suficiencia de
  energía agregada, no continuidad horaria.

## 7. Modelo económico

```
C(X) = C_módulos + C_soportes + C_montaje + C_terreno + C_fijo
C_módulos  = sum_i∈activos precio(m_i)
C_soportes = sum_i∈activos soporte(m_i, θ_i, zona_i)
C_montaje  = sum_i∈activos instalación(m_i, zona_i)
C_terreno  = sum_z A_intervenida,z(X) * tarifa_preparación,z + sum_k cargo_obstáculo,k(X)
```

- Precios en MXN, fecha base del escenario.
- Las tarifas de terreno se aplican solo a superficies legalmente intervenibles
  y efectivamente ocupadas o acondicionadas, sin duplicar cargos si las áreas
  de dos módulos se superponen en una misma zona.
- Los cargos por árboles o elementos protegidos no pueden comprarse como
  permiso para invadir zonas prohibidas.
- **Costos estimados, cargados antes de ejecutar.** El agente no consulta
  precios durante la ejecución: lee las reglas de costo ya cargadas
  (`regla_costo`), con fuente, fecha y calidad (medido/estimado).
- No incluye baterías ni inversores.

Ejemplo de referencia (no es cotización): 4 paneles Trina 450 W
(4 × 4 050) + soportes (4 × 750) + montaje (4 × 500) + adecuación
(20 m² × 80) + fijo 1 200 = **24 000 MXN**.

## 8. Área ocupada A(X)

Huella proyectada de un panel activo:

```
a_i = l_mi * w_mi * cos(θ_i)   [m²]
```

Área de la configuración (unión, sin contar dos veces la misma superficie):

```
A(X) = | ∪_i∈activos (P_i ∪ B_i) |   [m²]
```

- `P_i` = huella proyectada del panel i.
- `B_i` = polígono de separación del panel i, con la regla de montaje
  adoptada: **separación mínima entre filas de 0,5 m** (entre bordes de las
  huellas, dirección norte–sur) y **pasillo de mantenimiento de 0,8 m**
  alrededor del arreglo. Si el escenario define otra separación, se registra
  en la base de conocimientos y sustituye a estos valores, sin cambiar las
  fórmulas.
- En una configuración factible las huellas `P_i` no se solapan, así que la
  unión de huellas coincide con la suma de las `a_i`; la unión importa para
  los `B_i`, que sí pueden solaparse entre vecinos.
- `A(X)` no es la superficie total del terreno ni el rectángulo que encierra
  el arreglo.

Ejemplo: panel 1,762 × 1,134 m = 1,998 m²; con θ = 20°, cos 20° ≈ 0,9397,
`a_i ≈ 1,88 m²`; 4 paneles iguales ≈ 7,51 m² en huellas, más las separaciones
que no se solapan.

## 9. Restricciones: factibilidad

```
Factible(X) ⇔ espacial(X) ∧ técnico(X) ∧ energético(X)
```

- **Espacial:** cada panel activo cabe íntegramente en el predio, su centro
  está en celda permitida o condicionada, no interseca zonas prohibidas ni
  franjas de seguridad, y no se solapa con otros paneles activos.
- **Técnica:** magnitudes válidas; cada modelo existe en el catálogo; ángulos
  en su dominio discreto; `1 <= N(X) <= N_max`.
- **Energética:** `R_peor(X) >= 1`.

Violación para orientar la búsqueda (una configuración infactible nunca se
reporta como solución final):

```
V_E(X) = max(0, 1 - R_peor(X))
V_espacial(X) = área de solapamiento o de invasión de zona prohibida [m²]
```

Reparación: desplazar el panel a la celda candidata libre más cercana; si no
se puede, conservarlo como infactible para orientar la búsqueda, sin que entre
al frente final.

## 10. Evaluación multiobjetivo: NSGA-II

- NSGA-II ordena por frentes de dominancia de Pareto y, dentro de cada frente,
  por distancia de multitud (crowding distance).
- `X` domina a `Y` si es mejor o igual en los tres objetivos y estrictamente
  mejor en al menos uno:

```
X domina a Y  ⇔  C(X) <= C(Y), E(X) >= E(Y), A(X) <= A(Y), con al menos una desigualdad estricta
```

- La salida es el primer frente de Pareto de la última generación:
  configuraciones factibles no dominadas entre sí.
- La elección final entre ellas no la hace el algoritmo, sino quien decide
  con el frente delante.
- La aptitud escalar del Anexo B del reporte es solo una opción secundaria
  (no primordial): `Aptitud(X) = (ε + s_C)^a · (ε + s_E)^b · (ε + s_A)^c`,
  con referencias fijas por escenario, `ε = 0,01`, `a = b = c = 1` iniciales.
  Se reporta junto con el vector, nunca en su lugar.

## 11. Estado inicial, meta y transiciones

**Estado inicial (población de arranque):** mitad por filas (azimut común,
p. ej. 180° sur, inclinación común, p. ej. 20°, que luego diversifica la
mutación) y mitad aleatoria uniforme en zonas permitidas/condicionadas. Si
existe una línea base manual, se incluye como individuo.

**Meta:** entregar un frente de Pareto de configuraciones factibles, diverso
entre bajo costo, alta producción y poca área, con distintos N. Si no existe
ninguna factible, la meta es demostrarlo: frente final vacío de factibles,
menor violación alcanzada, mes que limita y qué cambiaría el resultado.

**Transiciones** (ver `03-implementacion.md` §2 para probabilidades):

| Transición | Qué hace |
|---|---|
| Selección (torneo, tamaño 3) | Elige 3 al azar, se queda con el mejor por rango de dominancia y distancia de multitud, prefiriendo factibles. |
| Cruce por panel | Mezcla dos padres panel por panel. |
| Mutación de posición | Mueve el centro a una celda vecina. |
| Mutación de orientación | Cambia azimut o inclinación en un paso discreto (15° o 5°). |
| Mutación de modelo | Cambia el modelo por otro del catálogo. |
| Activación / desactivación | Activa un puesto inactivo o desactiva un panel activo (±1 en N). |
| Reparación | Desplaza el panel solapado o fuera de zona a la celda libre más cercana; si no hay, lo desactiva. |
| Reemplazo (NSGA-II) | Une padres e hijos, ordena por frentes y distancia de multitud, se queda con los `N_pob` mejores. |

## 12. Espacio de estados

Con `P` celdas candidatas, 24 azimuts, 19 inclinaciones y `K` modelos, cada
posición admite `2 × P × 24 × 19 × K` combinaciones. Ejemplo ilustrativo:
`P = 100, K = 3, N_max = 4` → 273 600⁴ ≈ 5,6 × 10²¹ configuraciones. El
espacio es demasiado grande para fuerza bruta y es multimodal; por eso la
diversidad de la población y la distancia de multitud son esenciales.

## 13. Métricas y heurísticas

**Métricas por ejecución:** `R_peor` y `R_m` por mes; proporción de factibles
por generación; tamaño, extensión y diversidad del frente; `C(X)/E(X)` y
`A(X)/E(X)`; tiempo por generación y total; generaciones hasta la convergencia
(primera generación a partir de la cual el frente no cambia en 30 generaciones).

**Heurísticas:** (1) empezar por filas y por el sur; (2) primero la
factibilidad, luego los objetivos; (3) precalcular por orientación;
(4) añadir paneles solo cuando el peor mes lo exige (la activación se evalúa
por su efecto en `R_peor`, no en el total anual).
