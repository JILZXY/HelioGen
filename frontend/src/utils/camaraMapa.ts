import { Camera, Matrix4 } from "three";
import type { CustomRenderMethodInput } from "maplibre-gl";

/** Conserva la proyección del mapa y expone su vista real a los shaders de iluminación. */
export function sincronizarCamaraMapa(camera: Camera, entrada: Pick<CustomRenderMethodInput, "projectionMatrix" | "defaultProjectionData">, local: Matrix4) {
  camera.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = false;
  camera.projectionMatrix.fromArray(entrada.projectionMatrix);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  // mainMatrix = proyección × vista geográfica. Three necesita vista y
  // proyección separadas para transformar normales, luces y posición del ojo.
  camera.matrixWorldInverse.copy(camera.projectionMatrixInverse)
    .multiply(new Matrix4().fromArray(entrada.defaultProjectionData.mainMatrix))
    .multiply(local);
  camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
  camera.position.setFromMatrixPosition(camera.matrixWorld);
}
