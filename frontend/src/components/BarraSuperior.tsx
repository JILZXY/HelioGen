import React from "react";
import { ChartNoAxesCombined, House, PanelsTopLeft, Play, MapPin } from "lucide-react";
import simbolo from "../assets/heliogen-symbol.svg";
import type { Escenario, SeccionNavegacion } from "../types";
interface BarraSuperiorProps {
  escenarios: Escenario[];
  escenarioActivoId: string | null;
  onSeleccionarEscenario: (id: string) => void;
  seccionActiva: SeccionNavegacion;
  onCambiarSeccion: (seccion: SeccionNavegacion) => void;
}
const SECCIONES = [
  { id: "escenario", etiqueta: "Escenario", icono: House },
  { id: "ejecutar", etiqueta: "Optimización", icono: Play },
  { id: "resultados", etiqueta: "Resultados", icono: ChartNoAxesCombined },
  { id: "catalogo", etiqueta: "Paneles", icono: PanelsTopLeft },
] as const;
export const BarraSuperior: React.FC<BarraSuperiorProps> = ({ escenarios, escenarioActivoId, onSeleccionarEscenario, seccionActiva, onCambiarSeccion }) => (
  <>
    <aside className="app-rail" aria-label="Accesos rápidos">
      <a href="#" className="brand-symbol" aria-label="HelioGen — ir al escenario" onClick={e => { e.preventDefault(); onCambiarSeccion('escenario'); }}><img src={simbolo} width={36} height={36} alt="" /></a>
      <nav className="rail-links">
        {SECCIONES.map(({id, etiqueta, icono: Icono}) => <button key={id} type="button" title={etiqueta} aria-label={etiqueta} aria-current={seccionActiva === id ? "page" : undefined} onClick={() => onCambiarSeccion(id)} className={seccionActiva === id ? 'rail-link active' : 'rail-link'}><Icono size={20} strokeWidth={1.5} /><span className="rail-tooltip">{etiqueta}</span></button>)}
      </nav>
    </aside>
    <header className="app-topbar">
      <a href="#" className="brand-symbol mobile-brand" aria-label="HelioGen — ir al escenario" onClick={e => { e.preventDefault(); onCambiarSeccion('escenario'); }}><img src={simbolo} width={32} height={32} alt="" /></a>
      <nav className="topbar-tabs" aria-label="Navegación principal">
        {SECCIONES.map(({id, etiqueta, icono: Icono}) => <button type="button" key={id} aria-current={seccionActiva === id ? 'page' : undefined} onClick={() => onCambiarSeccion(id)} className={seccionActiva === id ? 'topbar-tab active' : 'topbar-tab'}><Icono size={15} strokeWidth={1.5} />{etiqueta}</button>)}
      </nav>
      <div className="site-picker"><MapPin size={16} /><select aria-label="Escenario activo" value={escenarioActivoId ?? ''} onChange={e => onSeleccionarEscenario(e.target.value)}><option value="">Selecciona un escenario</option>{escenarios.map(esc => <option key={esc.escenario.id} value={esc.escenario.id}>{esc.escenario.nombre?.trim() || esc.sitio?.nombre || esc.escenario.id}</option>)}</select></div>
    </header>
  </>
);
