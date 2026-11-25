# HelioGen — Implementación (decisiones adoptadas para programar)

> Fuente: reporte FIA, modelo definitivo v2 (25 de noviembre de 2026).
> Estos valores son adoptados, no rangos por probar. La programación empieza
> con estos valores y solo se ajustan si la convergencia o la diversidad del
> frente lo exigen, registrando el cambio en el escenario.

## 1. Pila de implementación

| Componente | Elección |
|---|---|
| Lenguaje | Python 3.12 |
| Cálculo vectorizado | NumPy |
| Series temporales | pandas |
| Física solar | pvlib (`solarposition`, descomposición de Erbs, `get_total_irradiance` Hay-Davies, modelo NOCT) |
| Geometría | Shapely (polígonos, cuadrícula, sombras) |
| Algoritmo evolutivo | pymoo (NSGA-II) |
| Gráficas | Matplotlib |
| Descarga de la serie | `requests` contra la API de NASA POWER (una vez por escenario, antes de ejecutar; el algoritmo no llama a la API durante la evolución) |

La elección de Python se debe a que pvlib, pymoo y Shapely están disponibles
en ese lenguaje y a que el modelo físico y el algoritmo evolutivo se expresan
directamente con esas librerías, sin implementar NSGA-II ni la transposición
desde cero.

**Rendimiento de la evaluación:** vectorizada. La irradiancia sobre el plano
y el factor de temperatura se precalculan por cada combinación discreta de
azimut e inclinación (24 × 19) una vez por escenario; la producción de un panel
es una suma sobre la serie precalculada. El sombreado se calcula por geometría
de sombras con Shapely, por hora y por panel, y es la parte más costosa; si el
tiempo de ejecución lo exige, su resolución temporal se puede reducir a pasos
de 3 horas sin cambiar el resto del modelo, y esa reducción se registra en el
escenario.

## 2. Parámetros adoptados de NSGA-II

| Parámetro | Valor adoptado | Justificación |
|---|---|---|
| Población | 100 individuos | Suficiente para un frente diverso en un espacio de ~10²¹ estados. |
| Generaciones | 200 como máximo | Con parada por convergencia; 200 es el tope, no la duración obligada. |
| Selección | Torneo tamaño 3 | Presión selectiva moderada, con preferencia a factibles. |
| Cruce | 0,9 por pareja; cruce por panel | Mezclar panel a panel conserva configuraciones parciales buenas. |
| Mutación por gen (posición, orientación, modelo) | 0,1 | Explora sin destruir lo aprendido. |
| Mutación de activación | 0,05 por gen | Cambia N con suavidad; una probabilidad mayor haría inestable la cantidad de paneles. |
| Elitismo | Inherente a NSGA-II | NSGA-II conserva los mejores frentes en el reemplazo; no se añade elitismo aparte. |
| Convergencia | Parar si el frente no cambia en 30 generaciones | Criterio de parada por estancamiento del frente. |
| Inicialización | Mitad por filas, mitad aleatoria | Las filas dan factibles pronto; lo aleatorio conserva diversidad. |

## 3. Módulos y salidas

Tres módulos, con responsabilidades separadas:

1. **Evaluación.** Recibe una configuración y los datos del escenario y
   devuelve `C(X)`, `E(X)`, `A(X)`, `R_peor`, `L_sh` y el estado de
   factibilidad con su motivo. Fórmulas en `01-modelo.md` §§5–9.
2. **Evolutivo.** Implementa NSGA-II con los operadores de `01-modelo.md` §11
   y los parámetros de la tabla anterior.
3. **Presentación.** Produce las salidas.

**Salidas de una ejecución:**

- El frente de Pareto final con sus configuraciones.
- Para cada configuración: su `N` y, por panel activo, su posición, su azimut,
  su inclinación y su modelo; su estado de factibilidad con su motivo; su
  costo total con su desglose; su producción anual y mensual; su demanda
  mensual y su razón de cobertura del peor mes; su área ocupada total.
- El plano visual del arreglo sobre el terreno, con las zonas y los obstáculos.
- Las gráficas de evolución por generación de los tres objetivos y de la
  proporción de factibles.
- Una tabla comparativa de las configuraciones presentadas.
- Las pérdidas por sombreado como dato informativo por configuración.

**El código lee el escenario y la base de conocimientos desde archivos de datos
(JSON), no desde valores escritos en el código:** ningún precio, ninguna tarifa,
ninguna coordenada y ningún parámetro del escenario se escribe directamente en
el programa. Si cambia un dato, cambia el archivo de datos, no el código.

**Funciones previstas** (nombres orientativos; la responsabilidad es lo que
importa, no el nombre exacto):

| Función | Recibe | Hace | Devuelve |
|---|---|---|---|
| `cargar_escenario(ruta_json)` | Ruta del JSON de escenario + base de conocimientos | Valida integridad (§3 de `02-datos-catalogo.md`), construye la cuadrícula y las celdas candidatas | Objeto escenario |
| `descargar_serie_nasa_power(sitio, anio)` | Sitio, año | Llama a la API de NASA POWER y guarda la serie horaria | Serie horaria en el JSON |
| `irradiancia_plano(escenario)` | Escenario | Precalcula G_POA y el factor de temperatura por cada combinación (azimut, inclinación) | Tabla de series precalculadas |
| `evaluar_configuracion(X, escenario)` | Configuración, escenario | Calcula C(X), E(X), A(X), R_peor, L_sh y factibilidad con su motivo | Resultado de evaluación |
| `sombreado(panel, obstaculos, sol)` | Panel, obstáculos, posición solar | Calcula `s_i,t` por geometría de sombras | Serie de sombreado del panel |
| `reparar(X, escenario)` | Configuración | Desplaza paneles solapados o fuera de zona a la celda libre más cercana; si no hay, los desactiva | Configuración reparada |
| `evolucionar_nsga2(escenario, parametros)` | Escenario, parámetros (§2) | Ejecuta NSGA-II con inicialización por filas + aleatoria | Frente de Pareto final |
| `presentar(frente, escenario)` | Frente, escenario | Genera el plano, las gráficas de evolución y la tabla comparativa | Archivos de salida |

## 4. Casos de verificación del modelo

Escenarios de prueba para validar el código contra el modelo. **No son
resultados**: los resultados de su ejecución se registrarán cuando el código
exista.

| Caso | Escenario | Comprobación |
|---|---|---|
| Caso 1. Escenario base | Terreno rectangular sin obstáculos, demanda moderada, catálogo completo. | El código debe encontrar al menos una configuración factible, con `R_peor >= 1`, y el frente debe contener más de una solución no dominada. |
| Caso 2. Terreno restringido | Terreno con una zona prohibida central y un obstáculo alto al sur. | Ninguna configuración del frente debe invadir la zona prohibida ni solapar paneles; las soluciones deben rodear la zona y el sombreado del obstáculo debe reflejarse en `L_sh`. |
| Caso 3. Demanda elevada y peor mes desfavorable | Demanda alta y año de referencia con un mes de baja irradiancia. | El código debe aumentar N respecto al Caso 1 o declarar que no existe solución factible, con el peor mes identificado y la menor violación alcanzada. |

## 5. Qué hacer cuando algo no encaje

- **Una fórmula no encaja con una librería:** adapta la implementación, no la
  fórmula, y deja constancia del cambio en el código (comentario + registro
  en el escenario).
- **Falta un dato del escenario:** pide el dato o deja el campo en `null`.
  Nunca supongas valores de sitio.
- **El frente sale vacío o concentrado en un extremo:** revisa factibilidad
  y diversidad antes de tocar los parámetros; si los cambias, registra el
  cambio en el escenario.
- **Una fuente cambia:** aplica la regla de actualización de
  `02-datos-catalogo.md` §4 (actualizar valor, fuente y fecha; el modelo no cambia).
