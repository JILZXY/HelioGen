import React, { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import type { EChartsOption } from "echarts";
import type { ECElementEvent, EChartsType } from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import {
  AxisPointerComponent,
  DataZoomComponent,
  GridComponent,
  MarkPointComponent,
  ToolboxComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  LineChart,
  ScatterChart,
  AxisPointerComponent,
  DataZoomComponent,
  GridComponent,
  MarkPointComponent,
  ToolboxComponent,
  TooltipComponent,
  CanvasRenderer,
]);

interface GraficaInteractivaProps {
  option: EChartsOption;
  etiqueta: string;
  className?: string;
  onPointClick?: (indice: number) => void;
}

export const GraficaInteractiva: React.FC<GraficaInteractivaProps> = ({
  option,
  etiqueta,
  className = "",
  onPointClick,
}) => {
  const contenedorRef = useRef<HTMLDivElement>(null);
  const instanciaRef = useRef<EChartsType | null>(null);
  const callbackRef = useRef(onPointClick);
  callbackRef.current = onPointClick;

  useEffect(() => {
    const nodo = contenedorRef.current;
    if (!nodo) return;

    const chart = echarts.init(nodo, null, {
      renderer: "canvas",
      useCoarsePointer: true,
      pointerSize: 44,
    });
    instanciaRef.current = chart;
    chart.setOption(option);

    const alClic = (evento: ECElementEvent) => {
      if (evento.componentType === "series" && typeof evento.dataIndex === "number") {
        callbackRef.current?.(evento.dataIndex);
      }
    };
    chart.on("click", alClic);

    const observador = new ResizeObserver(() => chart.resize());
    observador.observe(nodo);

    return () => {
      observador.disconnect();
      chart.off("click", alClic);
      chart.dispose();
      if (instanciaRef.current === chart) instanciaRef.current = null;
    };
  }, []);

  useEffect(() => {
    instanciaRef.current?.setOption(option, { lazyUpdate: true });
  }, [option]);

  return <div ref={contenedorRef} role="img" aria-label={etiqueta} className={"min-w-0 " + className} />;
};
