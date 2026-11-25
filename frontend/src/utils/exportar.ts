import type { ConfiguracionPareto, Ejecucion } from "../types";

function descargarArchivo(nombre: string, contenido: string, tipoMime: string): void {
  const blob = new Blob([contenido], { type: tipoMime });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(url);
}

function escaparCsv(valor: string | number | boolean | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  const texto = String(valor);
  if (texto.includes(",") || texto.includes('"') || texto.includes("\n")) {
    return `"${texto.replace(/"/g, '""')}"`;
  }
  return texto;
}

export function exportarFrenteCSV(ejecucion: Ejecucion, versionDatos: string): string {
  const fechaExportacion = new Date().toISOString();
  const encabezados = [
    "escenario_id",
    "ejecucion_id",
    "indice",
    "N",
    "C_MXN",
    "E_kWh_anio",
    "A_m2",
    "R_peor",
    "mes_peor",
    "L_sh_pct",
    "C_por_E_MXN_kWh",
    "A_por_E_m2_kWh",
    "factible",
    "fuente_datos",
    "fecha_exportacion",
  ];

  const filas = ejecucion.frente_pareto.map((sol, idx) =>
    [
      ejecucion.escenario_id,
      ejecucion.id,
      idx + 1,
      sol.N,
      sol.C.toFixed(2),
      sol.E.toFixed(3),
      sol.A.toFixed(3),
      sol.R_peor.toFixed(4),
      sol.mes_peor,
      sol.L_sh !== null ? sol.L_sh.toFixed(3) : "",
      sol.C_por_E !== null ? sol.C_por_E.toFixed(4) : "",
      sol.A_por_E !== null ? sol.A_por_E.toFixed(6) : "",
      sol.factible,
      versionDatos,
      fechaExportacion,
    ]
      .map(escaparCsv)
      .join(",")
  );

  const csv = "\uFEFF" + [encabezados.join(","), ...filas].join("\n") + "\n";
  const nombre = `heliogen_${ejecucion.escenario_id}_${ejecucion.id}_frente.csv`;
  descargarArchivo(nombre, csv, "text/csv;charset=utf-8");
  return nombre;
}

export function exportarConfiguracionJSON(
  ejecucion: Ejecucion,
  configuracion: ConfiguracionPareto,
  indice: number,
  versionDatos: string
): string {
  const reporte = {
    fuente: versionDatos,
    fecha_exportacion: new Date().toISOString(),
    escenario_id: ejecucion.escenario_id,
    ejecucion_id: ejecucion.id,
    modo: ejecucion.modo,
    fecha_ejecucion: ejecucion.fecha_fin ?? ejecucion.fecha_creacion,
    parametros_nsga2: ejecucion.parametros_usados ?? null,
    metricas_ejecucion: ejecucion.metricas,
    indice_en_frente: indice + 1,
    configuracion,
  };

  const nombre = `heliogen_${ejecucion.escenario_id}_${ejecucion.id}_config_${indice + 1}.json`;
  descargarArchivo(nombre, JSON.stringify(reporte, null, 2) + "\n", "application/json;charset=utf-8");
  return nombre;
}
