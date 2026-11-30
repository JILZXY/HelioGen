import * as THREE from "three";
import type { EstadoSolar } from "../utils/solar";

/** Sombras de las mallas completas: incluye nuevos descendientes al reconstruir la escena. */
export class SombrasModelos {
  readonly sol = new THREE.DirectionalLight(0xfff2d5, 2.4);
  readonly ambiente = new THREE.AmbientLight(0xffffff, 0.7);
  readonly cielo = new THREE.HemisphereLight(0xe8f1ff, 0xb5aa91, 1.25);
  private limites = new THREE.Box3();
  private centro = new THREE.Vector3();
  private radio = 30;
  private estado: EstadoSolar | null = null;

  constructor(private escena: THREE.Scene) {
    this.sol.castShadow = true;
    this.sol.shadow.mapSize.set(2048, 2048);
    this.sol.shadow.bias = -0.0001;
    this.sol.shadow.normalBias = 0.025;
    this.sol.shadow.autoUpdate = false;
    this.cielo.position.set(0, 1, 0);
    escena.add(this.sol, this.sol.target, this.ambiente, this.cielo);
  }

  actualizarGeometria(modelos: THREE.Group) {
    modelos.traverse(objeto => {
      if (!(objeto instanceof THREE.Mesh)) return;
      objeto.castShadow = objeto.userData.soloReceptor !== true;
      objeto.receiveShadow = true;
      const materiales = Array.isArray(objeto.material) ? objeto.material : [objeto.material];
      const facetados = materiales.filter((material): material is THREE.MeshStandardMaterial =>
        material instanceof THREE.MeshStandardMaterial && (material.flatShading || material.userData.normalesFacetadas === true)
      );
      if (facetados.length) {
        // La cámara de MapLibre contiene la vista en projectionMatrix. Las derivadas
        // de flatShading no son normales fiables en este espacio. Conservar las
        // facetas con normales explícitas de cada triángulo, calculadas en metros.
        if (objeto.geometry.index) {
          const anterior = objeto.geometry;
          objeto.geometry = anterior.toNonIndexed();
          anterior.dispose();
        }
        objeto.geometry.computeVertexNormals();
        facetados.forEach(material => {
          material.userData.normalesFacetadas = true;
          material.flatShading = false;
          material.needsUpdate = true;
        });
      }
      materiales.forEach(material => { material.shadowSide = THREE.DoubleSide; });
    });
    modelos.updateMatrixWorld(true);
    this.limites.setFromObject(modelos);
    if (this.limites.isEmpty()) return;
    this.limites.getCenter(this.centro);
    this.radio = Math.max(10, this.limites.getSize(new THREE.Vector3()).length() / 2);
    if (this.estado) this.actualizarSol(this.estado);
  }

  actualizarSol(estado: EstadoSolar) {
    this.estado = estado;
    const esDia = estado.altura > 0;
    const alturaDiurna = Math.max(0, Math.sin(estado.altura));
    this.sol.intensity = estado.activo ? (esDia ? 1.8 + alturaDiurna * 1.8 : 0) : 3;
    this.ambiente.intensity = estado.activo ? (esDia ? 0.45 : 0.12) : 0.5;
    this.cielo.intensity = estado.activo ? (esDia ? 1.1 + alturaDiurna * 0.4 : 0.18) : 1.4;
    this.sol.color.set(esDia && estado.altura < Math.PI / 12 ? 0xffd3a1 : 0xfff2df);
    this.sol.castShadow = estado.activo && esDia;
    const direccion = estado.activo ? new THREE.Vector3(...estado.direccion) : new THREE.Vector3(-0.4, 0.8, 0.4).normalize();
    this.sol.position.copy(this.centro).addScaledVector(direccion, this.radio * 4);
    this.sol.target.position.copy(this.centro);
    this.sol.updateMatrixWorld(true);
    this.sol.target.updateMatrixWorld(true);
    const camara = this.sol.shadow.camera;
    camara.position.copy(this.sol.position);
    camara.up.set(0, 1, 0);
    camara.lookAt(this.centro);
    camara.updateMatrixWorld(true);
    // Ajustar al volumen completo evita recortar sombras al cambiar hora o inclinación.
    const cajaLuz = this.limites.clone().applyMatrix4(camara.matrixWorldInverse);
    const margen = this.radio * 0.08;
    if (!cajaLuz.isEmpty()) {
      camara.left = cajaLuz.min.x - margen;
      camara.right = cajaLuz.max.x + margen;
      camara.bottom = cajaLuz.min.y - margen;
      camara.top = cajaLuz.max.y + margen;
      camara.near = Math.max(0.1, -cajaLuz.max.z - margen);
      camara.far = Math.max(camara.near + 1, -cajaLuz.min.z + margen);
      camara.updateProjectionMatrix();
    }
    this.sol.shadow.needsUpdate = true;
  }

  liberar() {
    this.sol.shadow.map?.dispose();
    this.escena.remove(this.sol, this.sol.target, this.ambiente, this.cielo);
  }
}
