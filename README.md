# HelioGen

Sistema basado en algoritmos genéticos multiobjetivo (**NSGA-II** con número variable de paneles $N$) para generar, evaluar y comparar configuraciones fotovoltaicas dentro de un predio delimitado, orientado a clínicas rurales con acceso limitado a la red eléctrica y operación **offline-first**.

## Estructura del proyecto

- `heliogen/app.py`: punto de entrada local; inicia el servidor FastAPI y sirve la interfaz web compilada en `http://127.0.0.1:8000`.
- `heliogen/datos/`: gestión local y validación de integridad (6 reglas) para `data/base-conocimiento.json`, `data/catalogo.json`, escenarios en `data/escenarios/<id>/`, descarga de series NASA POWER y teselas locales de OpenStreetMap.
- `heliogen/evaluacion/`: geometría continua y cuadrícula (`s = 0.5 m`), irradiancia POA (`pvlib` Hay-Davies, descomposición de Erbs cuando solo hay GHI), modelo térmico NOCT (`eta_fija = 0.85`), sombreado por obstáculos (`sombreado_panel_rotado`), costos $C(X)$, energía $E(X)$, área ocupada $A(X)$, cobertura del peor mes $R_{\text{peor}}$ y factibilidad.
- `heliogen/evolutivo/`: representación de longitud variable $N \in [1, N_{\max}]$, corrida semilla $N_0$, cruce por panel (`0.9`), mutación (`0.1` / `0.05` activación), reparación espacial y algoritmo NSGA-II (`pymoo`).
- `heliogen/api/`: endpoints REST en `/api/*` y gestor asíncrono de ejecuciones.
- `frontend/`: interfaz web en React 18 + Vite + TypeScript + Tailwind CSS + Recharts (editor de escenario, catálogo, ejecución en vivo, frente de Pareto, tabla comparativa, mapa SVG/teselas y exportación CSV/JSON).
- `data/`: `base-conocimiento.json`, `catalogo.json` y carpeta `escenarios/`.
- `docs/`: resultados de verificación del modelo (`docs/verificacion-casos.md`).
- `tests/`: pruebas automatizadas por módulo, API y casos oficiales de verificación.
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`: empaquetado opcional en contenedor Docker para distribución reproducible.

---

## Requisitos e instalación

> [!NOTE]
> La especificación base menciona **Python 3.12**; el entorno real verificado y probado en este repositorio utiliza **Python 3.14.7** (`.venv`), sin alteraciones al modelo matemático ni a los parámetros del algoritmo.

### 1. Entorno Python (obligatorio)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 2. Interfaz web (opcional; ya compilada en `frontend/dist`)

Requiere Node.js y npm solo si deseas modificar o recompilar el frontend:

```powershell
npm --prefix frontend install
npm --prefix frontend run build
```

---

## Cómo arrancar sin Docker (en local)

Con el entorno virtual activado (o invocando directamente `.venv\Scripts\python.exe`):

```powershell
python -m heliogen.app
```

También es posible arrancar explícitamente con Uvicorn sin abrir navegador automático:

```powershell
.venv\Scripts\python.exe -m uvicorn heliogen.app:app --host 127.0.0.1 --port 8000
```

Endpoints principales en `http://127.0.0.1:8000`:
- `/` — interfaz web de HelioGen (si existe `frontend/dist`).
- `/api/estado` — estado de conexión local (`en_linea`), versión de datos y fecha de última descarga.

## Cómo construir y arrancar con Docker (opcional, para distribución)

Docker es **opcional** (recomendado para distribuir o reproducir el entorno científico fijo con Python 3.12, `pvlib`, `shapely` y `pymoo`). El servidor dentro del contenedor y el arranque local sin Docker (`python -m heliogen.app`) comparten exactamente los mismos datos persistentes en `./data` gracias al montaje de volumen `./data:/app/data` (catálogo, escenarios, series meteorológicas, ejecuciones y teselas de mapa guardadas).

```powershell
# Construir la imagen multi-etapa (Node 20 + Python 3.12-slim) y levantar el servicio
docker compose up --build
```

Una vez iniciado, abre la interfaz y la API en `http://localhost:8000`. Dentro del contenedor, todas las funciones offline siguen operando con `./data` aunque no haya acceso a internet. Para detener el contenedor:

```powershell
docker compose down
```

---

## Uso sin internet (offline-first)

HelioGen permite trabajar de extremo a extremo sin conexión siempre que el escenario cuente con su serie meteorológica local guardada:

1. **Catálogo de paneles (`GET/POST/PUT/DELETE /api/catalogo`):**
   - Al añadir un modelo en `data/catalogo.json` se exigen los **6 datos mínimos** (`02-datos-catalogo.md §1`): potencia STC (`P_STC_W`), dimensiones (`largo_mm`, `ancho_mm`), eficiencia (`eficiencia`), coeficiente de temperatura de $P_{\max}$ (`coef_temp_Pmax_pct_C`), temperatura nominal de operación (`NOCT_C`) y precio de referencia (`precio_ref_MXN`) con fuente y fecha.
   - Si falta algún dato, el alta se rechaza indicando el campo faltante. La regla de estimación `9 MXN/Wp` solo se aplica cuando se solicita explícitamente.
2. **Escenarios locales (`data/escenarios/<id>/escenario.json`):**
   - Crea y edita sitio/coordenadas, zonas (`permitida`, `condicionada`, `prohibida`), obstáculos (altura, protección, cargo), perfil de demanda ($D_{\text{día}}$) y reglas de costo con fuente y fecha por dato. Los campos sin dato se muestran como `Sin definir` sin inventar valores.
3. **Ejecución de optimización NSGA-II y análisis de resultados:**
   - Lanza ejecuciones con los parámetros adoptados (`poblacion = 100`, `generaciones_max = 200`, `convergencia_generaciones = 30`).
   - Explora la gráfica del frente de Pareto ($C(X)$ vs $E(X)$ con $A(X)$), compara configuraciones en tabla ordenable, inspecciona el desglose por panel/mes/costo y visualiza la distribución sobre el **mapa vectorial local** (`MapaTerreno`) cuando no hay teselas descargadas.
   - Exporta los resultados del frente y el detalle de configuraciones a **CSV** o **JSON**.

---

## Acciones que requieren internet

Cuando el detector de conexión indica modo sin línea, las acciones dependientes de red se deshabilitan en la interfaz y la API responde HTTP `503` conservando intactos los datos previos:

- **Descargar serie meteorológica (NASA POWER):** desde el editor de escenario (`POST /api/escenarios/{id}/serie`) descarga el año horario (`ALLSKY_SFC_SW_DWN`, `T2M` y variables disponibles) en `data/escenarios/<id>/serie_meteorologica.json`. Si ya existe una serie guardada y falla la conexión, nunca se sobrescribe ni borra.
- **Guardar mapa de la zona (OpenStreetMap):** pulsa **«Guardar mapa de esta zona»** (`POST /api/escenarios/{id}/mapa/guardar`) para descargar y cachear localmente las teselas PNG de OpenStreetMap del rectángulo del predio para los niveles de **zoom 17, 18 y 19** en `data/escenarios/<id>/mapa_tiles/{z}/{x}/{y}.png`, registrando fecha y fuente en `mapa.json`. Una vez guardado, el mapa de fondo funciona sin internet.
- **Actualizar datos:** consulta de actualización de catálogo/fichas desde la barra superior (`POST /api/actualizar-datos`).

---

## Pruebas automatizadas y verificación del modelo

```powershell
# Pruebas unitarias locales (datos, evaluación física/geométrica y NSGA-II)
.venv\Scripts\python.exe -m pytest tests/test_datos.py tests/test_evaluacion.py tests/test_evolutivo.py -v

# Pruebas de API local y 3 casos oficiales de verificación + recorrido offline
.venv\Scripts\python.exe -u -m pytest tests/test_api.py tests/test_verificacion_casos.py -v -s
```

Los resultados reales observados para los 3 casos de verificación (`03-implementacion.md §4`), la comparación antes/después del Caso 2 y el recorrido completo sin internet se encuentran documentados en [`docs/verificacion-casos.md`](docs/verificacion-casos.md).
