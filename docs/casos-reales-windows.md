# Casos reales para correr HelioGen en Windows

Tres clínicas reales de Chiapas, con coordenadas geocodificadas de su
Centro de Salud. Lo real es el sitio y su clima (la serie NASA POWER se
descarga por esas coordenadas): el terreno, el obstáculo y la demanda son
valores de prueba definidos para la corrida, etiquetados como estimados en
cada archivo, a verificar en sitio. No se presentan como levantamiento
oficial de ninguna clínica.

Parámetros del algoritmo iguales en los tres casos: población 100,
200 generaciones máx., torneo 3, cruce 0,9, mutación 0,1, activación 0,05,
convergencia 30 generaciones, serie NASA POWER 2025, modo N variable.

## R1 — Suchiapa, Valle Central (base)

- **Archivo:** `clinica-suchiapa-real-escenario.json` — id `clinica-suchiapa-real`
- **Sitio real:** Centro de Salud Suchiapa, 2da Calle Poniente Sur, Barrio
  San Esteban, 29150 Suchiapa, Chiapas — 16.62145, -93.10452
- **Terreno:** patio 12 × 9 m = 108 m². Prohibida: cisterna 3 × 2 m
  (x 4.5–7.5, y 6–8). Obstáculo: tanque de agua 2 × 1 m, 6 m, borde sur.
- **Demanda (estimada):** 14.0 kWh/día — vacunas 2.4 + iluminación 1.2 +
  ventilación 2.0 + equipo médico 2.8 + cómputo 1.6 + bomba 2.0 + otros 2.0.
- **Qué prueba:** el caso base real; clima cálido-seco del Valle Central.
- **Esperado orientativo:** N factible más barato ~9–12, R_peor ≥ 1,
  V_espacial = 0, L_sh > 0 por el tanque.

## R2 — Tonalá, Costa (alta demanda por calor)

- **Archivo:** `clinica-tonala-real-escenario.json` — id `clinica-tonala-real`
- **Sitio real:** Centro de Salud Tonalá, José María Morelos, Evolución,
  30500 Tonalá, Chiapas — 16.09218, -93.76938
- **Terreno:** patio 15 × 10 m = 150 m² (franja norte de acceso excluida).
  Obstáculo: árbol 2 × 2 m, 5 m, esquina suroeste.
- **Demanda (estimada):** 20.0 kWh/día — vacunas 3.0 + iluminación 1.5 +
  ventilación 5.0 + equipo médico 3.5 + cómputo 2.0 + bomba 2.5 + otros 2.5.
- **Qué prueba:** que el algoritmo sube N cuando la demanda es alta y el
  calor exige más ventilación; clima costero, el más caluroso de los tres.
- **Esperado orientativo:** N factible más barato ~13–17, R_peor ≥ 1.

## R3 — Ocosingo, Selva (terreno restringido y lluvia)

- **Archivo:** `clinica-ocosingo-real-escenario.json` — id `clinica-ocosingo-real`
- **Sitio real:** Centro de Salud, Avenida Central, Ocosingo Centro,
  29950 Ocosingo, Chiapas — 16.90838, -92.09585
- **Terreno:** patio 9 × 8 m = 72 m². Prohibida: bodega central 3 × 2.5 m
  (x 3–6, y 3–5.5). Obstáculo: edificio vecino 4 × 1 m, 8 m, borde sur.
- **Demanda (estimada):** 10.0 kWh/día — vacunas 2.0 + iluminación 1.0 +
  ventilación 1.5 + equipo médico 2.0 + cómputo 1.0 + bomba 1.5 + otros 1.0.
- **Qué prueba:** terreno chico con bodega en medio y sombra fuerte del
  edificio; el peor mes lo marca la temporada de lluvias (junio–octubre).
- **Esperado orientativo:** N factible más barato ~8–11, con el área como
  límite real; L_sh alto por el edificio de 8 m.

## Cómo correrlos en Windows

1. Copia cada archivo a `data/escenarios/<id>/escenario.json` en tu proyecto
   (la carpeta se llama como el id, el archivo solo `escenario.json`).
   Ejemplo: `data/escenarios/clinica-tonala-real/escenario.json`.
2. Arranca: `docker compose up -d` y abre http://localhost:8000
   (o `python -m heliogen.app` en local).
3. En la interfaz, elige el escenario, descarga la serie NASA POWER 2025,
   guarda el mapa de la zona y ejecuta en modo N variable.
4. Al terminar cada caso, guarda: el frente exportado (CSV/JSON), captura
   del mapa con la configuración elegida, y el historial por generación
   (eso es lo que da las gráficas de evolución para el documento).
5. Anota por caso, en una tabla: tamaño del frente, N de la solución más
   barata factible, C(X), E(X), A(X), R_peor, mes peor, L_sh, tiempo y
   generaciones ejecutadas. Pégame esa tabla y la revisamos contra lo
   esperado antes de meterla al reporte.
