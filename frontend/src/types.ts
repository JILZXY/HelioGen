export type SeccionNavegacion = "escenario" | "catalogo" | "ejecutar" | "resultados";

export interface EstadoApi {
  en_linea: boolean;
  version_datos: string;
  fecha_ultima_descarga: string | null;
  parametros_nsga2?: {
    poblacion: number;
    generaciones_max: number;
    torneo: number;
    cruce: number;
    mutacion_gen: number;
    mutacion_activacion: number;
    convergencia_generaciones: number;
  };
}

export interface ModeloPanel {
  id: string;
  fabricante: string;
  modelo: string;
  P_STC_W: number;
  largo_mm: number;
  ancho_mm: number;
  eficiencia: number;
  coef_temp_Pmax_pct_C: number;
  NOCT_C: number;
  precio_ref_MXN: number;
  fuente: string;
  fecha: string;
}

export interface EscenarioMeta {
  id: string;
  nombre?: string;
  sitio_id: string | null;
  anio: number | null;
  N_max?: number | null;
  celda_m: number;
  eta_fija: number;
  separacion_filas_m: number;
  pasillo_m: number;
  moneda: string;
  fecha_base: string;
}

export interface Sitio {
  id: string;
  nombre: string;
  latitud: number | null;
  longitud: number | null;
  lat0: number | null;
  lon0: number | null;
  zona_horaria: string;
  albedo: number | null;
  fuente: string;
  fecha: string;
}

export interface ZonaTerreno {
  id: string;
  sitio_id?: string;
  poligono_latlon?: number[][];
  poligono_local?: number[][];
  clase: "permitida" | "condicionada" | "prohibida";
  tarifa_preparacion_MXN_m2: number | null;
  fuente: string;
  fecha: string;
}

export interface Obstaculo {
  id: string;
  sitio_id?: string;
  poligono_latlon?: number[][];
  poligono_local?: number[][];
  altura_m: number;
  tipo: string;
  protegido: boolean;
  clase?: "prohibida" | "permitida" | "condicionada";
  cargo_MXN?: number;
  fuente: string;
  fecha: string;
}

export interface PerfilDemanda {
  id: string;
  sitio_id?: string;
  D_dia_kWh_dia: number | null;
  fuente: string;
  fecha: string;
}

export interface ReglaCosto {
  id: string;
  concepto: string;
  tarifa_MXN: number | null;
  unidad: string;
  calidad: "medido" | "estimado";
  fuente: string;
  fecha: string;
}

export interface Escenario {
  escenario: EscenarioMeta;
  sitio: Sitio | null;
  zona_terreno: ZonaTerreno[];
  obstaculo: Obstaculo[];
  perfil_demanda: PerfilDemanda | null;
  regla_costo: ReglaCosto[];
  serie_meteorologica?: Record<string, unknown> | null;
  tiene_serie?: boolean;
  fecha_descarga_serie?: string | null;
  tiene_mapa_guardado?: boolean;
  fecha_descarga_mapa?: string | null;
  nota?: string;
  generacion_ia?: {
    proveedor: string;
    modelo: string;
    fecha: string;
    supuestos: string[];
    advertencias: string[];
  };
}

export interface UbicacionCandidata {
  place_id: string;
  nombre: string;
  direccion: string;
  latitud: number;
  longitud: number;
  categoria: string;
  tipo: string;
  pais: string;
  codigo_pais: string;
  poligono_latlon: number[][] | null;
}

export interface SolicitudGenerarEscenarioIA {
  place_id: string;
  tipo_sitio: string;
  anio: number;
  largo_m: number;
  ancho_m: number;
  demanda_diaria_kwh_dia: number | null;
}

export interface RespuestaGenerarEscenarioIA {
  escenario: Escenario;
  advertencias: string[];
  modelo: string;
}

export interface MapaZona {
  id: string;
  clase: "permitida" | "condicionada" | "prohibida";
  tarifa_preparacion_MXN_m2: number | null;
  poligonos_xy: number[][][];
}

export interface MapaObstaculo {
  id: string;
  tipo: string;
  altura_m: number;
  protegido: boolean;
  cargo_MXN: number;
  poligonos_xy: number[][][];
}

export interface CeldaMapa {
  columna: number;
  fila: number;
  x: number;
  y: number;
  clase: string;
}

export interface TeselaMapaLocal {
  z: number;
  x: number;
  y: number;
  x_min: number;
  y_min: number;
  x_max: number;
  y_max: number;
  url: string;
}

export interface MapaGuardado {
  disponible: boolean;
  fuente?: string;
  fecha_descarga?: string;
  zooms?: number[];
  total_teselas?: number;
  teselas_por_zoom?: Record<string, TeselaMapaLocal[]>;
}

export interface MapaEscenario {
  escenario_id: string;
  sitio: {
    id: string;
    nombre: string;
    latitud: number;
    longitud: number;
    lat0: number;
    lon0: number;
    zona_horaria?: string;
  };
  celda_m: number;
  n_columnas: number;
  n_filas: number;
  limites_m: {
    x0: number;
    y0: number;
    xmax: number;
    ymax: number;
  };
  area_permitida_m2: number;
  N_max: number;
  predio: number[][][];
  zonas: MapaZona[];
  obstaculos: MapaObstaculo[];
  total_celdas_candidatas: number;
  celdas_candidatas?: CeldaMapa[];
  mapa_guardado?: MapaGuardado;
}

export interface PanelActivo {
  a_i: number;
  c_i: number;
  f_i: number;
  phi_i: number;
  theta_i: number;
  m_i: string;
}

export interface ConfiguracionPareto {
  N: number;
  C: number;
  E: number;
  A: number;
  E0: number;
  L_sh: number | null;
  R_peor: number;
  mes_peor: number;
  R_m: Record<string, number>;
  E_m: Record<string, number>;
  D_m: Record<string, number>;
  C_por_E: number | null;
  A_por_E: number | null;
  area_huellas_m2: number;
  desglose_costo: {
    modulos: number;
    soportes: number;
    montaje: number;
    terreno: number;
    fijo: number;
  };
  factible: boolean;
  paneles_activos: PanelActivo[];
}

export interface RegistroGeneracion {
  generacion: number;
  n_factibles: number;
  proporcion_factibles: number;
  tamano_frente: number;
  mejores_objetivos: { C_min: number; E_max: number; A_min: number } | null;
  promedio_objetivos?: { C_prom: number; E_prom: number; A_prom: number } | null;
  tiempo_acumulado_s?: number;
}

export interface Ejecucion {
  id: string;
  escenario_id: string;
  modo: string;
  estado: "pendiente" | "ejecutando" | "completado" | "error";
  fecha_creacion: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  existe_factible?: boolean;
  frente_pareto: ConfiguracionPareto[];
  historial: RegistroGeneracion[];
  N0?: number;
  N_max?: number;
  progreso?: {
    generacion_actual: number;
    generaciones_max: number;
    proporcion_factibles: number;
    n_factibles: number;
    tamano_frente: number;
    porcentaje: number;
  };
  parametros_usados?: Record<string, number>;
  metricas: {
    R_peor_min: number | null;
    R_peor_max: number | null;
    proporcion_factibles_final: number;
    tamano_frente: number;
    tiempo_total_s: number | null;
    evaluaciones_unicas: number | null;
    generaciones_ejecutadas: number | null;
    convergio: boolean | null;
  } | null;
  diagnostico_infactibilidad?: {
    recomendacion: string;
    mes_limitante: number | null;
    R_peor_max_alcanzado?: number;
  } | null;
  error: string | null;
}
