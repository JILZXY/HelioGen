# Reporte de pruebas: escenarios rurales

**Fecha de ejecución:** 2 de diciembre de 2026  
**Cobertura:** siete unidades rurales reales registradas en CLUES, con parámetros de demanda y espacio estimados para pruebas teóricas.  
**Resultado de corridas:** 7 ejecuciones completas.

## Resumen de alternativas

La fila representa la solución de **menor costo dentro del frente de Pareto** de cada ejecución. El frente completo mantiene los intercambios entre costo, producción y área; por ello esta fila no se interpreta como la única solución recomendada.

`N` = número de paneles; `C` = costo total; `E` = producción anual; `A` = área ocupada; `R_peor` = cobertura del mes más desfavorable; `L_sh` = pérdidas por sombreado.

| Escenario | N | C (MXN) | E (kWh/año) | A (m²) | R_peor | Mes peor | L_sh | Tiempo |
|---|---:|---:|---:|---:|---:|---|---:|---:|
| Sierra Tarahumara · demanda esencial | 5 | 29,312.07 | 4,105.8 | 30.64 | 1.011 | Septiembre | 4.53% | 135.27 s |
| Sierra de Durango · cubierta media | 7 | 39,692.85 | 4,786.0 | 28.27 | 1.004 | Julio | 16.71% | 127.62 s |
| Montaña de Guerrero · área restringida | 9 | 50,501.39 | 6,435.9 | 41.87 | 1.022 | Junio | 1.72% | 118.89 s |
| Oaxaca tropical · sombra de arbolado | 11 | 63,496.68 | 6,920.4 | 55.74 | 1.003 | Enero | 6.37% | 128.12 s |
| Sonora árido · refrigeración y clima altos | 10 | 56,806.19 | 8,006.5 | 44.10 | 1.013 | Diciembre | 0.82% | 146.32 s |
| Altas Montañas de Veracruz · patio pequeño | 8 | 44,490.29 | 5,902.9 | 29.51 | 1.002 | Junio | 0.43% | 87.14 s |
| Yucatán cálido-húmedo · carga térmica alta | 11 | 60,936.10 | 7,530.7 | 36.89 | 1.008 | Junio | 2.30% | 70.21 s |

## Comportamiento del algoritmo

| Escenario | Soluciones en frente | Generaciones | Factibilidad inicial → final | Evaluaciones únicas | Convergió |
|---|---:|---:|---:|---:|---|
| Sierra Tarahumara · demanda esencial | 100 | 200 | 57.6% → 100.0% | 19988 | No (límite 200 gen.) |
| Sierra de Durango · cubierta media | 99 | 200 | 20.0% → 100.0% | 19977 | No (límite 200 gen.) |
| Montaña de Guerrero · área restringida | 100 | 200 | 13.8% → 100.0% | 19978 | No (límite 200 gen.) |
| Oaxaca tropical · sombra de arbolado | 100 | 200 | 28.3% → 100.0% | 19989 | No (límite 200 gen.) |
| Sonora árido · refrigeración y clima altos | 100 | 200 | 74.0% → 100.0% | 19994 | No (límite 200 gen.) |
| Altas Montañas de Veracruz · patio pequeño | 100 | 200 | 5.2% → 100.0% | 19955 | No (límite 200 gen.) |
| Yucatán cálido-húmedo · carga térmica alta | 100 | 200 | 30.5% → 100.0% | 19993 | No (límite 200 gen.) |

Las siete poblaciones finales fueron 100% factibles: **sí**. Esto no implica que todos los individuos lo fueran durante toda la ejecución; la columna de factibilidad inicial muestra la fracción factible en la primera generación. El frente exportado contiene soluciones factibles, porque la extracción del frente de resultados aplica las restricciones del optimizador.

## Gráficas

![Evolución por generación de costo, producción, área y proporción factible](imagenes-pruebas-rurales/evolucion-generaciones.svg)

![Frentes de Pareto de las siete corridas](imagenes-pruebas-rurales/frentes-pareto.svg)

En la gráfica de evolución se sigue el mejor valor observado por generación para cada objetivo: costo mínimo, producción máxima y área mínima. La factibilidad es la proporción de individuos factibles de cada población. En el diagrama de Pareto, cada punto es una solución factible, el eje horizontal es costo, el vertical es producción y el tamaño representa área ocupada.

## Configuración de las ejecuciones

- Modo de optimización: `N` variable; semilla aleatoria: `42`.
- Se hizo una corrida por escenario. La semilla común permite una comparación controlada, pero estos resultados no estiman la variabilidad entre semillas.
- NSGA-II: población 100, máximo 200 generaciones, torneo 3, cruce 0.9, mutación por gen 0.1, mutación de activación 0.05 y criterio de convergencia de 30 generaciones.
- Se usó el mismo catálogo de paneles, modelo de sombras y reglas de costo instalados en el proyecto; cambian las entradas propias de cada escenario.
- El criterio de convergencia se evalúa por la implementación del proyecto. Una corrida que alcanzó el máximo sin satisfacer ese criterio se reporta como truncada al límite, no como convergida.

## Archivos reproducibles

Los archivos completos de ejecución (`ejecuciones/<id>.json`) se conservaron. Por cada caso también se guardaron una exportación JSON y CSV del frente y del historial en `data/escenarios/<id>/exportaciones/<id_corrida>/`.

- **Sierra Tarahumara · demanda esencial** (`prueba-rural-chihuahua-basihuare`), corrida `563f47079fa5`: `../data/escenarios/prueba-rural-chihuahua-basihuare/exportaciones/563f47079fa5/`.
- **Sierra de Durango · cubierta media** (`prueba-rural-durango-candelaria-alto`), corrida `b8068d5e60b7`: `../data/escenarios/prueba-rural-durango-candelaria-alto/exportaciones/b8068d5e60b7/`.
- **Montaña de Guerrero · área restringida** (`prueba-rural-guerrero-paraje-montero`), corrida `b9350e386f03`: `../data/escenarios/prueba-rural-guerrero-paraje-montero/exportaciones/b9350e386f03/`.
- **Oaxaca tropical · sombra de arbolado** (`prueba-rural-oaxaca-barbasco`), corrida `305d276c80b7`: `../data/escenarios/prueba-rural-oaxaca-barbasco/exportaciones/305d276c80b7/`.
- **Sonora árido · refrigeración y clima altos** (`prueba-rural-sonora-el-chinal`), corrida `399e6036b7a6`: `../data/escenarios/prueba-rural-sonora-el-chinal/exportaciones/399e6036b7a6/`.
- **Altas Montañas de Veracruz · patio pequeño** (`prueba-rural-veracruz-tzompoalecca`), corrida `244a30b17a45`: `../data/escenarios/prueba-rural-veracruz-tzompoalecca/exportaciones/244a30b17a45/`.
- **Yucatán cálido-húmedo · carga térmica alta** (`prueba-rural-yucatan-ticimul`), corrida `2cf700155a3e`: `../data/escenarios/prueba-rural-yucatan-ticimul/exportaciones/2cf700155a3e/`.

## Alcance y limitaciones

Los registros oficiales sustentan la existencia, nombre, ubicación registrada, clasificación rural y estatus de operación de cada unidad al corte de octubre de 2026. Las series horarias de radiación y temperatura para 2025 se descargaron de NASA POWER para las coordenadas del registro.

La demanda eléctrica, desglose de cargas, área útil, restricciones espaciales, obstáculos y sus alturas, así como las reglas económicas del escenario, son **supuestos teóricos de prueba**; no son mediciones de las clínicas ni un levantamiento de techo. La meteorología de NASA POWER tampoco representa el consumo real de la unidad. En consecuencia, estas corridas prueban el flujo y comparan escenarios bajo los supuestos indicados, pero no validan diseños para construcción. Para eso se requieren recibos o mediciones de carga, revisión de horarios y equipos, y un levantamiento del sitio.

Fuentes: [Catálogo e histórico de CLUES, Secretaría de Salud](https://gobi.salud.gob.mx/Bases_Clues.html) · [Archivo CLUES usado, octubre de 2026](https://gobi.salud.gob.mx/historico_clues/ESTABLECIMIENTO_SALUD_202610.xlsx?v=1.1) · [Documentación de NASA POWER, API horaria](https://power.larc.nasa.gov/docs/services/api/temporal/hourly/).
