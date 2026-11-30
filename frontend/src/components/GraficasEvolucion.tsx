import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import type { RegistroGeneracion } from "../types";
import { GraficaInteractiva } from "./GraficaInteractiva";

interface GraficasEvolucionProps {
  historial: RegistroGeneracion[];
}

type CampoMetrica = "C_min" | "E_max" | "A_min" | "prop_fact_pct";

interface Metrica {
  campo: CampoMetrica;
  titulo: string;
  unidad: string;
  color: string;
  relleno: string;
  formato: (valor: number) => string;
  tipoLinea?: "solid" | "dashed";
}

const PALETA = {
  yellow: "#EEC643",
  electric: "#0D21A1",
  ink: "#141414",
  navy: "#011638",
  grayLine: "#7E8999",
};

const compactar = new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 });
const metricas: Metrica[] = [
  { campo: "C_min", titulo: "Menor costo", unidad: "MXN", color: PALETA.electric, relleno: "rgba(13,33,161,.12)", formato: (v) => "$" + compactar.format(v) },
  { campo: "E_max", titulo: "Mayor producción", unidad: "kWh/año", color: PALETA.yellow, relleno: "rgba(238,198,67,.24)", formato: (v) => compactar.format(v) + " kWh" },
  { campo: "A_min", titulo: "Menor área", unidad: "m²", color: PALETA.navy, relleno: "rgba(1,22,56,.10)", formato: (v) => v.toFixed(1) + " m²" },
  { campo: "prop_fact_pct", titulo: "Individuos factibles", unidad: "%", color: PALETA.grayLine, relleno: "rgba(126,137,153,.16)", formato: (v) => v.toFixed(0) + "%", tipoLinea: "dashed" },
];

export const GraficasEvolucion: React.FC<GraficasEvolucionProps> = ({ historial }) => {
  const datos = useMemo(() => historial.map((h) => ({
    generacion: h.generacion,
    C_min: h.mejores_objetivos ? Number(h.mejores_objetivos.C_min.toFixed(2)) : null,
    E_max: h.mejores_objetivos ? Number(h.mejores_objetivos.E_max.toFixed(2)) : null,
    A_min: h.mejores_objetivos ? Number(h.mejores_objetivos.A_min.toFixed(2)) : null,
    prop_fact_pct: Number((h.proporcion_factibles * 100).toFixed(1)),
  })), [historial]);

  if (historial.length === 0) return null;

  return (
    <section className="space-y-4 rounded-2xl border border-[#D8DCE2] bg-white p-5 shadow-sm sm:p-6">
      <div>
        <h3 className="text-lg font-bold text-[#141414]">Evolución por generación</h3>
        <p className="mt-1 text-sm text-slate-600">Pasa el cursor para inspeccionar valores; arrastra el rango inferior para explorar generaciones.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {metricas.map((metrica) => {
          const serie = datos
            .filter((dato) => dato[metrica.campo] !== null)
            .map((dato) => [dato.generacion, dato[metrica.campo] as number]);
          const ultimo = serie[serie.length - 1];
          const option: EChartsOption = {
            animationDuration: 500,
            animationDurationUpdate: 350,
            grid: { left: 54, right: 14, top: 24, bottom: 54 },
            toolbox: {
              show: true,
              right: 0,
              top: -4,
              itemSize: 13,
              iconStyle: { borderColor: PALETA.navy },
              emphasis: { iconStyle: { borderColor: PALETA.electric } },
              feature: {
                dataZoom: { yAxisIndex: "none", title: { zoom: "Acercar", back: "Restablecer zoom" } },
                restore: { title: "Restablecer" },
              },
            },
            tooltip: {
              trigger: "axis",
              confine: true,
              axisPointer: { type: "cross", lineStyle: { color: PALETA.navy, type: "dashed" } },
              backgroundColor: "#FFFFFF",
              borderColor: "#D8DCE2",
              textStyle: { color: PALETA.ink, fontFamily: "Montserrat", fontSize: 12 },
              formatter: (raw) => {
                const entradas = Array.isArray(raw) ? raw : [raw];
                const valor = Number(entradas[0]?.value instanceof Array ? entradas[0].value[1] : entradas[0]?.value);
                const generacion = Number(entradas[0]?.value instanceof Array ? entradas[0].value[0] : (entradas[0] as { axisValue?: string | number } | undefined)?.axisValue);
                return "<b>Generación " + generacion + "</b><br/>" + metrica.titulo + ": <b>" + metrica.formato(valor) + "</b>";
              },
            },
            xAxis: {
              type: "value",
              name: "Generación",
              nameLocation: "middle",
              nameGap: 28,
              min: 1,
              max: Math.max(2, historial[historial.length - 1].generacion),
              axisLabel: { color: "#596271", fontSize: 10 },
              axisLine: { lineStyle: { color: "#AEB5C0" } },
              splitLine: { show: false },
            },
            yAxis: {
              type: "value",
              min: metrica.campo === "prop_fact_pct" ? 0 : undefined,
              max: metrica.campo === "prop_fact_pct" ? 100 : undefined,
              axisLabel: {
                color: "#596271",
                fontSize: 10,
                formatter: (v: number) => metrica.campo === "prop_fact_pct" ? v + "%" : compactar.format(v),
              },
              splitLine: { lineStyle: { color: "#DDE1E6", type: "dashed" } },
            },
            dataZoom: [
              { type: "inside", xAxisIndex: 0, filterMode: "none" },
              {
                type: "slider",
                xAxisIndex: 0,
                height: 10,
                bottom: 5,
                borderColor: "transparent",
                backgroundColor: "#EEF0F2",
                fillerColor: "rgba(13, 33, 161, 0.14)",
                handleStyle: { color: PALETA.electric, borderColor: PALETA.electric },
                moveHandleStyle: { color: PALETA.navy },
              },
            ],
            series: [
              {
                type: "line",
                name: metrica.titulo,
                data: serie,
                smooth: 0.28,
                showSymbol: false,
                connectNulls: true,
                lineStyle: { color: metrica.color, width: 2.5, type: metrica.tipoLinea ?? "solid" },
                itemStyle: { color: metrica.color },
                areaStyle: { color: metrica.relleno },
                emphasis: { focus: "series", lineStyle: { width: 3.5 } },
                ...(ultimo ? {
                  markPoint: {
                    symbol: "circle",
                    symbolSize: 10,
                    label: { show: false },
                    itemStyle: { color: metrica.color, borderColor: "#FFFFFF", borderWidth: 2 },
                    data: [{ name: "Generación final", coord: ultimo }],
                  },
                } : {}),
              },
            ],
          };

          const ultimoValor = ultimo ? metrica.formato(ultimo[1]) : "—";
          return (
            <article key={metrica.campo} className="min-w-0 rounded-xl bg-[#EEF0F2] p-3 sm:p-4">
              <div className="mb-1 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: metrica.color }} />
                  <h4 className="text-sm font-bold text-[#141414]">{metrica.titulo}</h4>
                </div>
                <span className="whitespace-nowrap text-sm font-bold text-[#011638]">{ultimoValor}</span>
              </div>
              <p className="mb-1 pl-[22px] text-[11px] text-slate-500">{metrica.unidad} · generación final</p>
              <GraficaInteractiva
                className="h-[245px] w-full"
                option={option}
                etiqueta={"Evolución de " + metrica.titulo + " por generación"}
              />
            </article>
          );
        })}
      </div>
    </section>
  );
};
