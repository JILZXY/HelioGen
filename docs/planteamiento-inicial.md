# Planteamiento inicial del proyecto

## Identificación

- **Nombre corto:** HelioGen.
- **Nombre largo:** Sistema inteligente para optimizar la configuración y ubicación de paneles solares para clínicas rurales.
- **Título oficial:** HelioGen: Optimización solar para clínicas rurales.

## Contexto de la problemática

Las clínicas rurales pueden tener acceso limitado a la red eléctrica y disponer de terrenos cercanos donde instalar paneles solares. La configuración del arreglo debe considerar la demanda energética de la clínica, las características de los paneles, la superficie disponible, las zonas restringidas y los obstáculos que pueden reducir la generación. Una distribución poco adecuada puede ocupar demasiado terreno, producir energía insuficiente o elevar los costos de instalación.

## Problemática

Definir manualmente la ubicación, orientación, inclinación y modelo de cada panel resulta complejo cuando se deben respetar los límites del terreno, evitar zonas prohibidas y cumplir la demanda energética. Además, las alternativas pueden variar en costo, producción y superficie ocupada. Se requiere un sistema que genere y compare configuraciones de un número fijo de paneles para encontrar opciones factibles que minimicen el costo y el área ocupada, mientras maximizan la producción anual.

## Descripción y alcance del proyecto

HelioGen es un sistema basado en algoritmos genéticos que genera y evalúa configuraciones de un conjunto fijo de paneles solares dentro de un terreno delimitado. Cada individuo representa la posición, orientación, inclinación y modelo de cada panel.

El sistema verificará que los paneles estén ubicados en áreas permitidas, que no se solapen y que la configuración cumpla la demanda energética mínima en cada mes. Evaluará cada solución según su costo total, producción fotovoltaica anual y área ocupada. Las configuraciones que igualen o superen la demanda serán aceptables; producir energía excedente no las invalidará ni se penalizará por sí mismo.

El alcance considera paneles y costos asociados con su colocación y preparación permitida del terreno. No incluye dimensionar baterías, inversores ni una instalación eléctrica completa. La estimación mensual de energía tampoco garantiza suministro continuo durante la noche.

## Variables de decisión

Para cada panel `i` del conjunto de `N` módulos:

- Posición local `xᵢ` dentro del terreno, en metros.
- Posición local `yᵢ` dentro del terreno, en metros.
- Azimut `φᵢ`, que representa la orientación del panel, en grados.
- Inclinación `θᵢ` respecto a la horizontal, en grados.
- Modelo `mᵢ`, seleccionado por su identificador dentro del catálogo de paneles.

La cantidad `N` se fija para cada escenario y no es modificada por el algoritmo. La configuración puede generarse panel por panel o mediante patrones por filas, pero se evaluará como una lista de módulos ubicados.

## Variables y objetivos de optimización

Las tres variables a optimizar son:

- **Costo total `C(X)`, en MXN:** costo de módulos, soportes, montaje, preparación permitida del terreno y costos fijos aplicables. Se busca minimizarlo.
- **Producción anual `E(X)`, en kWh/año:** energía estimada para el arreglo durante el periodo evaluado, considerando las condiciones meteorológicas, las características de los módulos y el sombreado. Se busca maximizarla.
- **Área ocupada `A(X)`, en m²:** superficie del terreno utilizada por la configuración de paneles. Se calculará a partir de la geometría y ubicación de los módulos, evitando contar dos veces las áreas superpuestas. La inclusión de espacios de separación obligatorios en esta medida debe seguir la regla de montaje que se defina para el escenario. Se busca minimizarla.

La pérdida por sombreado puede registrarse para interpretar la producción, pero no forma parte de estos tres objetivos.

## Restricciones de aceptación

- Los paneles deben permanecer en áreas permitidas.
- Los paneles no deben solaparse.
- La configuración debe igualar o superar la demanda energética mínima en todos los meses evaluados.
- La demanda mínima es una restricción de aceptación. El excedente de energía no recibe una penalización automática.

## Base de conocimiento

La base de conocimiento contendrá los datos que permanecen fijos durante una ejecución:

- **Sitio:** coordenadas geográficas, zona horaria y sistema local de coordenadas.
- **Terreno:** geometría, superficie disponible, zonas permitidas, condicionadas o prohibidas y franjas de seguridad.
- **Obstáculos:** ubicación, geometría, altura, tipo y clasificación de protección.
- **Catálogo de paneles:** fabricante, modelo, potencia nominal, dimensiones, coeficiente de temperatura y precio.
- **Datos meteorológicos:** irradiancia disponible, temperatura, fechas y duración de cada intervalo.
- **Perfil de demanda:** demanda constante de la clínica y periodo usado para verificar su cobertura.
- **Reglas de costos:** tarifas de soportes, montaje, preparación autorizada y costos fijos.
- **Escenario:** cantidad fija de paneles, periodo de evaluación, resolución temporal, superficie y moneda base.
- **Fuentes de datos:** procedencia, unidades, fecha de consulta y calidad.

## Entradas al sistema

Para ejecutar la optimización, el usuario seleccionará o proporcionará:

- Delimitación, coordenadas y superficie del terreno.
- Zonas permitidas, condicionadas y prohibidas.
- Obstáculos relevantes.
- Cantidad fija `N` de paneles para el escenario.
- Demanda energética constante de la clínica.
- Periodo y datos meteorológicos que se analizarán.
- Catálogo de paneles disponibles.
- Costos y tarifas aplicables.
- Resolución temporal y criterio para verificar la demanda mensual.
- Parámetros del algoritmo genético necesarios para la ejecución, como tamaño de población y cantidad de generaciones, cuyos valores aún deben definirse.

## Salidas esperadas del sistema

El sistema presentará al menos tres configuraciones factibles para comparar. Para cada una mostrará:

- Posición, azimut, inclinación y modelo de cada panel.
- Estado de factibilidad y motivo de incumplimiento, cuando corresponda.
- Costo total y desglose de sus componentes.
- Producción anual y producción estimada por mes.
- Demanda mensual y razón de cobertura del peor mes.
- Área total ocupada por la configuración.
- Una representación visual del arreglo sobre el terreno, con obstáculos y zonas restringidas.
- Gráficas de evolución por generación de la aptitud y de los tres objetivos.
- Una tabla comparativa de las configuraciones presentadas.
- Como dato informativo, pérdidas estimadas por sombreado, sin usarlas como objetivo de optimización.

## Nota de consistencia del documento fuente

El documento de Word todavía presenta la pérdida por sombreado como tercer objetivo y usa ese indicador en la fórmula provisional de aptitud. Con esta decisión, esa parte de la especificación deberá actualizarse para sustituir `Lₛₕ(X)` por el área ocupada `A(X)`.

## Puntos por alinear antes de cerrar el reporte

Esta sección registra discrepancias entre el planteamiento inicial y la implementación o las pruebas ya realizadas; no modifica el contenido fuente anterior:

- El planteamiento define `N` como fijo por escenario, mientras que las corridas de prueba guardadas se ejecutaron en modo `N` variable. El reporte debe explicar con precisión qué alcance corresponde a cada grupo de pruebas.
- Los registros del algoritmo usan métricas multiobjetivo y no contienen un campo de aptitud escalar. Cualquier aptitud derivada debe explicar su normalización, el manejo de factibilidad y qué estadísticas se obtuvieron de los datos guardados.
- Los parámetros de tamaño de población y cantidad de generaciones se describen en el planteamiento como pendientes de definir; las corridas ya realizadas usaron parámetros concretos que deben reportarse como configuración experimental.
