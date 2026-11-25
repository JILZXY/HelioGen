"""Representación cromosómica, estimación de semilla N0 y operadores evolutivos de HelioGen."""

from __future__ import annotations

import copy
import math
import time
from typing import Any, Callable, Sequence

import numpy as np
from pymoo.core.callback import Callback
from pymoo.core.crossover import Crossover
from pymoo.core.mutation import Mutation
from pymoo.core.problem import ElementwiseProblem
from pymoo.core.repair import Repair
from pymoo.core.sampling import Sampling
from pymoo.core.termination import Termination
from pymoo.util.nds.non_dominated_sorting import NonDominatedSorting

from heliogen.evaluacion import (
    TablaIrradiancia,
    TerrenoCuadriculado,
    construir_terreno,
    evaluar_configuracion,
    irradiancia_plano,
    reparar,
)

GENES_POR_PANEL = 6


def _seleccionar_modelo_referencia(catalogo: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Selecciona el modelo de referencia de 450 Wp (o el más cercano en P_STC_W)."""
    return min(catalogo, key=lambda m: (abs(float(m["P_STC_W"]) - 450.0), m["id"]))


def estimar_N0(
    escenario: dict[str, Any],
    tabla_irradiancia: TablaIrradiancia | None = None,
    terreno: TerrenoCuadriculado | None = None,
) -> int:
    """Fórmula (4) de 01-modelo.md §2: N0 = ceil(D_peor_mes / E_mes_panel_ref)."""
    terreno_obj = terreno if terreno is not None else construir_terreno(escenario)
    tabla = tabla_irradiancia if tabla_irradiancia is not None else irradiancia_plano(escenario, terreno_obj)

    modelo_ref = _seleccionar_modelo_referencia(escenario["catalogo"])
    modelo_id = modelo_ref["id"]

    # Orientación de referencia al sur (180°) e inclinación 20° (o la más cercana disponible)
    az_ref = min(tabla.azimuts_deg, key=lambda a: abs(int(a) - 180))
    inc_ref = min(tabla.inclinaciones_deg, key=lambda t: abs(int(t) - 20))
    i_az = tabla.indice_azimut[int(az_ref)]
    i_inc = tabla.indice_inclinacion[int(inc_ref)]

    e0_horaria = tabla.e0_por_modelo[modelo_id][i_az, i_inc, :]
    d_dia = float(escenario["perfil_demanda"]["D_dia_kWh_dia"])

    peor_ratio = float("inf")
    d_peor_mes = 0.0
    e_peor_mes = 0.0
    for m in range(1, 13):
        mascara = tabla.meses == m
        e_m = float(np.sum(e0_horaria[mascara])) if np.any(mascara) else 0.0
        d_m = d_dia * float(tabla.dias_por_mes[m])
        ratio = e_m / d_m if d_m > 0 else float("inf")
        if ratio < peor_ratio:
            peor_ratio = ratio
            d_peor_mes = d_m
            e_peor_mes = e_m

    if e_peor_mes <= 0:
        return int(terreno_obj.n_max)

    n0 = int(math.ceil(d_peor_mes / e_peor_mes))
    return max(1, min(n0, terreno_obj.n_max))


def decodificar_individuo(
    vector: Sequence[int] | np.ndarray,
    catalogo_ids: Sequence[str],
    azimuts_deg: Sequence[int] | np.ndarray,
    inclinaciones_deg: Sequence[int] | np.ndarray,
) -> list[dict[str, Any]]:
    """Convierte el vector entero 6*N_max a la lista de genes x_i = (a_i, c_i, f_i, φ_i, θ_i, m_i)."""
    arr = np.asarray(vector, dtype=int).reshape(-1, GENES_POR_PANEL)
    n_az = len(azimuts_deg)
    n_inc = len(inclinaciones_deg)
    n_mod = len(catalogo_ids)

    paneles: list[dict[str, Any]] = []
    for fila in arr:
        a_i = 1 if int(fila[0]) >= 1 else 0
        c_i = int(fila[1])
        f_i = int(fila[2])
        idx_phi = int(fila[3]) % n_az
        idx_theta = max(0, min(int(fila[4]), n_inc - 1))
        idx_m = max(0, min(int(fila[5]), n_mod - 1))
        paneles.append(
            {
                "a_i": a_i,
                "c_i": c_i,
                "f_i": f_i,
                "phi_i": int(azimuts_deg[idx_phi]),
                "theta_i": int(inclinaciones_deg[idx_theta]),
                "m_i": str(catalogo_ids[idx_m]),
            }
        )
    return paneles


def codificar_individuo(
    paneles: Sequence[dict[str, Any]],
    n_max: int,
    catalogo_ids: Sequence[str],
    indice_azimut: dict[int, int],
    indice_inclinacion: dict[int, int],
    celda_defecto: tuple[int, int] = (0, 0),
) -> np.ndarray:
    """Codifica una lista de paneles al vector cromosómico de longitud fija 6*N_max."""
    mod_idx = {mid: i for i, mid in enumerate(catalogo_ids)}
    idx_az_180 = indice_azimut.get(180, 0)
    idx_inc_20 = indice_inclinacion.get(20, 0)

    vector = np.zeros((n_max, GENES_POR_PANEL), dtype=int)
    for i in range(n_max):
        if i < len(paneles):
            p = paneles[i]
            phi = int(p.get("phi_i", p.get("φ_i", 180)))
            theta = int(p.get("theta_i", p.get("θ_i", 20)))
            m_id = str(p.get("m_i", p.get("modelo_id", catalogo_ids[0])))
            vector[i, 0] = 1 if int(p.get("a_i", 1 if p.get("activo", True) else 0)) >= 1 else 0
            vector[i, 1] = int(p["c_i"])
            vector[i, 2] = int(p["f_i"])
            vector[i, 3] = indice_azimut.get(phi, idx_az_180)
            vector[i, 4] = indice_inclinacion.get(theta, idx_inc_20)
            vector[i, 5] = mod_idx.get(m_id, 0)
        else:
            vector[i, 0] = 0
            vector[i, 1] = celda_defecto[0]
            vector[i, 2] = celda_defecto[1]
            vector[i, 3] = idx_az_180
            vector[i, 4] = idx_inc_20
            vector[i, 5] = 0
    return vector.reshape(-1)


def clave_canonica_activos(paneles: Sequence[dict[str, Any]]) -> tuple[tuple[int, int, int, int, str], ...]:
    """Identificador canónico ordenado de los paneles activos para caché y deduplicación."""
    return tuple(
        sorted(
            (int(p["c_i"]), int(p["f_i"]), int(p["phi_i"]), int(p["theta_i"]), str(p["m_i"]))
            for p in paneles
            if int(p["a_i"]) == 1
        )
    )


class ProblemaHelioGen(ElementwiseProblem):
    """Problema multiobjetivo pymoo: minimizar [C(X), -E(X), A(X)] sujeto a factibilidad."""

    def __init__(
        self,
        escenario: dict[str, Any],
        terreno: TerrenoCuadriculado,
        tabla: TablaIrradiancia,
        n_fijo: int | None = None,
    ) -> None:
        self.escenario = escenario
        self.terreno = terreno
        self.tabla = tabla
        self.n_fijo = n_fijo
        self.n_max = int(terreno.n_max)
        self.catalogo_ids = [m["id"] for m in escenario["catalogo"]]
        self.celdas_lista = sorted(terreno.celdas_candidatas.keys())
        self.celdas_set = set(self.celdas_lista)
        if not self.celdas_lista:
            raise ValueError("El terreno no tiene celdas candidatas disponibles para optimizar.")

        self.evaluaciones_cache: dict[tuple[tuple[int, int, int, int, str], ...], dict[str, Any]] = {}

        xl = np.zeros(self.n_max * GENES_POR_PANEL, dtype=int)
        xu = np.zeros(self.n_max * GENES_POR_PANEL, dtype=int)
        for i in range(self.n_max):
            base = i * GENES_POR_PANEL
            xl[base : base + 6] = [0, 0, 0, 0, 0, 0]
            xu[base : base + 6] = [
                1,
                max(0, terreno.n_columnas - 1),
                max(0, terreno.n_filas - 1),
                len(tabla.azimuts_deg) - 1,
                len(tabla.inclinaciones_deg) - 1,
                len(self.catalogo_ids) - 1,
            ]

        super().__init__(
            n_var=self.n_max * GENES_POR_PANEL,
            n_obj=3,
            n_ieq_constr=3,
            xl=xl,
            xu=xu,
            vtype=int,
        )

    def decodificar(self, vector: Sequence[int] | np.ndarray) -> list[dict[str, Any]]:
        """Decodifica un cromosoma a lista de paneles."""
        return decodificar_individuo(
            vector,
            self.catalogo_ids,
            self.tabla.azimuts_deg,
            self.tabla.inclinaciones_deg,
        )

    def evaluar_vector(self, vector: Sequence[int] | np.ndarray) -> dict[str, Any]:
        """Evalúa o recupera desde caché el resultado completo de un cromosoma."""
        paneles = self.decodificar(vector)
        clave = clave_canonica_activos(paneles)
        if clave in self.evaluaciones_cache:
            return self.evaluaciones_cache[clave]

        res = evaluar_configuracion(paneles, self.escenario, self.tabla, self.terreno)
        self.evaluaciones_cache[clave] = res
        return res

    def _evaluate(self, x: np.ndarray, out: dict[str, Any], *args: Any, **kwargs: Any) -> None:
        res = self.evaluar_vector(x)
        fact = res["factibilidad"]

        # Vector de objetivos: F(X) = [C(X), -E(X), A(X)] (01-modelo.md §4)
        out["F"] = np.array([res["C"], -res["E"], res["A"]], dtype=float)

        g_energia = float(fact["V_E"]) if fact["evaluable"] else 1.0
        g_espacial = float(fact["V_espacial"])
        if not fact["espacial"] and g_espacial <= 0.0:
            g_espacial = 1e-3

        g_tecnico = 0.0
        if not fact["tecnico"]:
            g_tecnico = max(1.0, float(res["N"] - self.n_max) if res["N"] > self.n_max else 1.0)
        if self.n_fijo is not None and res["N"] != self.n_fijo:
            g_tecnico += float(abs(res["N"] - self.n_fijo))

        out["G"] = np.array([g_energia, g_espacial, g_tecnico], dtype=float)


def comparador_torneo_nsga2(pop: Any, P: np.ndarray, random_state: Any = None, **kwargs: Any) -> np.ndarray:
    """Selección por torneo tamaño 3 (prefiere factibles, luego menor CV, rango Pareto y crowding)."""
    n_torneos, _ = P.shape
    ganadores = np.zeros(n_torneos, dtype=int)
    rng = random_state if random_state is not None else np.random.default_rng()

    for i in range(n_torneos):
        candidatos = P[i]
        mejor = int(candidatos[0])
        mejor_clave = _clave_torneo(pop[mejor])
        empatados = [mejor]

        for idx_raw in candidatos[1:]:
            idx = int(idx_raw)
            clave = _clave_torneo(pop[idx])
            if clave < mejor_clave:
                mejor = idx
                mejor_clave = clave
                empatados = [idx]
            elif clave == mejor_clave:
                empatados.append(idx)

        ganadores[i] = int(rng.choice(empatados)) if len(empatados) > 1 else mejor

    return ganadores[:, None]


def _clave_torneo(ind: Any) -> tuple[int, float, int, float]:
    """Orden lexicográfico de torneo: factible, CV, rango de dominancia y -crowding."""
    cv_arr = ind.CV
    cv = float(cv_arr[0]) if cv_arr is not None and len(cv_arr) > 0 else 0.0
    es_infactible = 1 if cv > 0.0 else 0
    rank = ind.get("rank")
    crowding = ind.get("crowding")
    rank_val = int(rank) if rank is not None else 0
    cd_val = float(crowding) if crowding is not None and not np.isnan(crowding) else 0.0
    return (es_infactible, max(0.0, cv), rank_val, -cd_val)


class InicializacionHelioGen(Sampling):
    """Población inicial: mitad por filas (180°, 20°) y mitad aleatoria uniforme, más línea base opcional."""

    def __init__(
        self,
        n0: int,
        n_fijo: int | None = None,
        linea_base: Sequence[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__()
        self.n0 = max(1, int(n0))
        self.n_fijo = n_fijo
        self.linea_base = list(linea_base) if linea_base is not None else None

    def _do(self, problem: ProblemaHelioGen, n_samples: int, random_state: Any = None, **kwargs: Any) -> np.ndarray:
        rng = random_state if random_state is not None else np.random.default_rng()
        n_max = problem.n_max
        celdas = problem.celdas_lista
        n_celdas = len(celdas)
        n_az = len(problem.tabla.azimuts_deg)
        n_inc = len(problem.tabla.inclinaciones_deg)
        n_mod = len(problem.catalogo_ids)

        idx_az_sur = problem.tabla.indice_azimut.get(
            int(min(problem.tabla.azimuts_deg, key=lambda a: abs(int(a) - 180))),
            0,
        )
        idx_inc_20 = problem.tabla.indice_inclinacion.get(
            int(min(problem.tabla.inclinaciones_deg, key=lambda t: abs(int(t) - 20))),
            0,
        )

        # Celdas ordenadas por fila (norte-sur) y columna (este-oeste), espaciadas para filas limpias
        celda_m = problem.terreno.celda_m
        max_ancho_m = max(float(m["ancho_mm"]) for m in problem.escenario["catalogo"]) / 1000.0
        max_largo_proy_m = (max(float(m["largo_mm"]) for m in problem.escenario["catalogo"]) / 1000.0) * math.cos(
            math.radians(20.0)
        )
        sep_filas = float((problem.escenario.get("escenario") or {}).get("separacion_filas_m", 0.5))
        paso_col = max(1, int(math.ceil((max_ancho_m + 0.1) / celda_m)))
        paso_fila = max(1, int(math.ceil((max_largo_proy_m + sep_filas) / celda_m)))

        celdas_filas = [
            (c, f)
            for (c, f) in sorted(celdas, key=lambda cf: (cf[1], cf[0]))
            if (c % paso_col == celdas[0][0] % paso_col) and (f % paso_fila == celdas[0][1] % paso_fila)
        ]
        if len(celdas_filas) < min(n_max, self.n0):
            celdas_filas = sorted(celdas, key=lambda cf: (cf[1], cf[0]))

        X = np.zeros((n_samples, problem.n_var), dtype=int)
        n_por_filas = n_samples // 2
        inicio = 0

        if self.linea_base is not None and n_samples > 0:
            X[0] = codificar_individuo(
                self.linea_base,
                n_max,
                problem.catalogo_ids,
                problem.tabla.indice_azimut,
                problem.tabla.indice_inclinacion,
                celda_defecto=celdas[0],
            )
            inicio = 1

        max_n_inicial = min(n_max, max(self.n0 * 3, 12))
        for k in range(inicio, n_samples):
            crom = np.zeros((n_max, GENES_POR_PANEL), dtype=int)
            es_por_filas = k < n_por_filas

            if self.n_fijo is not None:
                n_activos = min(self.n_fijo, n_max)
            elif es_por_filas:
                n_min_f = max(1, self.n0 - 1)
                n_max_f = max(n_min_f, min(max_n_inicial, len(celdas_filas)))
                n_activos = int(rng.integers(n_min_f, n_max_f + 1))
            else:
                n_activos = int(rng.integers(1, max_n_inicial + 1))

            if es_por_filas:
                modelo_comun = int(rng.integers(0, n_mod))
                desfase = int(rng.integers(0, max(1, len(celdas_filas))))
                for i in range(n_max):
                    c, f = celdas_filas[(i + desfase) % len(celdas_filas)]
                    crom[i] = [1 if i < n_activos else 0, c, f, idx_az_sur, idx_inc_20, modelo_comun]
            else:
                if self.n_fijo is not None:
                    indices_activos = set(range(n_activos))
                else:
                    indices_activos = set(rng.choice(n_max, size=n_activos, replace=False).tolist())
                for i in range(n_max):
                    c, f = celdas[int(rng.integers(0, n_celdas))]
                    crom[i] = [
                        1 if i in indices_activos else 0,
                        c,
                        f,
                        int(rng.integers(0, n_az)),
                        int(rng.integers(0, n_inc)),
                        int(rng.integers(0, n_mod)),
                    ]

            X[k] = crom.reshape(-1)

        return X


class CrucePorPanel(Crossover):
    """Cruce uniforme por bloque de panel (6 genes) con probabilidad 0,9 por pareja."""

    def __init__(self, prob_cruce: float = 0.9, n_fijo: int | None = None) -> None:
        super().__init__(n_parents=2, n_offsprings=2, prob=prob_cruce)
        self.n_fijo = n_fijo

    def _do(self, problem: ProblemaHelioGen, X: np.ndarray, random_state: Any = None, **kwargs: Any) -> np.ndarray:
        rng = random_state if random_state is not None else np.random.default_rng()
        _, n_matings, _ = X.shape
        n_max = problem.n_max
        Q = X.copy()

        for m in range(n_matings):
            p1 = X[0, m].reshape(n_max, GENES_POR_PANEL)
            p2 = X[1, m].reshape(n_max, GENES_POR_PANEL)
            mascara = rng.random(n_max) < 0.5

            h1 = np.where(mascara[:, None], p1, p2)
            h2 = np.where(mascara[:, None], p2, p1)

            if self.n_fijo is not None:
                h1[: self.n_fijo, 0] = 1
                h1[self.n_fijo :, 0] = 0
                h2[: self.n_fijo, 0] = 1
                h2[self.n_fijo :, 0] = 0

            Q[0, m] = h1.reshape(-1)
            Q[1, m] = h2.reshape(-1)

        return Q


class MutacionHelioGen(Mutation):
    """Mutación por gen: posición/orientación/modelo (0,1) y activación (0,05)."""

    def __init__(
        self,
        terreno: TerrenoCuadriculado,
        prob_gen: float = 0.1,
        prob_activacion: float = 0.05,
        n_fijo: int | None = None,
    ) -> None:
        super().__init__(prob=1.0)
        self.prob_gen = float(prob_gen)
        self.prob_activacion = 0.0 if n_fijo is not None else float(prob_activacion)
        self.n_fijo = n_fijo
        self.celdas_lista = sorted(terreno.celdas_candidatas.keys())
        self.vecinos_por_celda = self._construir_vecinos(self.celdas_lista, set(self.celdas_lista))

    @staticmethod
    def _construir_vecinos(
        celdas_lista: list[tuple[int, int]],
        celdas_set: set[tuple[int, int]],
    ) -> dict[tuple[int, int], list[tuple[int, int]]]:
        vecinos: dict[tuple[int, int], list[tuple[int, int]]] = {}
        desplazamientos = [
            (dc, df)
            for dc in (-2, -1, 0, 1, 2)
            for df in (-2, -1, 0, 1, 2)
            if not (dc == 0 and df == 0)
        ]
        for c, f in celdas_lista:
            lista = [(c + dc, f + df) for dc, df in desplazamientos if (c + dc, f + df) in celdas_set]
            vecinos[(c, f)] = lista
        return vecinos

    def _do(self, problem: ProblemaHelioGen, X: np.ndarray, random_state: Any = None, **kwargs: Any) -> np.ndarray:
        rng = random_state if random_state is not None else np.random.default_rng()
        Xp = X.copy()
        n_max = problem.n_max
        n_az = len(problem.tabla.azimuts_deg)
        n_inc = len(problem.tabla.inclinaciones_deg)
        n_mod = len(problem.catalogo_ids)
        n_celdas = len(self.celdas_lista)

        for k in range(len(Xp)):
            crom = Xp[k].reshape(n_max, GENES_POR_PANEL)

            # Mutación de activación (p = 0,05 por gen); nunca deja N = 0 si solo hay 1 activo
            if self.n_fijo is None and self.prob_activacion > 0.0:
                flips = rng.random(n_max) < self.prob_activacion
                for i in np.flatnonzero(flips):
                    if crom[i, 0] == 1 and int(np.sum(crom[:, 0])) <= 1:
                        continue
                    crom[i, 0] = 1 - crom[i, 0]
                if int(np.sum(crom[:, 0])) == 0:
                    crom[int(rng.integers(0, n_max)), 0] = 1

            # Mutación de posición (p = 0,1)
            mut_pos = rng.random(n_max) < self.prob_gen
            for i in np.flatnonzero(mut_pos):
                actual = (int(crom[i, 1]), int(crom[i, 2]))
                vecinos = self.vecinos_por_celda.get(actual)
                if vecinos:
                    nc, nf = vecinos[int(rng.integers(0, len(vecinos)))]
                else:
                    nc, nf = self.celdas_lista[int(rng.integers(0, n_celdas))]
                crom[i, 1] = nc
                crom[i, 2] = nf

            # Mutación de azimut en pasos de ±15° (p = 0,1)
            mut_az = rng.random(n_max) < self.prob_gen
            for i in np.flatnonzero(mut_az):
                paso = -1 if rng.random() < 0.5 else 1
                crom[i, 3] = (int(crom[i, 3]) + paso) % n_az

            # Mutación de inclinación en pasos de ±5° (p = 0,1)
            mut_inc = rng.random(n_max) < self.prob_gen
            for i in np.flatnonzero(mut_inc):
                paso = -1 if rng.random() < 0.5 else 1
                crom[i, 4] = max(0, min(n_inc - 1, int(crom[i, 4]) + paso))

            # Mutación de modelo del catálogo (p = 0,1)
            if n_mod > 1:
                mut_mod = rng.random(n_max) < self.prob_gen
                for i in np.flatnonzero(mut_mod):
                    actual_m = int(crom[i, 5])
                    nuevo_m = int(rng.integers(0, n_mod - 1))
                    if nuevo_m >= actual_m:
                        nuevo_m += 1
                    crom[i, 5] = nuevo_m

            Xp[k] = crom.reshape(-1)

        return Xp


class ReparacionHelioGen(Repair):
    """Repara solapamientos o paneles fuera de zona tras inicialización, cruce y mutación."""

    def __init__(self, n_fijo: int | None = None) -> None:
        super().__init__()
        self.n_fijo = n_fijo
        self._cache: dict[tuple[tuple[int, int, int, int, str], ...], np.ndarray] = {}

    def _do(self, problem: ProblemaHelioGen, X: np.ndarray, **kwargs: Any) -> np.ndarray:
        Xr = X.copy()
        celda_defecto = problem.celdas_lista[0]

        for k in range(len(Xr)):
            paneles = problem.decodificar(Xr[k])
            if self.n_fijo is not None:
                for idx, p in enumerate(paneles):
                    p["a_i"] = 1 if idx < self.n_fijo else 0

            clave = tuple(
                (p["c_i"], p["f_i"], p["phi_i"], p["theta_i"], p["m_i"])
                for p in paneles
                if p["a_i"] == 1
            )
            cacheado = self._cache.get(clave)
            if cacheado is not None:
                Xr[k] = cacheado
                continue

            reparados = reparar(paneles, problem.escenario, problem.terreno)

            # Garantizar N >= 1 si al menos existe una celda candidata
            if not any(p["a_i"] == 1 for p in reparados) and reparados:
                reparados[0]["a_i"] = 1
                reparados[0]["c_i"], reparados[0]["f_i"] = celda_defecto

            cod = codificar_individuo(
                reparados,
                problem.n_max,
                problem.catalogo_ids,
                problem.tabla.indice_azimut,
                problem.tabla.indice_inclinacion,
                celda_defecto=celda_defecto,
            )
            self._cache[clave] = cod
            Xr[k] = cod

        return Xr


class TerminacionEstancamientoFrente(Termination):
    """Detiene NSGA-II al alcanzar generaciones_max o si el frente no cambia en K generaciones."""

    def __init__(self, generaciones_max: int = 200, convergencia_generaciones: int = 30) -> None:
        super().__init__()
        self.generaciones_max = int(generaciones_max)
        self.convergencia_generaciones = int(convergencia_generaciones)
        self._ultimo_frente: tuple[tuple[float, float, float], ...] | None = None
        self._sin_cambio = 0
        self.convergio = False
        self.generacion_convergencia: int | None = None

    @staticmethod
    def _firma_frente_factible(pop: Any) -> tuple[tuple[float, float, float], ...]:
        cv = pop.get("CV")
        F = pop.get("F")
        if cv is None or F is None or len(F) == 0:
            return ()
        mask = cv[:, 0] <= 0.0
        if not np.any(mask):
            return ()
        f_fact = F[mask]
        idx_nd = NonDominatedSorting().do(f_fact, only_non_dominated_front=True)
        nd = f_fact[idx_nd]
        return tuple(sorted((round(float(r[0]), 2), round(float(r[1]), 2), round(float(r[2]), 2)) for r in nd))

    def _update(self, algorithm: Any) -> float:
        n_gen = int(algorithm.n_gen)
        if n_gen >= self.generaciones_max:
            return 1.0

        firma = self._firma_frente_factible(algorithm.pop)
        if firma and firma == self._ultimo_frente:
            self._sin_cambio += 1
        else:
            self._sin_cambio = 0
            self._ultimo_frente = firma
            self.generacion_convergencia = n_gen if firma else None

        if self._sin_cambio >= self.convergencia_generaciones:
            self.convergio = True
            return 1.0

        return min(
            0.99,
            max(
                n_gen / max(1, self.generaciones_max),
                self._sin_cambio / max(1, self.convergencia_generaciones),
            ),
        )


class CallbackHistorialHelioGen(Callback):
    """Registra por generación el frente factible, proporción de factibles y objetivos."""

    def __init__(self, on_generacion: Callable[[dict[str, Any]], None] | None = None) -> None:
        super().__init__()
        self.t_inicio = time.perf_counter()
        self.t_ultimo = self.t_inicio
        self.historial: list[dict[str, Any]] = []
        self.on_generacion = on_generacion

    def notify(self, algorithm: Any, **kwargs: Any) -> None:
        ahora = time.perf_counter()
        pop = algorithm.pop
        cv = pop.get("CV")
        F = pop.get("F")

        n_pob = len(pop)
        mask_fact = (cv[:, 0] <= 0.0) if cv is not None else np.ones(n_pob, dtype=bool)
        n_fact = int(np.sum(mask_fact))
        prop_fact = float(n_fact / n_pob) if n_pob > 0 else 0.0

        frente_objetivos: list[dict[str, float]] = []
        mejores: dict[str, float] | None = None
        promedio: dict[str, float] | None = None

        if n_fact > 0 and F is not None:
            f_fact = F[mask_fact]
            idx_nd = NonDominatedSorting().do(f_fact, only_non_dominated_front=True)
            f_nd = f_fact[idx_nd]
            frente_objetivos = sorted(
                [{"C": float(r[0]), "E": float(-r[1]), "A": float(r[2])} for r in f_nd],
                key=lambda d: d["C"],
            )
            mejores = {
                "C_min": float(np.min(f_fact[:, 0])),
                "E_max": float(np.max(-f_fact[:, 1])),
                "A_min": float(np.min(f_fact[:, 2])),
            }
            promedio = {
                "C_prom": float(np.mean(f_fact[:, 0])),
                "E_prom": float(np.mean(-f_fact[:, 1])),
                "A_prom": float(np.mean(f_fact[:, 2])),
            }
        elif F is not None and len(F) > 0:
            promedio = {
                "C_prom": float(np.mean(F[:, 0])),
                "E_prom": float(np.mean(-F[:, 1])),
                "A_prom": float(np.mean(F[:, 2])),
            }

        registro = {
            "generacion": int(algorithm.n_gen),
            "n_poblacion": n_pob,
            "n_factibles": n_fact,
            "proporcion_factibles": prop_fact,
            "tamano_frente": len(frente_objetivos),
            "frente_objetivos": frente_objetivos,
            "mejores_objetivos": mejores,
            "promedio_objetivos": promedio,
            "tiempo_generacion_s": round(ahora - self.t_ultimo, 4),
            "tiempo_acumulado_s": round(ahora - self.t_inicio, 4),
        }
        self.historial.append(registro)
        if self.on_generacion is not None:
            self.on_generacion(registro)
        self.t_ultimo = ahora
