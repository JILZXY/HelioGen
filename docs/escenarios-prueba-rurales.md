# Escenarios de prueba en clínicas rurales

Se añadieron siete escenarios listos para seleccionar desde HelioGen en
`data/escenarios/<id>/escenario.json`. Cada uno ya tiene una serie horaria
NASA POWER 2025 en su carpeta.

El nombre visible se puede cambiar con el icono de lápiz en la tabla de
escenarios locales. El ID técnico y el nombre de su carpeta se conservan para
mantener enlazadas las series meteorológicas y las ejecuciones anteriores.

Las unidades y sus coordenadas proceden del catálogo CLUES de la Secretaría de
Salud, corte octubre de 2026. Se seleccionaron registros con estrato rural y
estatus “En operación”. [Histórico oficial de bases CLUES](https://gobi.salud.gob.mx/Bases_Clues.html)
· [Archivo usado (octubre de 2026)](https://gobi.salud.gob.mx/historico_clues/ESTABLECIMIENTO_SALUD_202610.xlsx?v=1.1).

| Escenario | Unidad y ubicación | CLUES | Coordenadas WGS84 | Demanda estimada | Área permitida modelada |
|---|---|---|---:|---:|---:|
| Sierra Tarahumara · demanda esencial | UMR Basihuare, Guachochi, Chihuahua | `CHIMS001215` | `27.4680556, -107.4888889` | 9.5 kWh/día | 72.0 m² |
| Sonora árido · refrigeración y clima altos | CSR El Chinal, Álamos, Sonora | `SRIMB000074` | `26.6810001, -108.7011267` | 18.5 kWh/día | 70.0 m² |
| Sierra de Durango · cubierta media | UMR Candelaria del Alto, Mezquital, Durango | `DGIMS000964` | `23.077932, -104.545542` | 11.0 kWh/día | 43.2 m² |
| Oaxaca tropical · sombra de arbolado | CSR Barbasco, Acatlán de Pérez Figueroa, Oaxaca | `OCIMB000053` | `18.5844, -96.5592` | 15.5 kWh/día | 55.8 m² |
| Montaña de Guerrero · área restringida | CSR R-01 Paraje Montero, Malinaltepec, Guerrero | `GRIMB004673` | `17.165859, -98.70022` | 13.0 kWh/día | 43.2 m² |
| Altas Montañas de Veracruz · patio pequeño | CSR Tzompoalecca Segundo, Tehuipango, Veracruz | `VZIMB004553` | `18.5568343, -97.0452678` | 12.0 kWh/día | 30.8 m² |
| Yucatán cálido-húmedo · carga térmica alta | CSR Ticimul, Chankom, Yucatán | `YNIMB000123` | `20.5969513, -88.5527646` | 17.5 kWh/día | 55.8 m² |

## Alcance de los datos

- **Observado en fuente oficial:** existencia del establecimiento, nombre,
  localidad, estado, CLUES, estrato rural, estatus reportado y coordenadas del
  registro CLUES.
- **Estimado para experimentar:** demanda diaria y su desglose por cargas,
  superficie útil, franja de acceso, tipo y dimensiones de obstáculos, alturas,
  albedo y reglas de costo. Son supuestos de diseño; no son consumos ni
  levantamientos de las clínicas.
- **Serie meteorológica:** NASA POWER aporta radiación y temperatura horaria
  para 2025 en las coordenadas del registro. No aporta la demanda eléctrica de
  cada unidad.

Por ello, estos son escenarios teóricos anclados en establecimientos reales.
Antes de presentar sus resultados como diseños validados en sitio, hay que
reemplazar los supuestos por recibos o mediciones de consumo, horarios y ficha
de cargas, además de revisar el techo/patio, obstrucciones, medidas y
orientación con imágenes recientes o levantamiento de campo.

## Corridas de optimización

Las siete corridas se completaron en modo `N` variable con semilla 42 y los
parámetros NSGA-II adoptados por el proyecto. El frente completo y el historial
de cada generación se conservaron en `ejecuciones/` y se exportaron como JSON
y CSV a `exportaciones/<id_corrida>/` dentro de la carpeta de cada escenario.

El [reporte comparativo](reporte-pruebas-escenarios-rurales.md) contiene los
resultados, las gráficas de evolución y Pareto, y las limitaciones de los datos.
Se trata de una corrida por escenario; se usó la misma semilla para facilitar
la comparación, así que no mide la variabilidad entre semillas.
