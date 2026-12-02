#!/usr/bin/env python3
"""Exporta frentes e historiales de las corridas rurales y crea el reporte."""
from __future__ import annotations

import csv
import html
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ROOT / "data" / "escenarios"
DOCS = ROOT / "docs"
CHARTS = DOCS / "imagenes-pruebas-rurales"
MONTHS = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
COLORS = ["#0d21a1", "#eec643", "#177e89", "#a23b72", "#4f6d7a", "#db6c3f", "#6b8e23"]


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_csv(path: Path, fields, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def fmt(value, decimals=2):
    return f"{value:,.{decimals}f}" if isinstance(value, (int, float)) else "—"


def collect():
    cases = []
    for folder in sorted(SCENARIOS.glob("prueba-rural-*")):
        run_files = sorted((folder / "ejecuciones").glob("*.json"))
        if not run_files:
            continue
        run_path = run_files[-1]
        run = read_json(run_path)
        scenario = read_json(folder / "escenario.json")
        front = sorted(run.get("frente_pareto") or [], key=lambda item: item.get("C", float("inf")))
        history = sorted(run.get("historial") or [], key=lambda item: item.get("generacion", 0))
        site = scenario.get("sitio", {})
        name = (scenario.get("escenario") or {}).get("nombre") or scenario.get("nombre") or site.get("nombre") or folder.name
        metrics = run.get("metricas") or {}
        best = front[0] if front else {}
        hfirst = history[0] if history else {}
        hlast = history[-1] if history else {}
        hprops = [item.get("proporcion_factibles") for item in history if isinstance(item.get("proporcion_factibles"), (float, int))]
        nfirst = hfirst.get("n_poblacion") or 0
        nfirst_feasible = hfirst.get("n_factibles")
        initial = (nfirst_feasible / nfirst) if nfirst and nfirst_feasible is not None else (hfirst.get("proporcion_factibles") or 0)
        case = {
            "folder": folder,
            "name": name,
            "run": run,
            "run_path": run_path,
            "run_id": run.get("id", run_path.stem),
            "front": front,
            "history": history,
            "best": best,
            "metrics": metrics,
            "initial_feasibility": initial,
            "minimum_feasibility": min(hprops) if hprops else None,
            "final_feasibility": metrics.get("proporcion_factibles_final", hlast.get("proporcion_factibles")),
            "site": site,
        }
        export = folder / "exportaciones" / case["run_id"]
        export.mkdir(parents=True, exist_ok=True)
        write_json(export / "frente_pareto.json", {
            "escenario_id": run.get("escenario_id"), "nombre": name, "ejecucion_id": case["run_id"],
            "criterio_orden": "C ascendente", "frente_pareto": front,
        })
        front_fields = ["rango_costo", "N", "C", "E", "A", "E0", "R_peor", "mes_peor", "L_sh", "factible"]
        front_rows = []
        for index, item in enumerate(front, start=1):
            front_rows.append({"rango_costo": index, **{key: item.get(key) for key in front_fields if key != "rango_costo"}})
        write_csv(export / "frente_pareto.csv", front_fields, front_rows)
        write_json(export / "historial_generaciones.json", {
            "escenario_id": run.get("escenario_id"), "nombre": name, "ejecucion_id": case["run_id"],
            "historial": history,
        })
        history_fields = ["generacion", "n_poblacion", "n_factibles", "proporcion_factibles", "tamano_frente", "C_min", "E_max", "A_min", "tiempo_generacion_s", "tiempo_acumulado_s"]
        history_rows = []
        for item in history:
            row = {key: item.get(key) for key in history_fields}
            row.update(item.get("mejores_objetivos") or {})
            history_rows.append(row)
        write_csv(export / "historial_generaciones.csv", history_fields, history_rows)
        (export / "README.md").write_text(
            f"# Exportación de ejecución {case['run_id']}\n\n"
            f"Escenario: {name} (`{folder.name}`). Modo: `{run.get('modo')}`; semilla: `{run.get('semilla')}`.\n\n"
            "`frente_pareto.json` conserva las soluciones completas; `frente_pareto.csv` facilita su análisis. "
            "`historial_generaciones.json` conserva los registros por generación; el CSV contiene sus indicadores resumidos.\n",
            encoding="utf-8",
        )
        case["export"] = export
        cases.append(case)
    return cases


def svg_text(x, y, text, size=12, fill="#425466", anchor="start", weight="normal"):
    return f'<text x="{x}" y="{y}" font-family="Arial,sans-serif" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}">{html.escape(str(text))}</text>'


def charts(cases):
    CHARTS.mkdir(parents=True, exist_ok=True)
    panels = [("C_min", "Costo mínimo (MXN)"), ("E_max", "Producción máxima (kWh/año)"),
              ("A_min", "Área mínima (m²)"), ("factibilidad", "Individuos factibles (%)")]
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="940" viewBox="0 0 1200 940">',
             '<rect width="100%" height="100%" fill="#ffffff"/>',
             svg_text(40, 36, "Evolución de las siete optimizaciones", 21, "#011638", weight="bold")]
    for idx, (key, title) in enumerate(panels):
        col, row = idx % 2, idx // 2
        ox, oy, pw, ph = 35 + col * 590, 65 + row * 365, 555, 325
        left, right, top, bottom = ox + 64, ox + pw - 18, oy + 42, oy + ph - 45
        values = []
        for case in cases:
            for item in case["history"]:
                value = item.get("proporcion_factibles", 0) * 100 if key == "factibilidad" else (item.get("mejores_objetivos") or {}).get(key)
                if isinstance(value, (float, int)):
                    values.append(value)
        low = 0 if key == "factibilidad" else (min(values) if values else 0)
        high = 100 if key == "factibilidad" else (max(values) if values else 1)
        if high <= low:
            high = low + 1
        pad = 6 if key != "factibilidad" else 0
        low, high = max(0, low - (high - low) * pad / 100), high + (high - low) * pad / 100
        parts.append(f'<rect x="{ox}" y="{oy}" width="{pw}" height="{ph}" rx="12" fill="#f7f9fc" stroke="#dce3ec"/>')
        parts.append(svg_text(ox + 18, oy + 25, title, 15, "#011638", weight="bold"))
        for tick in range(5):
            y = bottom - tick * (bottom - top) / 4
            value = low + tick * (high - low) / 4
            parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{right}" y2="{y:.1f}" stroke="#dce3ec" stroke-dasharray="4 4"/>')
            label = f"{value:.0f}%" if key == "factibilidad" else (f"{value:,.0f}" if key != "A_min" else f"{value:.1f}")
            parts.append(svg_text(left - 8, y + 4, label, 10, "#637185", "end"))
        maxgen = max((len(case["history"]) for case in cases), default=1)
        for i, case in enumerate(cases):
            pts = []
            for item in case["history"]:
                gen = item.get("generacion", 1)
                val = item.get("proporcion_factibles", 0) * 100 if key == "factibilidad" else (item.get("mejores_objetivos") or {}).get(key)
                if not isinstance(val, (float, int)):
                    continue
                x = left + (gen - 1) / max(1, maxgen - 1) * (right - left)
                y = bottom - (val - low) / (high - low) * (bottom - top)
                pts.append(f"{x:.1f},{y:.1f}")
            if pts:
                parts.append(f'<polyline fill="none" stroke="{COLORS[i % len(COLORS)]}" stroke-width="1.8" points="{" ".join(pts)}"/>')
        parts.append(svg_text((left + right) / 2, oy + ph - 12, "Generación", 10, "#637185", "middle"))
    # Leyenda, en dos columnas para que los nombres largos no se monten.
    ly = 805
    for i, case in enumerate(cases):
        col, row = i % 2, i // 2
        x, y = 80 + col * 555, ly + row * 27
        parts.append(f'<line x1="{x}" y1="{y - 4}" x2="{x + 24}" y2="{y - 4}" stroke="{COLORS[i % len(COLORS)]}" stroke-width="3"/>')
        parts.append(svg_text(x + 32, y, case["name"], 11))
    parts.append('</svg>')
    (CHARTS / "evolucion-generaciones.svg").write_text("\n".join(parts), encoding="utf-8")

    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1150" height="720" viewBox="0 0 1150 720">',
             '<rect width="100%" height="100%" fill="#ffffff"/>',
             svg_text(40, 36, "Frentes de Pareto: costo, producción y área", 20, "#011638", weight="bold")]
    left, right, top, bottom = 95, 820, 85, 625
    allfront = [point for case in cases for point in case["front"]]
    minx = min((point.get("C", 0) for point in allfront), default=0)
    maxx = max((point.get("C", 1) for point in allfront), default=1)
    miny = min((point.get("E", 0) for point in allfront), default=0)
    maxy = max((point.get("E", 1) for point in allfront), default=1)
    dx, dy = max(1, maxx - minx), max(1, maxy - miny)
    minx, maxx = max(0, minx - dx * .04), maxx + dx * .04
    miny, maxy = max(0, miny - dy * .04), maxy + dy * .04
    for tick in range(6):
        x = left + tick * (right - left) / 5
        val = minx + tick * (maxx - minx) / 5
        parts.append(f'<line x1="{x:.1f}" y1="{top}" x2="{x:.1f}" y2="{bottom}" stroke="#dce3ec" stroke-dasharray="4 4"/>')
        parts.append(svg_text(x, bottom + 22, f"{val:,.0f}", 10, "#637185", "middle"))
        y = bottom - tick * (bottom - top) / 5
        valy = miny + tick * (maxy - miny) / 5
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{right}" y2="{y:.1f}" stroke="#dce3ec" stroke-dasharray="4 4"/>')
        parts.append(svg_text(left - 10, y + 4, f"{valy:,.0f}", 10, "#637185", "end"))
    parts.append(svg_text((left + right) / 2, 675, "Costo total C(X) (MXN)", 12, "#425466", "middle"))
    parts.append(f'<text x="26" y="{(top + bottom) / 2}" transform="rotate(-90 26 {(top + bottom) / 2})" font-family="Arial,sans-serif" font-size="12" fill="#425466" text-anchor="middle">Producción E(X) (kWh/año)</text>')
    for i, case in enumerate(cases):
        front = case["front"]
        if not front:
            continue
        for point in front:
            x = left + (point.get("C", minx) - minx) / (maxx - minx) * (right - left)
            y = bottom - (point.get("E", miny) - miny) / (maxy - miny) * (bottom - top)
            radius = max(3, min(10, (point.get("A", 0) or 0) ** .5 * .9))
            parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{radius:.1f}" fill="{COLORS[i % len(COLORS)]}" fill-opacity=".68" stroke="#ffffff" stroke-width=".7"><title>{html.escape(case["name"])} · C={point.get("C", 0):.0f} MXN · E={point.get("E", 0):.0f} kWh/año · A={point.get("A", 0):.1f} m²</title></circle>')
    for i, case in enumerate(cases):
        x, y = 875, 105 + i * 76
        parts.append(f'<circle cx="{x}" cy="{y - 4}" r="7" fill="{COLORS[i % len(COLORS)]}" fill-opacity=".75"/>')
        parts.append(svg_text(x + 16, y, case["name"], 11))
    parts.append(svg_text(875, 645, "Tamaño del punto = área ocupada", 10, "#637185"))
    parts.append('</svg>')
    (CHARTS / "frentes-pareto.svg").write_text("\n".join(parts), encoding="utf-8")


def make_report(cases):
    rows = []
    feasibility_rows = []
    for case in cases:
        run, best, metrics = case["run"], case["best"], case["metrics"]
        month = MONTHS[best.get("mes_peor", 0)] if 0 < (best.get("mes_peor") or 0) < len(MONTHS) else "—"
        rows.append(
            f"| {case['name']} | {best.get('N', '—')} | {fmt(best.get('C'))} | {fmt(best.get('E'), 1)} | "
            f"{fmt(best.get('A'))} | {fmt(best.get('R_peor'), 3)} | {month} | {fmt(best.get('L_sh'))}% | "
            f"{fmt(metrics.get('tiempo_total_s'))} s |"
        )
        p = run.get("parametros_usados") or {}
        feasibility_rows.append(
            f"| {case['name']} | {len(case['front'])} | {len(case['history'])} | "
            f"{case['initial_feasibility']*100:.1f}% → {(case['final_feasibility'] or 0)*100:.1f}% | "
            f"{metrics.get('evaluaciones_unicas', '—')} | "
            f"{'Sí' if metrics.get('convergio') else 'No (límite ' + str(p.get('generaciones_max', len(case['history']))) + ' gen.)'} |"
        )
    all_final_feasible = all((case["final_feasibility"] or 0) >= 0.999999 for case in cases)
    report = f"""# Reporte de pruebas: escenarios rurales

**Fecha de ejecución:** 2 de diciembre de 2026  
**Cobertura:** siete unidades rurales reales registradas en CLUES, con parámetros de demanda y espacio estimados para pruebas teóricas.  
**Resultado de corridas:** {len(cases)} ejecuciones completas.

## Resumen de alternativas

La fila representa la solución de **menor costo dentro del frente de Pareto** de cada ejecución. El frente completo mantiene los intercambios entre costo, producción y área; por ello esta fila no se interpreta como la única solución recomendada.

`N` = número de paneles; `C` = costo total; `E` = producción anual; `A` = área ocupada; `R_peor` = cobertura del mes más desfavorable; `L_sh` = pérdidas por sombreado.

| Escenario | N | C (MXN) | E (kWh/año) | A (m²) | R_peor | Mes peor | L_sh | Tiempo |
|---|---:|---:|---:|---:|---:|---|---:|---:|
{chr(10).join(rows)}

## Comportamiento del algoritmo

| Escenario | Soluciones en frente | Generaciones | Factibilidad inicial → final | Evaluaciones únicas | Convergió |
|---|---:|---:|---:|---:|---|
{chr(10).join(feasibility_rows)}

Las siete poblaciones finales fueron 100% factibles: **{'sí' if all_final_feasible else 'no'}**. Esto no implica que todos los individuos lo fueran durante toda la ejecución; la columna de factibilidad inicial muestra la fracción factible en la primera generación. El frente exportado contiene soluciones factibles, porque la extracción del frente de resultados aplica las restricciones del optimizador.

## Gráficas

![Evolución por generación de costo, producción, área y proporción factible](imagenes-pruebas-rurales/evolucion-generaciones.svg)

![Frentes de Pareto de las siete corridas](imagenes-pruebas-rurales/frentes-pareto.svg)

En la gráfica de evolución se sigue el mejor valor observado por generación para cada objetivo: costo mínimo, producción máxima y área mínima. La factibilidad es la proporción de individuos factibles de cada población. En el diagrama de Pareto, cada punto es una solución factible, el eje horizontal es costo, el vertical es producción y el tamaño representa área ocupada.

## Configuración de las ejecuciones

- Modo de optimización: `N` variable; semilla aleatoria: `42`.
- Se hizo una corrida por escenario. La semilla común permite una comparación controlada, pero estos resultados no estiman la variabilidad entre semillas.
- NSGA-II: población 100, máximo 200 generaciones, torneo 3, cruce 0.9, mutación por gen 0.1, mutación de activación 0.05 y criterio de convergencia de 30 generaciones.
- Se usó el mismo catálogo de paneles, modelo de sombras y reglas de costo instalados en el proyecto; cambian las entradas propias de cada escenario.
- El criterio de convergencia se evalúa por la implementación del proyecto. Una corrida que alcanzó el máximo sin satisfacer ese criterio se reporta como truncada al límite, no como convergida.

## Archivos reproducibles

Los archivos completos de ejecución (`ejecuciones/<id>.json`) se conservaron. Por cada caso también se guardaron una exportación JSON y CSV del frente y del historial en `data/escenarios/<id>/exportaciones/<id_corrida>/`.

"""
    for case in cases:
        report += f"- **{case['name']}** (`{case['folder'].name}`), corrida `{case['run_id']}`: `../data/escenarios/{case['folder'].name}/exportaciones/{case['run_id']}/`.\n"
    report += """
## Alcance y limitaciones

Los registros oficiales sustentan la existencia, nombre, ubicación registrada, clasificación rural y estatus de operación de cada unidad al corte de octubre de 2026. Las series horarias de radiación y temperatura para 2025 se descargaron de NASA POWER para las coordenadas del registro.

La demanda eléctrica, desglose de cargas, área útil, restricciones espaciales, obstáculos y sus alturas, así como las reglas económicas del escenario, son **supuestos teóricos de prueba**; no son mediciones de las clínicas ni un levantamiento de techo. La meteorología de NASA POWER tampoco representa el consumo real de la unidad. En consecuencia, estas corridas prueban el flujo y comparan escenarios bajo los supuestos indicados, pero no validan diseños para construcción. Para eso se requieren recibos o mediciones de carga, revisión de horarios y equipos, y un levantamiento del sitio.

Fuentes: [Catálogo e histórico de CLUES, Secretaría de Salud](https://gobi.salud.gob.mx/Bases_Clues.html) · [Archivo CLUES usado, octubre de 2026](https://gobi.salud.gob.mx/historico_clues/ESTABLECIMIENTO_SALUD_202610.xlsx?v=1.1) · [Documentación de NASA POWER, API horaria](https://power.larc.nasa.gov/docs/services/api/temporal/hourly/).
"""
    (DOCS / "reporte-pruebas-escenarios-rurales.md").write_text(report, encoding="utf-8")


def main():
    cases = collect()
    if not cases:
        raise SystemExit("No se encontraron ejecuciones prueba-rural-*.")
    charts(cases)
    make_report(cases)
    print(f"Casos exportados: {len(cases)}")
    for case in cases:
        best = case["best"]
        print(f"{case['folder'].name}: front={len(case['front'])}, gens={len(case['history'])}, N={best.get('N')}, C={best.get('C'):.2f}, E={best.get('E'):.1f}, A={best.get('A'):.2f}, R={best.get('R_peor'):.3f}, mes={best.get('mes_peor')}, Lsh={best.get('L_sh'):.2f}%, t={case['metrics'].get('tiempo_total_s'):.2f}s, factibilidad={case['initial_feasibility']:.3f}->{case['final_feasibility']:.3f}, conv={case['metrics'].get('convergio')}")
    print("Reporte: docs/reporte-pruebas-escenarios-rurales.md")


if __name__ == "__main__":
    main()
