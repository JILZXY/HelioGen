"""Ejecución de NSGA-II con N variable y corrida semilla N0 con N fijo."""

from __future__ import annotations

import copy
import json
import time
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
from pymoo.algorithms.moo.nsga2 import NSGA2
from pymoo.operators.selection.tournament import TournamentSelection
from pymoo.optimize import minimize
from pymoo.util.nds.non_dominated_sorting import NonDominatedSorting

from heliogen.evaluacion import (
    TablaIrradiancia,
    TerrenoCuadriculado,
    construir_terreno,
    irradiancia_plano,
)

from .operadores import (
    CallbackHistorialHelioGen,
    CrucePorPanel,
    InicializacionHelioGen,
    MutacionHelioGen,
    ProblemaHelioGen,
    ReparacionHelioGen,
    TerminacionEstancamientoFrente,
    clave_canonica_activos,
    comparador_torneo_nsga2,
    estimar_N0,
)

RAIZ_PROYECTO = Path(__file__).resolve().parent.parent.parent
RUTA_BASE_CONOCIMIENTO = RAIZ_PROYECTO / "data" / "base-conocimiento.json"


def cargar_parametros_nsga2(
    escenario: dict[str, Any] | None = None,
    ruta_base: str | Path = RUTA_BASE_CONOCIMIENTO,
) -> dict[str, Any]:
    """Carga los parámetros adoptados de NSGA-II desde data/base-conocimiento.json (03-implementacion.md §2)."""
    ruta = Path(ruta_base)
    if not ruta.is_file():
        raise FileNotFoundError(f"No se encontró la base de conocimientos en '{ruta}'.")
    base = json.loads(ruta.read_text(encoding="utf-8"))
    params = copy.deepcopy(base["parametros"]["nsga2"])

    if isinstance(escenario, dict):
        meta = escenario.get("escenario") or {}
        if isinstance(meta.get("nsga2"), dict):
            params.update(copy.deepcopy(meta["nsga2"]))
        if isinstance(escenario.get("parametros"), dict) and isinstance(escenario["parametros"].get("nsga2"), dict):
            params.update(copy.deepcopy(escenario["parametros"]["nsga2"]))

    return params


def _construir_diagnostico_infactibilidad(
    res_pymoo: Any,
    problema: ProblemaHelioGen,
) -> dict[str, Any]:
    """Resume el mejor intento cuando no existe ninguna configuración factible."""
    pop = res_pymoo.pop
    if pop is None or len(pop) == 0:
        return {
            "existe_factible": False,
            "menor_violacion_energia": None,
            "menor_violacion_espacial": None,
            "mes_limitante": None,
            "motivos": ["La población final quedó vacía."],
            "recomendacion": "Verifica el escenario, el área permitida y la demanda diaria.",
        }

    mejor_idx = int(np.argmin(pop.get("CV")[:, 0]))
    mejor_eval = problema.evaluar_vector(pop[mejor_idx].X)
    fact = mejor_eval["factibilidad"]
    return {
        "existe_factible": False,
        "menor_violacion_energia": fact["V_E"],
        "menor_violacion_espacial": fact["V_espacial"],
        "mes_limitante": mejor_eval["mes_peor"],
        "R_peor_max_alcanzado": mejor_eval["R_peor"],
        "N_mejor_intento": mejor_eval["N"],
        "motivos": fact["motivos"],
        "recomendacion": (
            f"Con N_max={problema.n_max} paneles en el terreno no se logra cubrir la demanda "
            f"del mes {mejor_eval['mes_peor']} (R_peor={mejor_eval['R_peor']:.4f} < 1); "
            "se requiere mayor área permitida, menor demanda o paneles de mayor potencia."
        ),
    }


def _extraer_frente_pareto(
    res_pymoo: Any,
    problema: ProblemaHelioGen,
) -> list[dict[str, Any]]:
    """Extrae, filtra factibles, ordena no dominados y deduplica el frente de Pareto final."""
    pop = res_pymoo.pop
    if pop is None or len(pop) == 0:
        return []

    candidatos_por_clave: dict[tuple[tuple[int, int, int, int, str], ...], tuple[list[dict[str, Any]], dict[str, Any]]] = {}
    for ind in pop:
        paneles = problema.decodificar(ind.X)
        ev = problema.evaluar_vector(ind.X)
        if not ev["factible"]:
            continue
        clave = clave_canonica_activos(paneles)
        if clave not in candidatos_por_clave:
            candidatos_por_clave[clave] = (paneles, ev)

    if not candidatos_por_clave:
        return []

    lista_items = list(candidatos_por_clave.values())
    F = np.array([[ev["C"], -ev["E"], ev["A"]] for _, ev in lista_items], dtype=float)
    idx_nd = NonDominatedSorting().do(F, only_non_dominated_front=True)

    frente: list[dict[str, Any]] = []
    for idx in idx_nd:
        paneles, ev = lista_items[int(idx)]
        activos = [p for p in paneles if p["a_i"] == 1]
        e_val = ev["E"]
        frente.append(
            {
                "N": ev["N"],
                "C": ev["C"],
                "E": ev["E"],
                "A": ev["A"],
                "E0": ev["E0"],
                "L_sh": ev["L_sh"],
                "R_peor": ev["R_peor"],
                "mes_peor": ev["mes_peor"],
                "R_m": ev["R_m"],
                "E_m": ev["E_m"],
                "D_m": ev["D_m"],
                "C_por_E": (ev["C"] / e_val) if e_val > 0 else None,
                "A_por_E": (ev["A"] / e_val) if e_val > 0 else None,
                "area_huellas_m2": ev["area_huellas_m2"],
                "desglose_costo": ev["desglose_costo"],
                "factible": ev["factible"],
                "factibilidad": ev["factibilidad"],
                "dni_dhi_derivados": ev["dni_dhi_derivados"],
                "paneles_activos": activos,
                "cromosoma": paneles,
            }
        )

    frente.sort(key=lambda s: (s["C"], -s["E"], s["A"]))
    return frente


def evolucionar_nsga2(
    escenario: dict[str, Any],
    parametros: dict[str, Any] | None = None,
    semilla: int | None = 42,
    n_fijo: int | None = None,
    linea_base: Sequence[dict[str, Any]] | None = None,
    tabla_irradiancia: TablaIrradiancia | None = None,
    terreno: TerrenoCuadriculado | None = None,
    on_generacion: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Ejecuta NSGA-II con los parámetros de 03-implementacion.md §2 y retorna el frente de Pareto."""
    t_inicio = time.perf_counter()
    params = cargar_parametros_nsga2(escenario)
    if parametros:
        params.update(parametros)

    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    tabla = tabla_irradiancia if tabla_irradiancia is not None else irradiancia_plano(escenario, terreno_obj)
    n0 = estimar_N0(escenario, tabla, terreno_obj)

    if n_fijo is not None and (n_fijo < 1 or n_fijo > terreno_obj.n_max):
        raise ValueError(f"n_fijo={n_fijo} está fuera del rango válido [1, {terreno_obj.n_max}].")

    problema = ProblemaHelioGen(escenario, terreno_obj, tabla, n_fijo=n_fijo)

    torneo = int(params["torneo"])
    algoritmo = NSGA2(
        pop_size=int(params["poblacion"]),
        sampling=InicializacionHelioGen(n0=n0, n_fijo=n_fijo, linea_base=linea_base),
        selection=TournamentSelection(func_comp=comparador_torneo_nsga2, pressure=torneo),
        crossover=CrucePorPanel(prob_cruce=float(params["cruce"]), n_fijo=n_fijo),
        mutation=MutacionHelioGen(
            terreno=terreno_obj,
            prob_gen=float(params["mutacion_gen"]),
            prob_activacion=float(params["mutacion_activacion"]),
            n_fijo=n_fijo,
        ),
        repair=ReparacionHelioGen(n_fijo=n_fijo),
        eliminate_duplicates=True,
    )

    terminacion = TerminacionEstancamientoFrente(
        generaciones_max=int(params["generaciones_max"]),
        convergencia_generaciones=int(params["convergencia_generaciones"]),
    )
    callback = CallbackHistorialHelioGen(on_generacion=on_generacion)

    res = minimize(
        problema,
        algoritmo,
        termination=terminacion,
        seed=semilla,
        callback=callback,
        verbose=False,
    )

    frente = _extraer_frente_pareto(res, problema)
    existe_factible = len(frente) > 0
    diagnostico = None if existe_factible else _construir_diagnostico_infactibilidad(res, problema)
    tiempo_total = round(time.perf_counter() - t_inicio, 4)

    return {
        "frente_pareto": frente,
        "existe_factible": existe_factible,
        "diagnostico_infactibilidad": diagnostico,
        "N0": n0,
        "N_max": terreno_obj.n_max,
        "N_fijo": n_fijo,
        "generaciones_ejecutadas": len(callback.historial),
        "convergio": bool(terminacion.convergio),
        "generacion_convergencia": terminacion.generacion_convergencia,
        "tiempo_total_s": tiempo_total,
        "evaluaciones_unicas": len(problema.evaluaciones_cache),
        "parametros_usados": params,
        "historial": callback.historial,
    }


def evolucionar_n_fijo(
    escenario: dict[str, Any],
    parametros: dict[str, Any] | None = None,
    semilla: int | None = 42,
    tabla_irradiancia: TablaIrradiancia | None = None,
    terreno: TerrenoCuadriculado | None = None,
    on_generacion: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Corrida de validación con N fijo igual a N0 (sin mutar el gen de activación)."""
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    tabla = tabla_irradiancia if tabla_irradiancia is not None else irradiancia_plano(escenario, terreno_obj)
    n0 = estimar_N0(escenario, tabla, terreno_obj)
    return evolucionar_nsga2(
        escenario=escenario,
        parametros=parametros,
        semilla=semilla,
        n_fijo=n0,
        tabla_irradiancia=tabla,
        terreno=terreno_obj,
        on_generacion=on_generacion,
    )
