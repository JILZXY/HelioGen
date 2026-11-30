import React, { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import * as THREE from "three";
import { Box, Building2, ChevronLeft, ChevronRight, Crosshair } from "lucide-react";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";
import type { MapaEscenario, ModeloPanel, PanelActivo } from "../types";
import { SombrasShadeMap } from "./SombrasShadeMap";
import { SombrasModelos } from "./SombrasModelos";
import type { EstadoSolar } from "../utils/solar";
import { sincronizarCamaraMapa } from "../utils/camaraMapa";

interface MapaUrbano3DProps {
  mapa: MapaEscenario;
  panelesActivos: PanelActivo[];
  catalogo: ModeloPanel[];
  mostrarZonas: boolean;
  mostrarObstaculos: boolean;
  mostrarPaneles: boolean;
  mostrarCuadricula: boolean;
}

type Anillo = number[][];
type Opcion = {
  mapa: MapaEscenario;
  paneles: PanelActivo[];
  catalogo: ModeloPanel[];
  mostrarObstaculos: boolean;
  mostrarPaneles: boolean;
};

const URL_ESTILO = "https://tiles.openfreemap.org/styles/bright";
const URL_VECTOR = "https://tiles.openfreemap.org/planet";
const URL_TERRENO = "https://tiles.mapterhorn.com/tilejson.json";
const ID_CAPA_MODELOS = "modelos-lowpoly-escenario";
const TIPOS_MODELO = ["Panel solar", "Árbol", "Pino", "Palmera", "Tinaco", "Cisterna", "Bodega", "Casa", "Edificio", "Transformador", "Farol", "Antena", "Torre celular", "Vehículo"];

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function localAGeografico(x: number, y: number, mapa: MapaEscenario) {
  const latitud = mapa.sitio.lat0 + y / 111_320;
  const longitud = mapa.sitio.lon0 + x / (111_320 * Math.cos((mapa.sitio.lat0 * Math.PI) / 180));
  return { longitud, latitud };
}

function centroYDimensiones(anillo: Anillo) {
  const xs = anillo.map(([x]) => x);
  const ys = anillo.map(([, y]) => y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    ancho: Math.max(0.7, x1 - x0),
    largo: Math.max(0.7, y1 - y0),
  };
}

function cerrarAnillo(anillo: Anillo): number[][] {
  if (anillo.length === 0) return [];
  const puntos = anillo.map(([x, y]) => [x, y]);
  const [xPrimero, yPrimero] = puntos[0];
  const [xUltimo, yUltimo] = puntos[puntos.length - 1];
  if (xPrimero !== xUltimo || yPrimero !== yUltimo) puntos.push([xPrimero, yPrimero]);
  return puntos;
}

function material(color: string | number, roughness = 0.8) {
  return new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
}

function agregarCaja(
  grupo: THREE.Group,
  ancho: number,
  alto: number,
  largo: number,
  color: string | number,
  posicion: [number, number, number],
  rugosidad = 0.8
) {
  const malla = new THREE.Mesh(new THREE.BoxGeometry(ancho, alto, largo), material(color, rugosidad));
  malla.position.set(...posicion);
  malla.castShadow = true;
  malla.receiveShadow = true;
  grupo.add(malla);
  return malla;
}

function agregarPuntal(
  grupo: THREE.Group,
  desde: THREE.Vector3,
  hasta: THREE.Vector3,
  radio: number,
  color: string | number,
  lados = 5
) {
  const direccion = new THREE.Vector3().subVectors(hasta, desde);
  const malla = new THREE.Mesh(
    new THREE.CylinderGeometry(radio * 0.8, radio, direccion.length(), lados, 1),
    material(color)
  );
  malla.position.copy(desde).add(hasta).multiplyScalar(0.5);
  malla.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direccion.normalize());
  malla.castShadow = true;
  grupo.add(malla);
  return malla;
}

function crearPanelLowpoly(modelo: ModeloPanel, panel: PanelActivo) {
  const raiz = new THREE.Group();
  const ancho = Math.max(0.7, modelo.ancho_mm / 1000);
  const largo = Math.max(1, modelo.largo_mm / 1000);
  const metal = 0xcbd5df;
  const metalOscuro = 0x64748b;
  const azulCelda = [0x155c9a, 0x216fae, 0x1b659f, 0x2878b7];
  const inclinacion = THREE.MathUtils.degToRad(Math.max(0, Math.min(60, panel.theta_i)));
  const alturaMontaje = Math.max(0.85, (largo + 0.16) * Math.sin(inclinacion) / 2 + 0.35);

  // Base, columna y articulación hacen que se lea como un panel montado, no como una caja.
  const baseAncho = Math.max(0.75, ancho * 0.92);
  const perfilBase = new THREE.Shape();
  const bisel = 0.09;
  perfilBase.moveTo(-baseAncho / 2 + bisel, -0.38);
  perfilBase.lineTo(baseAncho / 2 - bisel, -0.38);
  perfilBase.lineTo(baseAncho / 2, -0.38 + bisel);
  perfilBase.lineTo(baseAncho / 2, 0.38 - bisel);
  perfilBase.lineTo(baseAncho / 2 - bisel, 0.38);
  perfilBase.lineTo(-baseAncho / 2 + bisel, 0.38);
  perfilBase.lineTo(-baseAncho / 2, 0.38 - bisel);
  perfilBase.lineTo(-baseAncho / 2, -0.38 + bisel);
  perfilBase.closePath();
  const base = new THREE.Mesh(new THREE.ExtrudeGeometry(perfilBase, { depth: 0.07, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: 0.045, bevelThickness: 0.045 }), material(0x64748b));
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.05;
  raiz.add(base);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.29, 0.22, 6), material(0x77818d));
  pedestal.position.y = 0.24;
  raiz.add(pedestal);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      agregarCaja(raiz, 0.22, 0.12, 0.24, 0x475569, [x * baseAncho * 0.38, 0.06, z * 0.27]);
    }
  }
  const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.12, alturaMontaje - 0.22, 5, 1), material(0x94a3b8));
  poste.position.y = alturaMontaje / 2;
  poste.castShadow = true;
  raiz.add(poste);
  const articulacion = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), material(0x64748b));
  articulacion.position.y = alturaMontaje - 0.1;
  raiz.add(articulacion);

  const marco = new THREE.Group();
  marco.position.y = alturaMontaje;
  marco.rotation.order = "YXZ";
  marco.rotation.y = THREE.MathUtils.degToRad(panel.phi_i);
  marco.rotation.x = -inclinacion;
  raiz.add(marco);

  const anchoMarco = ancho + 0.16;
  const largoMarco = largo + 0.16;
  agregarCaja(marco, anchoMarco, 0.055, largoMarco, metal, [0, 0, 0]);
  agregarCaja(marco, ancho, 0.026, largo, 0x0b3158, [0, 0.039, 0], 0.44);

  const columnas = 4;
  const filas = 4;
  const pasoX = ancho / columnas;
  const pasoZ = largo / filas;
  for (let fila = 0; fila < filas; fila += 1) {
    for (let columna = 0; columna < columnas; columna += 1) {
      const celda = new THREE.Mesh(
        new THREE.BoxGeometry(pasoX - 0.028, 0.016, pasoZ - 0.028),
        material(azulCelda[(fila + columna) % azulCelda.length], 0.38)
      );
      celda.position.set(
        -ancho / 2 + pasoX * (columna + 0.5),
        0.063,
        -largo / 2 + pasoZ * (fila + 0.5)
      );
      marco.add(celda);
      const faceta = new THREE.BufferGeometry();
      faceta.setAttribute("position", new THREE.Float32BufferAttribute([
        -pasoX / 2 + 0.014, 0.009, -pasoZ / 2 + 0.014,
        pasoX / 2 - 0.014, 0.009, pasoZ / 2 - 0.014,
        pasoX / 2 - 0.014, 0.009, -pasoZ / 2 + 0.014,
      ], 3));
      faceta.computeVertexNormals();
      const brillo = new THREE.Mesh(faceta, material(0x4785b7, 0.58));
      brillo.position.copy(celda.position);
      marco.add(brillo);
    }
  }

  // Marco perimetral y separadores claros, visibles como la retícula de celdas de un módulo.
  const barraAncha = 0.034;
  agregarCaja(marco, anchoMarco, 0.035, barraAncha, metal, [0, 0.071, -largoMarco / 2 + barraAncha / 2]);
  agregarCaja(marco, anchoMarco, 0.035, barraAncha, metal, [0, 0.071, largoMarco / 2 - barraAncha / 2]);
  agregarCaja(marco, barraAncha, 0.035, largoMarco, metal, [-anchoMarco / 2 + barraAncha / 2, 0.071, 0]);
  agregarCaja(marco, barraAncha, 0.035, largoMarco, metal, [anchoMarco / 2 - barraAncha / 2, 0.071, 0]);
  for (let columna = 1; columna < columnas; columna += 1) {
    const x = -ancho / 2 + pasoX * columna;
    agregarCaja(marco, 0.018, 0.025, largo, metal, [x, 0.07, 0]);
  }
  for (let fila = 1; fila < filas; fila += 1) {
    const z = -largo / 2 + pasoZ * fila;
    agregarCaja(marco, ancho, 0.025, 0.018, metal, [0, 0.07, z]);
  }

  for (const lado of [-1, 1]) {
    agregarPuntal(
      marco,
      new THREE.Vector3(lado * ancho * 0.31, -0.21, lado * largo * 0.27),
      new THREE.Vector3(lado * ancho * 0.43, -0.015, lado * largo * 0.38),
      0.025,
      metalOscuro,
      4
    );
  }
  return raiz;
}

function crearArbol(ancho: number, altura: number, variante = "", semilla = 0) {
  const grupo = new THREE.Group();
  const esPalmera = variante.includes("palmera");
  const esPino = variante.includes("pino") || variante.includes("conifera");
  const alturaTronco = Math.max(0.7, altura * (esPalmera ? 0.9 : esPino ? 0.3 : 0.6));
  const radioTronco = Math.max(0.12, Math.min(ancho * 0.13, 0.34));
  const tronco = new THREE.Mesh(
    new THREE.CylinderGeometry(radioTronco * 0.72, radioTronco, alturaTronco, 5),
    material(0x79523a)
  );
  tronco.position.y = alturaTronco / 2;
  tronco.castShadow = true;
  grupo.add(tronco);

  if (esPalmera) {
    const copaY = altura * 0.92;
    const radioHoja = Math.max(0.85, Math.min(ancho * 0.78, altura * 0.24));
    const corona = new THREE.Mesh(new THREE.IcosahedronGeometry(radioTronco * 1.6, 0), material(0x527a43));
    corona.position.y = copaY;
    grupo.add(corona);
    for (let hoja = 0; hoja < 7; hoja += 1) {
      const angulo = (hoja / 7) * Math.PI * 2 + semilla * 0.31;
      const desde = new THREE.Vector3(0, copaY, 0);
      const hasta = new THREE.Vector3(Math.cos(angulo) * radioHoja, copaY - 0.24, Math.sin(angulo) * radioHoja);
      agregarPuntal(grupo, desde, hasta, 0.075, hoja % 2 ? 0x4f8c4c : 0x699c4f, 4);
    }
    return grupo;
  }

  if (esPino) {
    const radio = Math.max(0.65, Math.min(ancho * 0.64, altura * 0.22));
    for (let nivel = 0; nivel < 3; nivel += 1) {
      const copa = new THREE.Mesh(
        new THREE.ConeGeometry(radio * (1 - nivel * 0.19), Math.max(1, altura * 0.42), 5, 1),
        material(nivel % 2 ? 0x39734b : 0x4f8c4c)
      );
      copa.position.y = alturaTronco + altura * (0.18 + nivel * 0.2);
      copa.rotation.y = semilla * 0.17 + nivel * 0.2;
      grupo.add(copa);
    }
    return grupo;
  }

  const radioCopa = Math.max(0.75, Math.min(ancho * 0.56, altura * 0.25));
  const tonos = [0x39734b, 0x4f8750, 0x609957];
  const racimos = [
    [0, 0.73, 0, 1],
    [-0.48, 0.58, 0.1, 0.69],
    [0.46, 0.61, -0.12, 0.72],
    [0.08, 0.48, 0.43, 0.67],
  ] as const;
  racimos.forEach(([x, y, z, escala], indice) => {
    const copa = new THREE.Mesh(new THREE.IcosahedronGeometry(radioCopa * escala, 0), material(tonos[(indice + semilla) % tonos.length]));
    copa.scale.set(1 + (semilla % 3) * 0.06, 0.82 + (indice % 2) * 0.12, 0.92);
    copa.position.set(x * radioCopa, altura * y, z * radioCopa);
    copa.rotation.y = (indice + semilla) * 0.47;
    copa.castShadow = true;
    grupo.add(copa);
  });
  return grupo;
}

function crearTanque(ancho: number, largo: number, altura: number, variante = "") {
  const grupo = new THREE.Group();
  const tinaco = variante.includes("tinaco");
  const radio = Math.max(0.55, Math.min(ancho, largo) * 0.43);
  const cuerpo = new THREE.Mesh(
    new THREE.CylinderGeometry(radio * 0.94, radio, altura, 8, 1),
    material(tinaco ? 0x263b3a : 0x8798a2, 0.64)
  );
  cuerpo.position.y = altura / 2;
  grupo.add(cuerpo);
  const tapa = new THREE.Mesh(new THREE.CylinderGeometry(radio * 0.94, radio * 0.94, 0.13, 8), material(tinaco ? 0x354f4c : 0xc3cdd2));
  tapa.position.y = altura + 0.05;
  grupo.add(tapa);
  const aro = new THREE.Mesh(new THREE.TorusGeometry(radio * 0.94, 0.035, 4, 8), material(0x64748b));
  aro.rotation.x = Math.PI / 2;
  aro.position.y = altura * 0.72;
  grupo.add(aro);
  for (let i = 0; i < 3; i += 1) {
    const peldaño = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.045, 0.045), material(0x475569));
    peldaño.position.set(0, 0.55 + i * 0.34, radio * 0.94);
    grupo.add(peldaño);
  }
  return grupo;
}

function crearCisternaHorizontal(ancho: number, largo: number, altura: number) {
  const grupo = new THREE.Group();
  const longitud = Math.max(1.2, Math.max(ancho, largo) * 0.8);
  const radio = Math.max(0.4, Math.min(altura * 0.4, Math.min(ancho, largo) * 0.42));
  const cuerpo = new THREE.Mesh(
    new THREE.CylinderGeometry(radio, radio, longitud, 8, 1),
    material(0x9aa8a9, 0.65)
  );
  cuerpo.rotation.z = Math.PI / 2;
  cuerpo.position.y = radio + 0.38;
  cuerpo.castShadow = true;
  grupo.add(cuerpo);
  for (const x of [-1, 1]) {
    agregarCaja(grupo, 0.14, 0.46, radio * 1.7, 0x64748b, [x * longitud * 0.29, 0.22, 0]);
  }
  for (const lado of [-1, 1]) {
    const tapa = new THREE.Mesh(new THREE.CylinderGeometry(radio * 0.92, radio * 0.92, 0.08, 8), material(0xc3cdd2));
    tapa.rotation.z = Math.PI / 2;
    tapa.position.set(lado * longitud * 0.51, radio + 0.38, 0);
    grupo.add(tapa);
  }
  return grupo;
}

function crearTechoDosAguas(grupo: THREE.Group, ancho: number, largo: number, yAlero: number, altura: number, color: number) {
  const geometria = new THREE.BufferGeometry();
  const z0 = -largo / 2;
  const z1 = largo / 2;
  const vertices = new Float32Array([
    -ancho / 2, yAlero, z0, 0, yAlero + altura, z0, 0, yAlero + altura, z1,
    -ancho / 2, yAlero, z0, 0, yAlero + altura, z1, -ancho / 2, yAlero, z1,
    ancho / 2, yAlero, z0, 0, yAlero + altura, z1, 0, yAlero + altura, z0,
    ancho / 2, yAlero, z0, ancho / 2, yAlero, z1, 0, yAlero + altura, z1,
  ]);
  geometria.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometria.computeVertexNormals();
  const techo = new THREE.Mesh(geometria, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, side: THREE.DoubleSide }));
  techo.castShadow = true;
  grupo.add(techo);
}

function crearEdificio(ancho: number, largo: number, altura: number, variante = "edificio", semilla = 0) {
  const grupo = new THREE.Group();
  const bodega = variante.includes("bodega") || variante.includes("almacen");
  const casa = variante.includes("casa") || variante.includes("vivienda");
  const anchoReal = Math.max(1.8, ancho);
  const largoReal = Math.max(1.8, largo);
  const altoMuros = Math.max(2.2, altura * (bodega ? 0.76 : 0.9));
  const colores = [0xd8c6a8, 0xc7d0bf, 0xd8bda8];
  const colorMuro = bodega ? 0xc7c8bd : casa ? colores[semilla % colores.length] : 0xc4c9c7;
  agregarCaja(grupo, anchoReal, altoMuros, largoReal, colorMuro, [0, altoMuros / 2, 0]);

  if (bodega || casa) {
    crearTechoDosAguas(grupo, anchoReal * 1.04, largoReal * 1.04, altoMuros, Math.max(0.55, altura * 0.22), bodega ? 0x687981 : 0x985e4c);
  } else {
    const losa = new THREE.Mesh(new THREE.BoxGeometry(anchoReal + 0.18, 0.16, largoReal + 0.18), material(0x899493));
    losa.position.y = altoMuros + 0.08;
    grupo.add(losa);
    for (const x of [-1, 1]) {
      agregarCaja(grupo, 0.12, 0.28, largoReal, 0x9ca6a4, [x * (anchoReal / 2), altoMuros + 0.26, 0]);
    }
  }

  const niveles = Math.max(1, Math.min(4, Math.floor(altoMuros / 2.8)));
  const columnas = Math.max(1, Math.min(4, Math.floor(anchoReal / 1.35)));
  const anchoVentana = Math.min(0.62, anchoReal / (columnas * 2.4));
  for (let nivel = 0; nivel < (bodega ? 1 : niveles); nivel += 1) {
    const y = bodega ? altoMuros * 0.66 : altoMuros * ((nivel + 0.58) / (niveles + 0.15));
    for (let columna = 0; columna < columnas; columna += 1) {
      const x = -anchoReal / 2 + (columna + 0.5) * (anchoReal / columnas);
      const ventana = new THREE.Mesh(
        new THREE.BoxGeometry(anchoVentana, bodega ? 0.42 : 0.58, 0.06),
        material(bodega ? 0x7b9ba3 : 0x75b8d1, 0.4)
      );
      ventana.position.set(x, y, largoReal / 2 + 0.035);
      grupo.add(ventana);
    }
  }

  const puertaAncho = bodega ? Math.min(1.8, anchoReal * 0.48) : Math.min(0.82, anchoReal * 0.24);
  const puertaAlto = bodega ? Math.min(2.2, altoMuros * 0.76) : Math.min(1.85, altoMuros * 0.74);
  const puerta = new THREE.Mesh(new THREE.BoxGeometry(puertaAncho, puertaAlto, 0.075), material(bodega ? 0x58666a : 0x684a39));
  puerta.position.set(0, puertaAlto / 2, largoReal / 2 + 0.045);
  grupo.add(puerta);
  if (bodega) {
    for (let linea = 0; linea < 4; linea += 1) {
      agregarCaja(grupo, puertaAncho * 0.86, 0.035, 0.09, 0x91a0a0, [0, 0.34 + linea * 0.32, largoReal / 2 + 0.095]);
    }
    const ventilacion = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.42, 5), material(0x59696d));
    ventilacion.position.set(anchoReal * 0.31, altoMuros + altura * 0.16, -largoReal * 0.18);
    grupo.add(ventilacion);
  }
  return grupo;
}

function crearPoste(altura: number, variante = "") {
  const grupo = new THREE.Group();
  const farol = variante.includes("farol") || variante.includes("luminaria");
  const transformador = variante.includes("transformador");
  const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, altura, 5), material(0x64748b));
  poste.position.y = altura / 2;
  grupo.add(poste);
  if (farol) {
    agregarPuntal(grupo, new THREE.Vector3(0, altura * 0.88, 0), new THREE.Vector3(0.78, altura * 0.9, 0), 0.045, 0x475569, 4);
    const pantalla = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.2, 5), material(0xe5d9a5));
    pantalla.position.set(0.82, altura * 0.88, 0);
    pantalla.rotation.z = Math.PI;
    grupo.add(pantalla);
    return grupo;
  }
  for (const y of [altura * 0.78, altura * 0.9]) {
    agregarCaja(grupo, transformador ? 1.5 : 1.1, 0.07, 0.09, 0x475569, [0, y, 0]);
    for (const lado of [-1, 1]) {
      const aislador = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.2, 5), material(0xdbeafe));
      aislador.position.set(lado * (transformador ? 0.58 : 0.43), y + 0.12, 0);
      grupo.add(aislador);
    }
  }
  if (transformador) {
    agregarCaja(grupo, 0.72, 0.78, 0.54, 0x66767b, [0, altura * 0.67, 0]);
    for (const lado of [-1, 1]) {
      for (let aleta = 0; aleta < 3; aleta += 1) {
        agregarCaja(grupo, 0.08, 0.5, 0.13, 0x849399, [lado * 0.39, altura * 0.67, -0.18 + aleta * 0.18]);
      }
    }
  }
  return grupo;
}

function crearAntena(altura: number, variante = "") {
  const grupo = new THREE.Group();
  if (variante.includes("torre") || variante.includes("celular") || variante.includes("telefonia")) {
    for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]] as const) {
      agregarPuntal(grupo, new THREE.Vector3(x, 0, z), new THREE.Vector3(x * 0.3, altura, z * 0.3), 0.035, 0x64748b, 4);
    }
    for (let nivel = 1; nivel <= 5; nivel += 1) {
      const y = (altura * nivel) / 6;
      agregarCaja(grupo, 0.75 - nivel * 0.045, 0.045, 0.75 - nivel * 0.045, 0x64748b, [0, y, 0]);
      if (nivel < 5) {
        const base = 0.42 - ((nivel - 1) / 5) * 0.3;
        const cima = 0.42 - (nivel / 5) * 0.3;
        for (const lado of [-1, 1]) {
          agregarPuntal(grupo, new THREE.Vector3(lado * base, y, -base), new THREE.Vector3(lado * cima, y + altura / 6, cima), 0.018, 0x77858a, 3);
          agregarPuntal(grupo, new THREE.Vector3(lado * base, y, base), new THREE.Vector3(lado * cima, y + altura / 6, -cima), 0.018, 0x77858a, 3);
        }
      }
    }
    for (const y of [altura * 0.72, altura * 0.86, altura * 0.97]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.22), material(0xdbe3e5));
      panel.position.set(0.55, y, 0);
      grupo.add(panel);
      agregarPuntal(grupo, new THREE.Vector3(0.3, y - 0.15, 0), new THREE.Vector3(0.55, y, 0), 0.018, 0x64748b, 4);
    }
    return grupo;
  }
  const mastil = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, altura, 5), material(0x64748b));
  mastil.position.y = altura / 2;
  grupo.add(mastil);
  const plato = new THREE.Mesh(new THREE.SphereGeometry(0.52, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), material(0xe2e8f0));
  plato.scale.set(1, 0.28, 1);
  plato.position.set(0, altura * 0.82, 0);
  grupo.add(plato);
  const brazo = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 4), material(0x475569));
  brazo.rotation.z = Math.PI / 2;
  brazo.position.set(0, altura * 0.82, 0);
  grupo.add(brazo);
  return grupo;
}

function crearVehiculo(ancho: number, largo: number, altura: number, variante: string) {
  const grupo = new THREE.Group();
  const camion = variante.includes("camion");
  const largoReal = Math.max(2.4, Math.max(ancho, largo));
  const anchoReal = Math.max(1.2, Math.min(ancho, largo));
  const carroceria = new THREE.Mesh(
    new THREE.BoxGeometry(anchoReal, Math.max(0.65, altura * 0.48), largoReal),
    material(camion ? 0xb7793f : 0x2d7195)
  );
  carroceria.position.y = altura * 0.38;
  grupo.add(carroceria);
  const cabina = new THREE.Mesh(
    new THREE.BoxGeometry(anchoReal * 0.76, altura * (camion ? 0.46 : 0.38), largoReal * (camion ? 0.35 : 0.48)),
    material(camion ? 0x83b8c8 : 0x90c4d2, 0.45)
  );
  cabina.position.set(0, altura * 0.78, -largoReal * 0.2);
  grupo.add(cabina);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const rueda = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 6), material(0x293239));
      rueda.rotation.z = Math.PI / 2;
      rueda.position.set(x * (anchoReal * 0.48), 0.28, z * largoReal * 0.34);
      grupo.add(rueda);
    }
  }
  return grupo;
}

function crearRocas(ancho: number, largo: number, altura: number, semilla = 0) {
  const grupo = new THREE.Group();
  const piedras = [
    [-0.28, 0, 0.02, 0.38],
    [0.22, 0, 0.12, 0.48],
    [0.02, 0, -0.23, 0.34],
  ] as const;
  piedras.forEach(([x, y, z, escala], indice) => {
    const piedra = new THREE.Mesh(
      new THREE.IcosahedronGeometry(escala, 0),
      material(indice % 2 ? 0x7c8580 : 0x929993)
    );
    piedra.scale.set(ancho * (0.58 + (semilla % 3) * 0.08), Math.max(0.5, altura) * 0.52, largo * (0.58 + (semilla % 2) * 0.12));
    piedra.position.set(x * ancho, y + Math.max(0.25, altura * 0.28), z * largo);
    piedra.rotation.set(0.1 * indice, 0.7 * indice, 0.25 * indice);
    grupo.add(piedra);
  });
  return grupo;
}

function crearObstaculo(tipo: string, ancho: number, largo: number, altura: number, id = "") {
  const nombre = normalizar(tipo);
  const semilla = Array.from(id).reduce((valor, letra) => (valor + letra.charCodeAt(0)) % 97, 0);
  if (nombre.includes("arbol") || nombre.includes("vegetacion") || nombre.includes("pino") || nombre.includes("palmera")) {
    return crearArbol(ancho, altura, nombre, semilla);
  }
  if (nombre.includes("cisterna")) return crearCisternaHorizontal(ancho, largo, altura);
  if (nombre.includes("tanque") || nombre.includes("tinaco")) return crearTanque(ancho, largo, altura, nombre);
  if (nombre.includes("poste") || nombre.includes("transformador") || nombre.includes("farol") || nombre.includes("luminaria")) {
    return crearPoste(altura, nombre);
  }
  if (nombre.includes("antena") || nombre.includes("parabolica") || nombre.includes("torre") || nombre.includes("telefonia")) {
    return crearAntena(altura, nombre);
  }
  if (nombre.includes("vehiculo") || nombre.includes("auto") || nombre.includes("camion")) {
    return crearVehiculo(ancho, largo, altura, nombre);
  }
  if (nombre.includes("edificio") || nombre.includes("bodega") || nombre.includes("casa") || nombre.includes("almacen")) {
    return crearEdificio(ancho, largo, altura, nombre, semilla);
  }
  return crearRocas(ancho, largo, altura, semilla);
}

function liberarGrupo(grupo: THREE.Group) {
  for (const objeto of [...grupo.children]) {
    grupo.remove(objeto);
    objeto.traverse((hijo) => {
      if (hijo instanceof THREE.Mesh) {
        hijo.geometry.dispose();
        const materiales = Array.isArray(hijo.material) ? hijo.material : [hijo.material];
        materiales.forEach((mat) => mat.dispose());
      }
    });
  }
}

class ModelosEscenarioLayer implements CustomLayerInterface {
  readonly id = ID_CAPA_MODELOS;
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly modelos = new THREE.Group();
  private renderer: THREE.WebGLRenderer | null = null;
  private map: MapLibreMap | null = null;
  private opciones: Opcion | null = null;
  private transformacionLocal = new THREE.Matrix4();
  private origen: maplibregl.MercatorCoordinate | null = null;
  private firmaElevacion = "";
  private readonly sombras = new SombrasModelos(this.scene);

  constructor() {
    this.scene.add(this.modelos);
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl as WebGL2RenderingContext,
      antialias: true,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (this.opciones) this.reconstruirModelos(this.opciones);
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, entrada: CustomRenderMethodInput) {
    if (!this.renderer) return;
    sincronizarCamaraMapa(this.camera, entrada, this.transformacionLocal);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    this.renderer.resetState();
  }

  onRemove() {
    this.sombras.liberar();
    liberarGrupo(this.modelos);
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  actualizarSol(estado: EstadoSolar) {
    this.sombras.actualizarSol(estado);
    this.map?.triggerRepaint();
  }

  actualizar(opciones: Opcion) {
    this.opciones = opciones;
    if (this.map && this.renderer) this.reconstruirModelos(opciones);
  }

  ajustarTerreno() {
    if (!this.opciones || !this.map) return;
    const { mapa } = this.opciones;
    const alturas = mapa.predio.flat(1).map(([x, y]) => {
      const geo = localAGeografico(x, y, mapa);
      return this.map!.queryTerrainElevation([geo.longitud, geo.latitud]);
    });
    if (!alturas.length || alturas.some(altura => altura == null)) return;
    const firma = alturas.map(altura => altura!.toFixed(2)).join(",");
    if (firma === this.firmaElevacion) return;
    this.firmaElevacion = firma;
    this.reconstruirModelos(this.opciones);
  }

  private ponerEnMapa(objeto: THREE.Object3D, longitud: number, latitud: number, elevacion = 0) {
    if (!this.origen) return;
    const terreno = this.map?.queryTerrainElevation([longitud, latitud]) ?? 0;
    const coordenada = maplibregl.MercatorCoordinate.fromLngLat(
      { lng: longitud, lat: latitud },
      terreno + elevacion
    );
    const ubicacion = new THREE.Group();
    const metro = this.origen.meterInMercatorCoordinateUnits();
    ubicacion.position.set(
      (coordenada.x - this.origen.x) / metro,
      (coordenada.z - this.origen.z) / metro,
      (coordenada.y - this.origen.y) / metro
    );
    ubicacion.add(objeto);
    this.modelos.add(ubicacion);
  }

  private reconstruirModelos(opciones: Opcion) {
    liberarGrupo(this.modelos);
    const { mapa, paneles, catalogo, mostrarObstaculos, mostrarPaneles } = opciones;
    const alturaOrigen = this.map?.queryTerrainElevation([mapa.sitio.lon0, mapa.sitio.lat0]) ?? 0;
    this.origen = maplibregl.MercatorCoordinate.fromLngLat([mapa.sitio.lon0, mapa.sitio.lat0], alturaOrigen);
    const metro = this.origen.meterInMercatorCoordinateUnits();
    this.transformacionLocal.set(
      metro, 0, 0, this.origen.x,
      0, 0, metro, this.origen.y,
      0, metro, 0, this.origen.z,
      0, 0, 0, 1
    );

    this.agregarSuperficie(mapa, alturaOrigen);
    this.agregarReceptorEntorno(mapa, alturaOrigen);

    if (mostrarObstaculos) {
      for (const zona of mapa.zonas) {
        if (!normalizar(zona.id).includes("bodega")) continue;
        for (const anillo of zona.poligonos_xy) {
          const centro = centroYDimensiones(anillo);
          const geo = localAGeografico(centro.x, centro.y, mapa);
          const bodega = crearEdificio(centro.ancho, centro.largo, 3.2, "bodega");
          this.ponerEnMapa(bodega, geo.longitud, geo.latitud);
        }
      }

      for (const obstaculo of mapa.obstaculos) {
        for (const anillo of obstaculo.poligonos_xy) {
          const centro = centroYDimensiones(anillo);
          const geo = localAGeografico(centro.x, centro.y, mapa);
          const modelo = crearObstaculo(
            obstaculo.tipo,
            centro.ancho,
            centro.largo,
            Math.max(0.7, obstaculo.altura_m),
            obstaculo.id
          );
          this.ponerEnMapa(modelo, geo.longitud, geo.latitud);
        }
      }
    }

    if (mostrarPaneles) {
      const porId = new Map(catalogo.map((modelo) => [modelo.id, modelo]));
      for (const panel of paneles) {
        const modelo = porId.get(panel.m_i);
        if (!modelo) continue;
        const x = mapa.limites_m.x0 + (panel.c_i + 0.5) * mapa.celda_m;
        const y = mapa.limites_m.y0 + (panel.f_i + 0.5) * mapa.celda_m;
        const geo = localAGeografico(x, y, mapa);
        this.ponerEnMapa(crearPanelLowpoly(modelo, panel), geo.longitud, geo.latitud);
      }
    }

    this.sombras.actualizarGeometria(this.modelos);
    this.map?.triggerRepaint();
  }

  private agregarReceptorEntorno(mapa: MapaEscenario, alturaOrigen: number) {
    // Recibir sombras fuera del predio sin reemplazar el color del mapa base.
    const { x0, y0, xmax, ymax } = mapa.limites_m;
    const margen = Math.min(60, Math.max(25, Math.max(xmax - x0, ymax - y0)));
    const paso = Math.max(2, (Math.max(xmax - x0, ymax - y0) + 2 * margen) / 40);
    const posiciones: number[] = [];
    const punto = (x: number, y: number) => {
      const geo = localAGeografico(x, y, mapa);
      const altura = this.map?.queryTerrainElevation([geo.longitud, geo.latitud]) ?? alturaOrigen;
      return [x, altura - alturaOrigen + 0.025, -y];
    };
    for (let x = x0 - margen; x < xmax + margen; x += paso) {
      for (let y = y0 - margen; y < ymax + margen; y += paso) {
        const x1 = Math.min(x + paso, xmax + margen);
        const y1 = Math.min(y + paso, ymax + margen);
        const a = punto(x, y), b = punto(x1, y), c = punto(x, y1), d = punto(x1, y1);
        posiciones.push(...a, ...b, ...c, ...b, ...d, ...c);
      }
    }
    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute("position", new THREE.Float32BufferAttribute(posiciones, 3));
    geometria.computeVertexNormals();
    const receptor = new THREE.Mesh(geometria, new THREE.ShadowMaterial({ opacity: 0.46, side: THREE.DoubleSide, depthWrite: false }));
    receptor.userData.soloReceptor = true;
    this.modelos.add(receptor);
  }

  private agregarSuperficie(mapa: MapaEscenario, alturaOrigen: number) {
    // A triangulated surface follows the DEM; facet colors show its lowpoly topology
    // without inventing slopes when the real site is flat.
    const { x0, y0, xmax, ymax } = mapa.limites_m;
    const paso = Math.max(1, Math.max(xmax - x0, ymax - y0) / 18);
    const vertices: number[] = [];
    const colores: number[] = [];
    const punto = (x: number, y: number) => {
      const geo = localAGeografico(x, y, mapa);
      const altura = this.map?.queryTerrainElevation([geo.longitud, geo.latitud]) ?? alturaOrigen;
      return [x, altura - alturaOrigen + 0.06, -y];
    };
    const dentro = (x: number, y: number, anillo: number[][]) => {
      let interior = false;
      for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
        const [xi, yi] = anillo[i];
        const [xj, yj] = anillo[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) interior = !interior;
      }
      return interior;
    };
    for (let x = x0; x < xmax; x += paso) {
      for (let y = y0; y < ymax; y += paso) {
        const x1 = Math.min(x + paso, xmax);
        const y1 = Math.min(y + paso, ymax);
        if (!mapa.predio.some(anillo => dentro((x + x1) / 2, (y + y1) / 2, anillo))) continue;
        const esquinas = [punto(x, y), punto(x1, y), punto(x, y1), punto(x1, y1)];
        for (const [indice, triangulo] of [[0, [0, 1, 2]], [1, [1, 3, 2]]] as const) {
          const semilla = Math.abs(Math.sin(Math.round(x / paso) * 12.9898 + Math.round(y / paso) * 78.233 + indice * 27.37) * 43758.5453);
          const color = new THREE.Color([0xc1ca9d, 0xb4c18f, 0xcbd1aa, 0xaaba87][Math.floor((semilla % 1) * 4)]);
          for (const esquina of triangulo) {
            vertices.push(...esquinas[esquina]);
            colores.push(color.r, color.g, color.b);
          }
        }
      }
    }
    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometria.setAttribute("color", new THREE.Float32BufferAttribute(colores, 3));
    geometria.computeVertexNormals();
    const superficie = new THREE.Mesh(geometria, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, side: THREE.DoubleSide }));
    this.modelos.add(superficie);
  }
}

function geoJsonEscenario(
  mapa: MapaEscenario,
  mostrarZonas: boolean,
  mostrarCuadricula: boolean
) {
  const features: GeoJSON.Feature[] = [];
  if (mostrarZonas) {
    for (const zona of mapa.zonas) {
      for (const anillo of zona.poligonos_xy) {
        features.push({
          type: "Feature",
          properties: { tipo: "zona", clase: zona.clase, id: zona.id },
          geometry: {
            type: "Polygon",
            coordinates: [cerrarAnillo(anillo).map(([x, y]) => {
              const geo = localAGeografico(x, y, mapa);
              return [geo.longitud, geo.latitud];
            })],
          },
        });
      }
    }
  }

  for (const anillo of mapa.predio) {
    features.push({
      type: "Feature",
      properties: { tipo: "predio" },
      geometry: {
        type: "LineString",
        coordinates: cerrarAnillo(anillo).map(([x, y]) => {
          const geo = localAGeografico(x, y, mapa);
          return [geo.longitud, geo.latitud];
        }),
      },
    });
  }

  if (mostrarCuadricula) {
    const { x0, y0, xmax, ymax } = mapa.limites_m;
    const columnas = Math.round((xmax - x0) / mapa.celda_m);
    const filas = Math.round((ymax - y0) / mapa.celda_m);
    for (let i = 0; i <= columnas; i += 1) {
      const x = x0 + i * mapa.celda_m;
      const a = localAGeografico(x, y0, mapa);
      const b = localAGeografico(x, ymax, mapa);
      features.push({
        type: "Feature",
        properties: { tipo: "cuadricula" },
        geometry: { type: "LineString", coordinates: [[a.longitud, a.latitud], [b.longitud, b.latitud]] },
      });
    }
    for (let i = 0; i <= filas; i += 1) {
      const y = y0 + i * mapa.celda_m;
      const a = localAGeografico(x0, y, mapa);
      const b = localAGeografico(xmax, y, mapa);
      features.push({
        type: "Feature",
        properties: { tipo: "cuadricula" },
        geometry: { type: "LineString", coordinates: [[a.longitud, a.latitud], [b.longitud, b.latitud]] },
      });
    }
  }

  return { type: "FeatureCollection", features } as GeoJSON.FeatureCollection;
}

function VistaPreviaModelos({ catalogo, cerrar }: { catalogo: ModeloPanel[]; cerrar: () => void }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [indiceTipo, setIndiceTipo] = useState(0);
  const tipo = TIPOS_MODELO[indiceTipo];
  const avanzar = (direccion: number) => setIndiceTipo((actual) => (actual + direccion + TIPOS_MODELO.length) % TIPOS_MODELO.length);
  useEffect(() => {
    if (!contenedor.current) return;
    const nodo = contenedor.current;
    const escena = new THREE.Scene();
    escena.background = new THREE.Color(0xf0f5f8);
    const camara = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    nodo.appendChild(renderer.domElement);
    escena.add(new THREE.HemisphereLight(0xf5f8ff, 0x6b7257, 2));
    const luz = new THREE.DirectionalLight(0xffefd8, 3);
    luz.position.set(-4, 7, 5);
    escena.add(luz);
    const modelo = tipo === "Panel solar" && catalogo[0]
      ? crearPanelLowpoly(catalogo[0], { a_i: 1, c_i: 0, f_i: 0, m_i: catalogo[0].id, phi_i: 0, theta_i: 30 })
      : crearObstaculo(tipo, 3, 3, tipo === "Árbol" || tipo === "Pino" ? 5 : tipo === "Edificio" ? 7 : 3, "vista-previa");
    escena.add(modelo);
    const caja = new THREE.Box3().setFromObject(modelo);
    const centro = caja.getCenter(new THREE.Vector3());
    const dimensiones = caja.getSize(new THREE.Vector3());
    const tamano = Math.max(dimensiones.x, dimensiones.y, dimensiones.z);
    camara.position.copy(centro).add(new THREE.Vector3(tamano * 1.1, tamano * 1.8, tamano * 1.6));
    const controles = new OrbitControls(camara, renderer.domElement);
    controles.target.copy(centro);
    controles.enableDamping = false;
    controles.minDistance = tamano * 0.65;
    controles.maxDistance = tamano * 5;
    controles.maxPolarAngle = Math.PI * 0.49;
    const suelo = new THREE.Mesh(new THREE.CircleGeometry(tamano * 2.5, 8), material(0xdce8ee));
    suelo.rotation.x = -Math.PI / 2;
    suelo.position.y = caja.min.y - 0.03;
    escena.add(suelo);
    const dibujar = () => renderer.render(escena, camara);
    controles.addEventListener("change", dibujar);
    const redimensionar = new ResizeObserver(() => {
      const ancho = nodo.clientWidth;
      const alto = nodo.clientHeight;
      renderer.setSize(ancho, alto);
      camara.aspect = ancho / alto;
      camara.updateProjectionMatrix();
      controles.update();
      dibujar();
    });
    redimensionar.observe(nodo);
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") cerrar();
      if (evento.key === "ArrowLeft") { evento.preventDefault(); avanzar(-1); }
      if (evento.key === "ArrowRight") { evento.preventDefault(); avanzar(1); }
    };
    window.addEventListener("keydown", alTecla);
    return () => {
      window.removeEventListener("keydown", alTecla);
      redimensionar.disconnect();
      controles.removeEventListener("change", dibujar);
      controles.dispose();
      liberarGrupo(modelo);
      suelo.geometry.dispose();
      (suelo.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [tipo, catalogo]);
  return (
    <div className="absolute inset-0 z-[600] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Modelos lowpoly">
      <div className="flex items-center justify-between gap-3 border-b border-[#dce7ef] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={() => avanzar(-1)} aria-label="Modelo anterior" title="Modelo anterior (←)" className="rounded-lg p-2 text-[#0D21A1] hover:bg-[#E8EBF4]"><ChevronLeft size={19} /></button>
          <div aria-live="polite" className="min-w-0 text-center">
            <strong className="block truncate text-sm text-slate-900">{tipo}</strong>
            <span className="text-[11px] text-slate-500">{indiceTipo + 1} / {TIPOS_MODELO.length}</span>
          </div>
          <button type="button" onClick={() => avanzar(1)} aria-label="Modelo siguiente" title="Modelo siguiente (→)" className="rounded-lg p-2 text-[#0D21A1] hover:bg-[#E8EBF4]"><ChevronRight size={19} /></button>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-slate-500 sm:inline">Arrastra para girar · ← → cambiar modelo</span>
          <button type="button" onClick={cerrar} className="rounded-lg border border-[#D8DCE2] px-3 py-2 text-xs font-semibold text-[#011638] hover:bg-[#EEF0F2]">Cerrar</button>
        </div>
      </div>
      <div ref={contenedor} className="min-h-0 flex-1" />
    </div>
  );
}

export const MapaUrbano3D: React.FC<MapaUrbano3DProps> = ({
  mapa,
  panelesActivos,
  catalogo,
  mostrarZonas,
  mostrarObstaculos,
  mostrarPaneles,
  mostrarCuadricula,
}) => {
  const contenedorRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<MapLibreMap | null>(null);
  const capaModelosRef = useRef<ModelosEscenarioLayer | null>(null);
  const marcadorRef = useRef<maplibregl.Marker | null>(null);
  const [mapaListo, setMapaListo] = useState(false);
  const [errorMapa, setErrorMapa] = useState<string | null>(null);
  const [verModelos, setVerModelos] = useState(false);
  const [opacidadNoche, setOpacidadNoche] = useState(0);
  const sincronizarSol = useCallback((estado: EstadoSolar) => {
    capaModelosRef.current?.actualizarSol(estado);
    setOpacidadNoche(estado.noche);
  }, []);

  useEffect(() => {
    if (!contenedorRef.current) return;
    let cancelado = false;
    let mapaLibre: MapLibreMap;
    try {
      maplibregl.setWorkerUrl(maplibreWorkerUrl);
      mapaLibre = new maplibregl.Map({
        container: contenedorRef.current,
        style: URL_ESTILO,
        center: [mapa.sitio.longitud, mapa.sitio.latitud],
        zoom: 20.5,
        pitch: 54,
        bearing: -18,
        maxPitch: 72,
        minZoom: 5,
        maxZoom: 23,
        canvasContextAttributes: { antialias: true },
        cooperativeGestures: true,
      });
    } catch {
      setErrorMapa("No se pudo iniciar el mapa 3D en este navegador.");
      return;
    }

    mapaRef.current = mapaLibre;
    setErrorMapa(null);
    const navegacion = new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true });
    mapaLibre.addControl(navegacion, "top-right");

    const alCargar = () => {
      if (cancelado) return;
      mapaLibre.addSource("edificios-openfreemap", { type: "vector", url: URL_VECTOR });
      mapaLibre.addSource("terreno-dem", {
        type: "raster-dem",
        url: URL_TERRENO,
      });
      mapaLibre.setTerrain({ source: "terreno-dem", exaggeration: 1 });

      const capas = mapaLibre.getStyle().layers;
      const primeraEtiqueta = capas.find((capa) => capa.type === "symbol" && Boolean(capa.layout?.["text-field"]))?.id;
      mapaLibre.addLayer(
        {
          id: "edificios-3d",
          source: "edificios-openfreemap",
          "source-layer": "building",
          type: "fill-extrusion",
          minzoom: 14.5,
          filter: ["!=", ["get", "hide_3d"], true],
          paint: {
            "fill-extrusion-color": [
              "interpolate",
              ["linear"],
              ["get", "render_height"],
              0, "#e5e0d8",
              8, "#d2c6b6",
              24, "#bca992",
              60, "#9f8f7e",
            ],
            "fill-extrusion-height": [
              "interpolate",
              ["linear"],
              ["zoom"],
              14.5, 0,
              15.5, ["coalesce", ["get", "render_height"], 6],
            ],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.96,
            "fill-extrusion-vertical-gradient": true,
          },
        },
        primeraEtiqueta
      );

      const indiceSimbolo = mapaLibre.getStyle().layers.findIndex((capa) => capa.type === "symbol");
      const antesDeEtiqueta = indiceSimbolo >= 0 ? mapaLibre.getStyle().layers[indiceSimbolo].id : undefined;
      mapaLibre.addLayer(
        {
          id: "sombreado-relieve",
          type: "hillshade",
          source: "terreno-dem",
          paint: {
            "hillshade-exaggeration": 0.35,
            "hillshade-shadow-color": "#54656a",
            "hillshade-highlight-color": "#fff7dd",
          },
        },
        antesDeEtiqueta
      );

      mapaLibre.addSource("geometria-escenario", {
        type: "geojson",
        data: geoJsonEscenario(mapa, mostrarZonas, mostrarCuadricula),
      });
      mapaLibre.addLayer({
        id: "zonas-escenario",
        type: "fill",
        source: "geometria-escenario",
        filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "tipo"], "zona"]],
        paint: {
          "fill-color": [
            "match",
            ["get", "clase"],
            "prohibida", "#011638",
            "condicionada", "#EEC643",
            "#0D21A1",
          ],
          "fill-opacity": 0.24,
        },
      }, antesDeEtiqueta);
      mapaLibre.addLayer({
        id: "limites-escenario",
        type: "line",
        source: "geometria-escenario",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": ["match", ["get", "tipo"], "predio", "#011638", "#ffffff"],
          "line-width": ["match", ["get", "tipo"], "predio", 2.8, 1.15],
          "line-opacity": 0.85,
        },
      }, antesDeEtiqueta);
      const capaModelos = new ModelosEscenarioLayer();
      capaModelosRef.current = capaModelos;
      mapaLibre.addLayer(capaModelos, antesDeEtiqueta);
      capaModelos.actualizar({
        mapa,
        paneles: panelesActivos,
        catalogo,
        mostrarObstaculos,
        mostrarPaneles,
      });

      const ajustarModelosAlTerreno = () => {
        if (cancelado || capaModelosRef.current !== capaModelos) return;
        capaModelos.ajustarTerreno();
      };
      mapaLibre.on("idle", ajustarModelosAlTerreno);
      mapaLibre.on("sourcedata", ajustarModelosAlTerreno);

      const marcador = new maplibregl.Marker({ color: "#011638", scale: 0.82 })
        .setLngLat([mapa.sitio.longitud, mapa.sitio.latitud])
        .setPopup(new maplibregl.Popup({ offset: 18 }).setText(mapa.sitio.nombre || mapa.escenario_id))
        .addTo(mapaLibre);
      marcadorRef.current = marcador;
      setMapaListo(true);
      mapaLibre.resize();
      const limites = new maplibregl.LngLatBounds();
      mapa.predio.flat(1).forEach(([x, y]) => {
        const geo = localAGeografico(x, y, mapa);
        limites.extend([geo.longitud, geo.latitud]);
      });
      if (!limites.isEmpty()) mapaLibre.fitBounds(limites, { padding: 140, maxZoom: 21.8, pitch: 58, bearing: -22, duration: 0 });
    };

    const alError = (evento: maplibregl.ErrorEvent) => {
      const mensaje = evento.error?.message ?? "";
      if (!mapaListo && (mensaje.includes("style") || mensaje.includes("Style"))) {
        setErrorMapa("No se pudo cargar el mapa vectorial. Revisa la conexión a internet.");
      }
    };

    mapaLibre.once("load", alCargar);
    mapaLibre.on("error", alError);
    return () => {
      cancelado = true;
      setMapaListo(false);
      marcadorRef.current?.remove();
      marcadorRef.current = null;
      capaModelosRef.current = null;
      mapaLibre.remove();
      mapaRef.current = null;
    };
  }, [mapa.escenario_id, mapa.sitio.longitud, mapa.sitio.latitud]);

  useEffect(() => {
    const mapaLibre = mapaRef.current;
    if (!mapaLibre || !mapaListo) return;
    const fuente = mapaLibre.getSource("geometria-escenario") as maplibregl.GeoJSONSource | undefined;
    fuente?.setData(
      geoJsonEscenario(mapa, mostrarZonas, mostrarCuadricula)
    );
    capaModelosRef.current?.actualizar({
      mapa,
      paneles: panelesActivos,
      catalogo,
      mostrarObstaculos,
      mostrarPaneles,
    });
  }, [
    mapa,
    mapaListo,
    panelesActivos,
    catalogo,
    mostrarZonas,
    mostrarObstaculos,
    mostrarPaneles,
    mostrarCuadricula,
  ]);

  const verCiudad = () => {
    mapaRef.current?.flyTo({
      center: [mapa.sitio.longitud, mapa.sitio.latitud],
      zoom: 16.2,
      pitch: 52,
      bearing: -18,
      duration: 1.1,
    });
  };

  const enfocarSitio = () => {
    const puntos = mapa.predio.flat(1).map(([x, y]) => localAGeografico(x, y, mapa));
    if (!puntos.length) return;
    const limites = new maplibregl.LngLatBounds();
    puntos.forEach(p => limites.extend([p.longitud, p.latitud]));
    mapaRef.current?.fitBounds(limites, { padding: 110, maxZoom: 22, pitch: 58, bearing: -22, duration: 900 });
  };

  return (
    <div className="absolute inset-0 overflow-hidden bg-slate-200">
      <div
        ref={contenedorRef}
        className="absolute inset-0"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 0 }}
        aria-label="Mapa urbano 3D con relieve del terreno y edificios extruidos"
      />
      <div className="absolute right-14 top-3 z-10 flex flex-col gap-1 rounded-xl border border-white/70 bg-white/95 p-1.5 shadow-xl backdrop-blur">
        <span className="px-2 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Navegación 3D</span>
        <button type="button" onClick={() => setVerModelos(true)} title="Inspeccionar modelos lowpoly" aria-label="Inspeccionar modelos lowpoly" className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100">
          <Box size={16} /><span>Modelos</span>
        </button>
        <button
          type="button"
          onClick={verCiudad}
          title="Alejar a la vista de la ciudad" aria-label="Ver ciudad"
          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100"
        >
          <Building2 size={16} /><span>Ciudad</span>
        </button>
        <button
          type="button"
          onClick={enfocarSitio}
          title="Centrar el terreno y sus objetos" aria-label="Centrar terreno"
          className="flex items-center gap-2 rounded-lg bg-[#0D21A1] px-2.5 py-2 text-xs font-bold text-white transition hover:bg-[#011638]"
        >
          <Crosshair size={16} /><span>Centrar</span>
        </button>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2] bg-[#011638]" style={{ opacity: opacidadNoche }} />
      {mapaListo && mapaRef.current && <SombrasShadeMap map={mapaRef.current} escenario={mapa} onEstadoSolar={sincronizarSol} />}
      {verModelos && <VistaPreviaModelos catalogo={catalogo} cerrar={() => setVerModelos(false)} />}
      {errorMapa && (
        <div className="absolute bottom-3 left-3 max-w-sm rounded-lg border border-amber-200 bg-white/95 px-3 py-2 text-xs font-semibold text-amber-950 shadow-lg">
          {errorMapa}
        </div>
      )}
    </div>
  );
};
