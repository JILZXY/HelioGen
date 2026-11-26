# Verificación de casos del modelo HelioGen (Fase 8)

> [!NOTE]
> Documento elaborado exclusivamente con mediciones observadas durante la ejecución real sobre la API y el motor evolutivo de HelioGen (`03-implementacion.md §4`), sin modificar fórmulas ni parámetros adoptados de NSGA-II (`poblacion = 100`, `generaciones_max = 200`, `torneo = 3`, `cruce = 0.9`, `mutacion_gen = 0.1`, `mutacion_activacion = 0.05`, `convergencia_generaciones = 30`).

## 1. Entorno real ejecutado

- **Intérprete:** `.venv\Scripts\python.exe` — **Python 3.14.7** (la especificación original del proyecto refiere Python 3.12; las dependencias científicas `numpy`, `pandas`, `pvlib`, `shapely`, `pymoo`, `fastapi`, `uvicorn`, `httpx`, `requests`, `matplotlib` y `pytest` se ejecutaron y validaron sobre Python 3.14.7 en Windows sin alterar el modelo matemático).
- **Motor geométrico/solar:** `pvlib` (Hay-Davies + Erbs + NOCT con `eta_fija = 0.85`), `shapely` 2.x, `pymoo`.
- **Fuente de casos automatizada:** `tests/test_verificacion_casos.py` (`timeout_s = 300.0`).

---

## 2. Caso 1 — Escenario base

- **Configuración verificada:** predio cuadrado `6.0 m × 6.0 m`, sin obstáculos, demanda diaria `D_dia = 6.0 kWh/día`, serie solar anual completa (`8760 h`), catálogo local de 3 paneles (`data/catalogo.json`).
- **Comprobaciones:** existencia de soluciones factibles, frente de Pareto no vacío y libre de soluciones dominadas, `factible == True` y `R_peor >= 1.0` en todas las soluciones del frente.
- **Resultado observado (vía API local):**
  - **Estado:** **APROBADO**
  - **Tamaño del frente:** `100` soluciones
  - **Rango de `N`:** `4` a `14` paneles
  - **Rango de `C(X)`:** `23041.38` a `78601.82 MXN` (`task-938`)
  - **Rango de `E(X)`:** `2503.90` a `9949.32 kWh/año` (`task-938`)
  - **Rango de `A(X)`:** `15.75` a `51.56 m²` (`task-938`)
  - **Rango de `R_peor`:** `1.012` a `3.549`
  - **Generaciones ejecutadas:** `200`
  - **Tiempo total:** `26.1777 s` en la suite final (`task-938`), `44.0893 s` en `task-842` y `24.913 s` en recorrido offline (`task-915`)

---

## 3. Caso 2 — Terreno restringido y comparación ANTES vs DESPUÉS

- **Configuración verificada:** predio `8.0 m × 8.0 m`, zona prohibida central `Z-PROH-CENTRO` (`[-1.5, 1.5] × [-1.5, 1.5]`), obstáculo protegido alto al sur `OBS-ALTO-SUR` (`[-3.5, 3.5] × [-4.0, -3.0]`, altura `8.0 m`), `paso_sombreado_horas = 3`, demanda diaria `D_dia = 5.0 kWh/día`, tarifa de preparación `80.0 MXN/m²`.
- **Frente completo obtenido tras optimización geométrica (`semilla = 42`, `200` generaciones):**
  - **Estado:** **APROBADO**
  - **Tamaño del frente:** `100` soluciones (`N = [5..18]`, `C(X) = [28729.16..100171.52] MXN`, `E(X) = [3125.53..9814.32] kWh/año`, `A(X) = [22.55..68.37] m²`, `R_peor = [1.0021..2.8861]`, `L_sh = [4.16%..16.48%]`, `V_espacial = 0.0`).
  - **Tiempo de ejecución:** `48.6493 s` en la suite final vía API ASGI (`task-938`), `82.0379 s` en `task-842` y `44.7707 s` en ejecución directa de motor (`task-915`).

### 3.1. Comprobación geométrica explícita sobre las 100 soluciones del frente

| Verificación espacial y de dominancia | Valor máximo medido | Criterio | Estado |
|---|---:|---|---|
| Invasión sobre `Z-PROH-CENTRO` | `0.0 m²` | `== 0.0 m²` | Cumplido |
| Invasión sobre `OBS-ALTO-SUR` | `0.0 m²` | `== 0.0 m²` | Cumplido |
| Solapamiento por pares entre paneles activos | `0.0 m²` | `<= 1e-9 m²` | Cumplido |
| Soluciones dominadas en el frente | `0` | `== 0` | Cumplido |
| Pérdida máxima por sombreado `L_sh` | `16.4806 %` | `> 0 %` | Cumplido |

### 3.2. Comparación controlada ANTES (`HEAD e668e63`) vs DESPUÉS (Fase 8)

Con `HEAD e668e63` (ANTES), la corrida completa de 200 generaciones del Caso 2 superaba el límite de `150 s` por la intersección iterativa en `sombreado()` y la desactivación del filtro OBB ante zonas prohibidas/obstáculos. Para comparar ANTES vs DESPUÉS sin modificar las fórmulas:
1. Se ejecutó una corrida controlada de **5 generaciones con `semilla = 42`** (`poblacion = 100`, `496` evaluaciones únicas) exactamente bajo `HEAD e668e63` y bajo el código optimizado actual.
2. Se **re-evaluaron con el motor exacto ANTES (`HEAD e668e63`) las 100 soluciones completas** del frente de 200 generaciones.
3. Adicionalmente, todas las `10/10` pruebas unitarias de `tests/test_evaluacion.py` + `tests/test_evolutivo.py` pasaron y la diferencia máxima de `sombreado_panel_rotado` respecto a `shapely.intersection` en los 24 azimuts discretos (`0°..345°`) fue `7.771561172376096e-16`.

#### Comparación global (5 generaciones semilla=42 y re-evaluación de las 100 soluciones)

| Métrica | ANTES (`HEAD e668e63`) | DESPUÉS (Fase 8) | Diferencia / Observación |
|---|---:|---:|---|
| Frente (5 gen, `semilla=42`) | `62` soluciones | `62` soluciones | Idéntico (`62/62` en `N` y `factible`) |
| Evaluaciones únicas (5 gen) | `496` | `496` | Idénticas |
| Tiempo corrida 5 gen | `125.3631 s` | `3.5090 s` | `35.7×` más rápido |
| Diferencia numérica máx. (5 gen) | — | — | `9.095e-13` (redondeo IEEE-754) |
| Tiempo re-evaluación 100 soluciones | `35.0403 s` | `2.4174 s` | `14.5×` más rápido |
| Máx. diff `C(X)` (100 soluciones) | — | — | `0.000e+00 MXN` (idéntico) |
| Máx. diff `A(X)` (100 soluciones) | — | — | `0.000e+00 m²` (idéntico) |
| Máx. diff `V_espacial` (100 soluciones) | — | — | `0.000e+00 m²` (idéntico) |
| Máx. diff `E(X)` (100 soluciones) | — | — | `5.434e-09 kWh/año` (trigonometría `azimut % 90°`) |
| Máx. diff `R_peor` (100 soluciones) | — | — | `1.730e-11` |
| Máx. diff `L_sh` (100 soluciones) | — | — | `1.390e-10 %` |

#### Tabla lado a lado por `N` del frente completo (100 soluciones — representante de menor `C(X)` por nivel `N`)

| `N` | Sols en frente | `C(X)` ANTES / DESPUÉS (MXN) | `E(X)` ANTES (kWh) | `E(X)` DESPUÉS (kWh) | `A(X)` ANTES / DESPUÉS (m²) | `R_peor` ANTES / DESPUÉS | `L_sh` ANTES / DESPUÉS (%) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `5` | `8` | `28729.16` | `3125.53` | `3125.53` | `22.550` | `1.0021` | `5.6589` |
| `6` | `12` | `34094.06` | `3825.03` | `3825.03` | `28.197` | `1.2305` | `4.6185` |
| `7` | `8` | `39552.60` | `4266.85` | `4266.85` | `33.077` | `1.3105` | `5.7577` |
| `8` | `8` | `45038.41` | `4859.10` | `4859.10` | `37.956` | `1.5555` | `6.9931` |
| `9` | `8` | `50593.57` | `5493.55` | `5493.55` | `41.622` | `1.6872` | `8.0686` |
| `10` | `7` | `56280.63` | `6237.45` | `6237.45` | `45.831` | `1.9042` | `8.0446` |
| `11` | `8` | `61313.78` | `6315.37` | `6315.37` | `42.572` | `2.1233` | `7.3347` |
| `12` | `9` | `66790.45` | `6553.58` | `6553.58` | `44.889` | `2.0550` | `11.0629` |
| `13` | `9` | `72332.65` | `7249.89` | `7249.89` | `48.628` | `2.3052` | `11.1936` |
| `14` | `6` | `77633.65` | `7743.74` | `7743.74` | `51.762` | `2.4783` | `10.7848` |
| `15` | `4` | `83342.61` | `8546.90` | `8546.90` | `58.484` | `2.7191` | `11.1467` |
| `16` | `7` | `88681.32` | `8801.49` | `8801.49` | `64.725` | `2.5029` | `15.0781` |
| `17` | `5` | `94191.13` | `9295.15` | `9295.15` | `66.060` | `2.7891` | `15.2457` |
| `18` | `1` | `100171.52` | `9814.32` | `9814.32` | `68.373` | `2.8861` | `16.4806` |

> **Conclusión sobre equivalencia:** Ninguna métrica cambió en su significado físico ni económico: `C(X)`, `A(X)` y `V_espacial` son exactamente iguales (`0.0` diferencia), y `E(X)`, `R_peor` y `L_sh` coinciden hasta `~1e-9`–`1e-11` (solo redondeo IEEE-754 de `cos/sin` en la rotación por `azimut % 90°`).

---

## 4. Caso 3 — Demanda elevada y peor mes desfavorable

### 4.1. Caso 3A (Escenario exigente pero factible)

- **Configuración verificada:** predio `7.0 m × 7.0 m`, sin obstáculos, demanda diaria `D_dia = 12.0 kWh/día`, serie anual con diciembre penalizado (`factor_diciembre = 0.40`).
- **Resultado observado (vía API local):**
  - **Estado:** **APROBADO**
  - **Tamaño del frente:** `74` soluciones
  - **Rango de `N`:** `23` a `24` paneles (mayor que el mínimo `N = 4` del Caso 1)
  - **Rango de `C(X)`:** `125985.00` a `132786.73 MXN`
  - **Rango de `E(X)`:** `13959.04` a `15292.97 kWh/año`
  - **Rango de `A(X)`:** `58.44` a `67.18 m²`
  - **Rango de `R_peor`:** `1.000` a `1.060`
  - **Mes limitante (`mes_peor`):** `12` (diciembre)
  - **Generaciones ejecutadas:** `200`
  - **Tiempo total:** `61.7968 s` en la suite final (`task-938`) y `68.5567 s` aislado (`task-909`)

### 4.2. Caso 3B (Demanda inalcanzable — infactible con diagnóstico)

- **Configuración verificada:** predio `6.0 m × 6.0 m`, sin obstáculos, demanda diaria `D_dia = 80.0 kWh/día`, serie anual con diciembre penalizado (`factor_diciembre = 0.40`).
- **Resultado observado (vía API local):**
  - **Estado:** **APROBADO**
  - **`existe_factible`:** `False` (`frente_pareto = []`)
  - **Mes limitante reportado (`mes_limitante`):** `12` (diciembre)
  - **Menor violación de energía (`menor_violacion_energia`):** `0.8772`
  - **Máxima cobertura alcanzada (`R_peor_max_alcanzado`):** `0.1228`
  - **Generaciones ejecutadas:** `200`
  - **Tiempo total:** `43.6408 s` en la suite final (`task-938`) y `40.764 s` aislado (`task-915`)

---

## 5. Recorrido completo sin internet y mejoras de interfaz (Fase 8)

- **Flujo offline verificado vía API (`task-915`):**
  - `GET /api/estado` confirmó `en_linea = False`.
  - Alta de escenario local, creación de modelo nuevo en catálogo (`OFFLINE-455` → HTTP `201`), ejecución completa de NSGA-II (`100` soluciones factibles con `desglose_costo` y `paneles_activos` para exportación CSV/JSON).
  - Acciones dependientes de red correctamente bloqueadas sin borrar datos locales: `POST /api/escenarios/{id}/serie` → HTTP `503`, `POST /api/escenarios/{id}/mapa/guardar` → HTTP `503`.
  - Consulta de `/mapa` con `mapa_guardado.disponible = False` para renderizado vectorial local.
- **Correcciones de interfaz (`frontend/src/components/` + compilación `npm --prefix frontend run build` exitosa):**
  - `EditorEscenario.tsx`: corregida dependencia `[escenarioActivoId, esNuevo]` del `useEffect` y botón `Quitar` → `Quitar obstáculo`.
  - `EditorCatalogo.tsx`: botón `Confirmar` → `Confirmar eliminación`.
  - `SeccionEjecutar.tsx`: botón `Ejecutar optimización (NSGA-II)` deshabilitado cuando falta serie meteorológica con aviso explicativo.
  - `TablaComparativaPareto.tsx`: añadido distintivo `Seleccionada` en la fila activa.

---

## 6. Diagnóstico del test atorado en Fases 0–4

- **Prueba afectada:** `tests/test_api.py::TestApiHelioGen::test_crud_catalogo_y_rechazo_sin_noct`.
- **Causa raíz:** En el entorno sandbox de Windows, `TestClient` / `asyncio.run` quedaba bloqueado indefinidamente al crear el `socketpair` de bucle local de `ProactorEventLoop`/`SelectorEventLoop` en Python 3.14.
- **Resultado al ejecutar aislado (`pytest tests/test_api.py -x -v` con `httpx.ASGITransport` en `_ClienteASGI`):**
  - En sandbox (`task-374`) volvió a quedarse bloqueado en `test_crud_catalogo_y_rechazo_sin_noct`.
  - Fuera del sandbox en la primera corrida (`task-379`), pasaron 4 pruebas y falló la quinta (`test_serie_offline_503_conserva_existente_y_mapa_local` con `422 != 503` porque el endpoint validaba el cuerpo antes de comprobar conexión offline).
  - Tras ajustar el orden de verificación offline en `escenarios.py` / `rutas.py` / `test_api.py`, la corrida aislada (`task-387`) pasó completa (`5 passed in 21.33s`).

---

## 7. Suites finales y arranque del servidor

- **Pruebas unitarias (`test_datos.py`, `test_evaluacion.py`, `test_evolutivo.py`):** `27 passed in 29.74s` (`task-932`).
- **Pruebas de API y casos de verificación (`test_api.py`, `test_verificacion_casos.py`):** `9 passed in 205.41s` (`task-938`).
- **Sonda de arranque local (`uvicorn heliogen.app:app --host 127.0.0.1 --port 8000`):**
  - `GET /` → `200`
  - `GET /api/estado` → `200` (`en_linea: true`, `version_datos: "HelioGen — Base de conocimientos normalizada (v2, 2026-11-25)"`)

