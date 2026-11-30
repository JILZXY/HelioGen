import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import type { ConfiguracionPareto } from "../types";
import { GraficaInteractiva } from "./GraficaInteractiva";

interface GraficaParetoProps {
  frente: ConfiguracionPareto[];
  indiceSeleccionado: number;
  onSeleccionar: (indice: number) => void;
}

const PALETA = {
  amarillo: "#EEC643",
  electrico: "#0D21A1",
  tinta: "#141414",
  navy: "#011638",
  gris: "#EEF0F2",
};

const MESES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const fmt = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });

function colorPorArea(area: number, minA: number, maxA: number): string {
  const t = (area - minA) / Math.max(1e-6, maxA - minA);
  if (t < 0.33) return PALETA.amarillo;
  if (t < 0.66) return PALETA.electrico;
  return PALETA.navy;
}

export const GraficaPareto: React.FC<GraficaParetoProps> = ({
  frente,
  indiceSeleccionado,
  onSeleccionar,
}) => {
  const areas = frente.map((sol) => sol.A);
  const minA = Math.min(...areas);
  const maxA = Math.max(...areas);

  const option = useMemo<EChartsOption>(() => {
    const datos = frente.map((sol, indice) => ({
      value: [sol.C, sol.E, sol.A, indice, sol.N, sol.R_peor, sol.mes_peor],
      itemStyle: {
        color: colorPorArea(sol.A, minA, maxA),
        borderColor: indice === indiceSeleccionado ? PALETA.tinta : "#FFFFFF",
        borderWidth: indice === indiceSeleccionado ? 3 : 1.5,
        shadowBlur: indice === indiceSeleccionado ? 10 : 0,
        shadowColor: "rgba(13, 33, 161, 0.28)",
      },
    }));

    return {
      animationDuration: 450,
      animationDurationUpdate: 350,
      animationEasingUpdate: "cubicOut",
      grid: { left: 70, right: 18, top: 48, bottom: 77 },
      toolbox: {
        show: true,
        right: 4,
        top: 0,
        itemSize: 15,
        iconStyle: { borderColor: PALETA.navy },
        emphasis: { iconStyle: { borderColor: PALETA.electrico } },
        feature: {
          dataZoom: { yAxisIndex: "none", title: { zoom: "Acercar", back: "Restablecer zoom" } },
          restore: { title: "Restablecer" },
          saveAsImage: { title: "Descargar gráfica", name: "frente-de-pareto" },
        },
      },
      tooltip: {
        trigger: "item",
        confine: true,
        backgroundColor: "#FFFFFF",
        borderColor: "#D8DCE2",
        textStyle: { color: PALETA.tinta, fontFamily: "Montserrat", fontSize: 12 },
        formatter: (raw) => {
          const params = Array.isArray(raw) ? raw[0] : raw;
          const value = (params as { value?: number[] }).value ?? [];
          const indice = Number(value[3] ?? 0);
          const mes = MESES[Number(value[6])] ?? "";
          return [
            '<div style="font-weight:700;margin-bottom:6px;color:#011638">Configuración #',
            String(indice + 1),
            '</div><div>Paneles: <b>',
            String(value[4]),
            '</b></div><div>Costo: <b>$',
            fmt.format(Number(value[0])),
            ' MXN</b></div><div>Producción: <b>',
            fmt.format(Number(value[1])),
            ' kWh/año</b></div><div>Área: <b>',
            Number(value[2]).toFixed(2),
            ' m²</b></div><div>Cobertura mínima: <b>',
            Number(value[5]).toFixed(3),
            " · ",
            mes,
            "</b></div>",
          ].join("");
        },
      },
      xAxis: {
        type: "value",
        name: "Costo total C(X) · MXN",
        nameLocation: "middle",
        nameGap: 34,
        nameTextStyle: { color: PALETA.tinta, fontWeight: 600, fontSize: 12 },
        axisLabel: { color: "#596271", formatter: (v: number) => "$" + fmt.format(v) },
        axisLine: { lineStyle: { color: "#AEB5C0" } },
        splitLine: { lineStyle: { color: "#E4E7EC", type: "dashed" } },
      },
      yAxis: {
        type: "value",
        name: "Producción anual E(X) · kWh/año",
        nameLocation: "middle",
        nameGap: 52,
        nameTextStyle: { color: PALETA.tinta, fontWeight: 600, fontSize: 12 },
        axisLabel: { color: "#596271", formatter: (v: number) => fmt.format(v) },
        axisLine: { show: true, lineStyle: { color: "#AEB5C0" } },
        splitLine: { lineStyle: { color: "#E4E7EC", type: "dashed" } },
      },
      dataZoom: [
        { type: "inside", xAxisIndex: 0, yAxisIndex: 0, filterMode: "none" },
        {
          type: "slider",
          xAxisIndex: 0,
          height: 12,
          bottom: 20,
          borderColor: "transparent",
          backgroundColor: "#EEF0F2",
          fillerColor: "rgba(13, 33, 161, 0.14)",
          handleStyle: { color: PALETA.electrico, borderColor: PALETA.electrico },
          moveHandleStyle: { color: PALETA.navy },
          selectedDataBackground: {
            lineStyle: { color: PALETA.electrico },
            areaStyle: { color: "rgba(13, 33, 161, 0.1)" },
          },
        },
      ],
      series: [
        {
          type: "scatter",
          data: datos,
          encode: { x: 0, y: 1, tooltip: [0, 1, 2, 3, 4, 5, 6] },
          symbolSize: (value: number[]) => {
            const t = (value[2] - minA) / Math.max(1e-6, maxA - minA);
            return 12 + t * 12;
          },
          emphasis: {
            scale: 1.25,
            focus: "series",
            itemStyle: { borderColor: PALETA.amarillo, borderWidth: 3, shadowBlur: 14 },
          },
        },
      ],
    };
  }, [frente, indiceSeleccionado, minA, maxA]);

  if (frente.length === 0) return null;

  return (
    <div className="h-full space-y-3">
      <div>
        <h3 className="text-lg font-bold text-[#141414]">Costo y producción anual</h3>
        <p className="mt-1 text-sm text-slate-600">Cada punto es una alternativa; tamaño y tono indican el área. Desplaza para acercar.</p>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-600" aria-label="Área ocupada por alternativa">
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#EEC643]" />Área menor</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#0D21A1]" />Área media</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#011638]" />Área mayor</span>
      </div>
      <GraficaInteractiva
        className="h-[370px] w-full"
        option={option}
        etiqueta="Gráfica interactiva del frente de Pareto, costo frente a producción y área"
        onPointClick={onSeleccionar}
      />
    </div>
  );
};
