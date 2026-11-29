# ShadeMap en HelioGen

1. En el archivo `.env` de la raíz, completa `SHADEMAP_API_KEY=` con tu clave.
2. Guarda el archivo y abre **Ciudad 3D**. Si la vista ya estaba abierta, recarga la página.
3. Activa **Sombras solares**, selecciona una fecha y mueve el control horario. El botón de reproducción avanza el recorrido del día. Las horas corresponden a la zona horaria del sitio.

Docker monta el `.env` como archivo de solo lectura. El backend lee la configuración al abrir Ciudad 3D: cambiar el valor no requiere recompilar la imagen. Tras esta primera instalación, si el archivo fue reemplazado por el editor y Docker conserva la versión anterior, ejecuta `docker compose up -d --force-recreate`.

Para instalar desde cero: `docker compose up --build -d`. Si clonas el repositorio, copia primero `.env.example` a `.env`.

La clave corresponde a un SDK que corre en el navegador: el endpoint `/api/configuracion/mapa` la entrega al cliente con `Cache-Control: no-store`. No es un secreto de servidor. `.env` está excluido de Git y del contexto de compilación Docker. Aplica restricciones de dominio según lo permita tu cuenta de ShadeMap.

La capa utiliza el SDK `mapbox-gl-shadow-simulator`, elevación de AWS Terrain Tiles en formato Terrarium, edificios de OpenFreeMap y polígonos con altura de los obstáculos del escenario. Los edificios sin altura reciben una aproximación de 6 m, consistente con la vista urbana actual. Los obstáculos lowpoly se representan en el cálculo mediante su huella y altura; no mediante sus mallas detalladas. La cobertura y precisión dependen de estas fuentes.

Esta integración es visual. No altera los objetivos del algoritmo genético ni las pérdidas por sombreado calculadas con NASA POWER y la geometría del escenario.

Sin clave, el mapa sigue funcionando y el control indica que ShadeMap requiere configuración. No se inicia el SDK ni se hacen solicitudes a ShadeMap hasta disponer de una clave.

Documentación del proveedor: https://github.com/ted-piotrowski/mapbox-gl-shadow-simulator
