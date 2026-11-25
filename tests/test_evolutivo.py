"""Pruebas unitarias del motor evolutivo NSGA-II de HelioGen (Fase 3)."""

from __future__ import annotations

import math
import unittest

import numpy as np
from pymoo.core.population import Population

from heliogen.evaluacion import construir_terreno, irradiancia_plano
from heliogen.evolutivo import (
    MutacionHelioGen,
    ProblemaHelioGen,
    ReparacionHelioGen,
    cargar_parametros_nsga2,
    codificar_individuo,
    comparador_torneo_nsga2,
    estimar_N0,
    evolucionar_n_fijo,
    evolucionar_nsga2,
)
from tests.test_evaluacion import _escenario_base_prueba


def _domina(a: dict, b: dict) -> bool:
    """Fórmula (29): X domina a Y en [C(X), -E(X), A(X)]."""
    mejor_o_igual = a["C"] <= b["C"] and a["E"] >= b["E"] and a["A"] <= b["A"]
    estricto = a["C"] < b["C"] or a["E"] > b["E"] or a["A"] < b["A"]
    return mejor_o_igual and estricto


class TestEvolutivoFase3(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # Caso 1 de verificación (03-implementacion.md §4): terreno rectangular sin obstáculos,
        # demanda moderada (6.0 kWh/día) y catálogo completo de 4 modelos.
        cls.esc_caso1 = _escenario_base_prueba(d_dia=6.0, con_obstaculo_sur=False, tamano_terreno_m=6.0)
        cls.terreno_caso1 = construir_terreno(cls.esc_caso1)
        cls.tabla_caso1 = irradiancia_plano(cls.esc_caso1, cls.terreno_caso1)

    def test_parametros_adoptados_se_cargan_de_base_conocimiento(self) -> None:
        params = cargar_parametros_nsga2()
        self.assertEqual(params["poblacion"], 100)
        self.assertEqual(params["generaciones_max"], 200)
        self.assertEqual(params["torneo"], 3)
        self.assertAlmostEqual(params["cruce"], 0.9)
        self.assertAlmostEqual(params["mutacion_gen"], 0.1)
        self.assertAlmostEqual(params["mutacion_activacion"], 0.05)
        self.assertEqual(params["convergencia_generaciones"], 30)

    def test_estimar_n0_y_corrida_n_fijo(self) -> None:
        n0 = estimar_N0(self.esc_caso1, self.tabla_caso1, self.terreno_caso1)

        # Comprobar fórmula (4) directa con el panel de referencia 450 Wp orientado a (180°, 20°)
        i_az = self.tabla_caso1.indice_azimut[180]
        i_inc = self.tabla_caso1.indice_inclinacion[20]
        e0_ref = self.tabla_caso1.e0_por_modelo["TRI-NEG9RC27-450"][i_az, i_inc, :]
        d_dia = float(self.esc_caso1["perfil_demanda"]["D_dia_kWh_dia"])
        ratios = []
        for m in range(1, 13):
            e_m = float(np.sum(e0_ref[self.tabla_caso1.meses == m]))
            d_m = d_dia * float(self.tabla_caso1.dias_por_mes[m])
            ratios.append((e_m / d_m, d_m, e_m))
        _, d_peor, e_peor = min(ratios, key=lambda t: t[0])
        n0_esperado = math.ceil(d_peor / e_peor)

        self.assertEqual(n0, n0_esperado)
        self.assertGreaterEqual(n0, 1)

        res_fijo = evolucionar_n_fijo(
            self.esc_caso1,
            parametros={"poblacion": 24, "generaciones_max": 5},
            semilla=7,
            tabla_irradiancia=self.tabla_caso1,
            terreno=self.terreno_caso1,
        )
        self.assertEqual(res_fijo["N0"], n0)
        self.assertEqual(res_fijo["N_fijo"], n0)
        self.assertTrue(res_fijo["existe_factible"])
        for sol in res_fijo["frente_pareto"]:
            self.assertEqual(sol["N"], n0)
            self.assertTrue(sol["factible"])

    def test_operadores_torneo_mutacion_y_reparacion(self) -> None:
        problema = ProblemaHelioGen(self.esc_caso1, self.terreno_caso1, self.tabla_caso1)
        catalogo_ids = problema.catalogo_ids

        # Torneo tamaño 3: debe preferir al individuo factible sobre dos infactibles
        pop = Population.new("X", np.zeros((3, problema.n_var), dtype=int))
        pop[0].CV = np.array([1.2])
        pop[0].set("rank", 0)
        pop[0].set("crowding", 1.0)
        pop[1].CV = np.array([0.0])
        pop[1].set("rank", 1)
        pop[1].set("crowding", 0.5)
        pop[2].CV = np.array([0.4])
        pop[2].set("rank", 0)
        pop[2].set("crowding", 2.0)

        ganador = comparador_torneo_nsga2(pop, np.array([[0, 1, 2]]), random_state=np.random.default_rng(1))
        self.assertEqual(int(ganador[0, 0]), 1)

        # Mutación respeta n_fijo sin alterar activación
        mut_fijo = MutacionHelioGen(self.terreno_caso1, prob_gen=0.5, prob_activacion=0.5, n_fijo=3)
        vec = codificar_individuo(
            [
                {"a_i": 1, "c_i": 6, "f_i": 6, "phi_i": 180, "theta_i": 20, "m_i": catalogo_ids[0]},
                {"a_i": 1, "c_i": 10, "f_i": 6, "phi_i": 180, "theta_i": 20, "m_i": catalogo_ids[0]},
                {"a_i": 1, "c_i": 14, "f_i": 6, "phi_i": 180, "theta_i": 20, "m_i": catalogo_ids[0]},
            ],
            problema.n_max,
            catalogo_ids,
            self.tabla_caso1.indice_azimut,
            self.tabla_caso1.indice_inclinacion,
        )
        mutado = mut_fijo._do(problema, vec[None, :], random_state=np.random.default_rng(10))
        paneles_mut = problema.decodificar(mutado[0])
        self.assertEqual(sum(p["a_i"] for p in paneles_mut), 3)

        # Reparación corrige solapamiento en cromosoma
        vec_solapado = codificar_individuo(
            [
                {"a_i": 1, "c_i": 10, "f_i": 10, "phi_i": 180, "theta_i": 20, "m_i": catalogo_ids[0]},
                {"a_i": 1, "c_i": 10, "f_i": 10, "phi_i": 180, "theta_i": 20, "m_i": catalogo_ids[0]},
            ],
            problema.n_max,
            catalogo_ids,
            self.tabla_caso1.indice_azimut,
            self.tabla_caso1.indice_inclinacion,
        )
        rep = ReparacionHelioGen()
        vec_rep = rep._do(problema, vec_solapado[None, :])[0]
        ev_rep = problema.evaluar_vector(vec_rep)
        self.assertTrue(ev_rep["factibilidad"]["espacial"])
        self.assertEqual(ev_rep["factibilidad"]["V_espacial"], 0.0)

    def test_caso_1_verificacion_nsga2_n_variable(self) -> None:
        # Ejecución completa con los parámetros adoptados (03-implementacion.md §2)
        res = evolucionar_nsga2(
            self.esc_caso1,
            semilla=42,
            tabla_irradiancia=self.tabla_caso1,
            terreno=self.terreno_caso1,
        )

        frente = res["frente_pareto"]
        self.assertTrue(res["existe_factible"])
        self.assertGreater(len(frente), 1, "El frente de Pareto del Caso 1 debe tener > 1 solución no dominada.")

        # Toda solución del frente debe ser factible y cumplir R_peor >= 1
        for sol in frente:
            self.assertTrue(sol["factible"])
            self.assertGreaterEqual(sol["R_peor"], 1.0)
            self.assertGreaterEqual(sol["N"], 1)
            self.assertLessEqual(sol["N"], res["N_max"])

        # Verificar no dominancia mutua formal en [C, -E, A]
        for i, s1 in enumerate(frente):
            for j, s2 in enumerate(frente):
                if i != j:
                    self.assertFalse(_domina(s1, s2))

        # Verificar registro de evolución por generación
        historial = res["historial"]
        self.assertGreaterEqual(len(historial), 1)
        self.assertLessEqual(res["generaciones_ejecutadas"], 200)
        for gen in historial:
            self.assertIn("proporcion_factibles", gen)
            self.assertIn("frente_objetivos", gen)
            self.assertIn("tamano_frente", gen)
            self.assertGreaterEqual(gen["proporcion_factibles"], 0.0)
            self.assertLessEqual(gen["proporcion_factibles"], 1.0)


if __name__ == "__main__":
    unittest.main()
