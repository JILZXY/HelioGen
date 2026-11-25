"""Gestor de ejecuciones locales de NSGA-II con persistencia en disco."""

from __future__ import annotations

import copy
import json
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from heliogen.evolutivo import cargar_parametros_nsga2, evolucionar_n_fijo, evolucionar_nsga2


def _a_json_seguro(obj: Any) -> Any:
    """Convierte recursivamente tipos numéricos NumPy o tuplas a tipos JSON estándar."""
    if isinstance(obj, dict):
        return {str(k): _a_json_seguro(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_a_json_seguro(v) for v in obj]
    if hasattr(obj, "item") and callable(obj.item):
        return obj.item()
    return obj


def _guardar_json_atomico(destino: Path, contenido: dict[str, Any]) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    temporal = destino.with_suffix(destino.suffix + ".tmp")
    temporal.write_text(
        json.dumps(_a_json_seguro(contenido), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    os.replace(temporal, destino)


def _construir_metricas(resultado: dict[str, Any]) -> dict[str, Any]:
    """Extrae las métricas resumen requeridas por GET /api/ejecuciones/{id}."""
    frente = resultado.get("frente_pareto") or []
    historial = resultado.get("historial") or []

    r_peores = [float(s["R_peor"]) for s in frente if s.get("R_peor") is not None]
    prop_fact_final = float(historial[-1]["proporcion_factibles"]) if historial else 0.0

    return {
        "R_peor_min": min(r_peores) if r_peores else None,
        "R_peor_max": max(r_peores) if r_peores else None,
        "proporcion_factibles_final": prop_fact_final,
        "tamano_frente": len(frente),
        "tiempo_total_s": resultado.get("tiempo_total_s"),
        "evaluaciones_unicas": resultado.get("evaluaciones_unicas"),
        "generaciones_ejecutadas": resultado.get("generaciones_ejecutadas"),
        "convergio": resultado.get("convergio"),
    }


class GestorEjecuciones:
    """Coordina ejecuciones asíncronas o síncronas de NSGA-II y las persiste por escenario."""

    def __init__(
        self,
        directorio_escenarios: str | Path,
        ruta_base_conocimiento: str | Path | None = None,
        max_workers: int = 2,
    ) -> None:
        self.directorio_escenarios = Path(directorio_escenarios)
        self.ruta_base_conocimiento = Path(ruta_base_conocimiento) if ruta_base_conocimiento else None
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="heliogen-nsga2")
        self._lock = threading.Lock()
        self._ejecuciones: dict[str, dict[str, Any]] = {}

    def _ruta_archivo_ejecucion(self, escenario_id: str, ejecucion_id: str) -> Path:
        return self.directorio_escenarios / escenario_id / "ejecuciones" / f"{ejecucion_id}.json"

    def _actualizar_estado(self, ejecucion_id: str, datos: dict[str, Any]) -> None:
        copia = copy.deepcopy(_a_json_seguro(datos))
        with self._lock:
            self._ejecuciones[ejecucion_id] = copia
        ruta = self._ruta_archivo_ejecucion(copia["escenario_id"], ejecucion_id)
        _guardar_json_atomico(ruta, copia)

    def _correr_nsga2(
        self,
        ejecucion_id: str,
        escenario: dict[str, Any],
        escenario_id: str,
        parametros: dict[str, Any] | None,
        semilla: int | None,
        modo: str,
    ) -> dict[str, Any]:
        with self._lock:
            registro = copy.deepcopy(self._ejecuciones[ejecucion_id])
        params_base = cargar_parametros_nsga2(
            escenario,
            ruta_base=self.ruta_base_conocimiento,
        ) if self.ruta_base_conocimiento and self.ruta_base_conocimiento.is_file() else cargar_parametros_nsga2(escenario)
        if parametros:
            params_base.update(parametros)
        gen_max = int(params_base.get("generaciones_max", 200))

        registro["estado"] = "ejecutando"
        registro["fecha_inicio"] = datetime.now(timezone.utc).isoformat()
        registro["parametros_usados"] = params_base
        registro["progreso"] = {
            "generacion_actual": 0,
            "generaciones_max": gen_max,
            "proporcion_factibles": 0.0,
            "n_factibles": 0,
            "tamano_frente": 0,
            "porcentaje": 0.0,
        }
        self._actualizar_estado(ejecucion_id, registro)

        def _al_completar_generacion(reg_gen: dict[str, Any]) -> None:
            gen_actual = int(reg_gen["generacion"])
            with self._lock:
                en_mem = self._ejecuciones.get(ejecucion_id)
                if en_mem is not None:
                    en_mem["historial"].append(copy.deepcopy(_a_json_seguro(reg_gen)))
                    en_mem["progreso"] = {
                        "generacion_actual": gen_actual,
                        "generaciones_max": gen_max,
                        "proporcion_factibles": float(reg_gen["proporcion_factibles"]),
                        "n_factibles": int(reg_gen["n_factibles"]),
                        "tamano_frente": int(reg_gen["tamano_frente"]),
                        "porcentaje": round(min(100.0, (gen_actual / max(1, gen_max)) * 100.0), 1),
                    }

        try:
            if modo == "n_fijo":
                res = evolucionar_n_fijo(
                    escenario=escenario,
                    parametros=parametros,
                    semilla=semilla,
                    on_generacion=_al_completar_generacion,
                )
            else:
                res = evolucionar_nsga2(
                    escenario=escenario,
                    parametros=parametros,
                    semilla=semilla,
                    on_generacion=_al_completar_generacion,
                )

            gens_final = int(res["generaciones_ejecutadas"])
            prop_final = float(res["historial"][-1]["proporcion_factibles"]) if res["historial"] else 0.0
            n_fact_final = int(res["historial"][-1]["n_factibles"]) if res["historial"] else 0
            registro.update(
                {
                    "estado": "completado",
                    "fecha_fin": datetime.now(timezone.utc).isoformat(),
                    "existe_factible": res["existe_factible"],
                    "frente_pareto": res["frente_pareto"],
                    "diagnostico_infactibilidad": res["diagnostico_infactibilidad"],
                    "historial": res["historial"],
                    "metricas": _construir_metricas(res),
                    "progreso": {
                        "generacion_actual": gens_final,
                        "generaciones_max": gen_max,
                        "proporcion_factibles": prop_final,
                        "n_factibles": n_fact_final,
                        "tamano_frente": len(res["frente_pareto"]),
                        "porcentaje": 100.0,
                    },
                    "N0": res["N0"],
                    "N_max": res["N_max"],
                    "N_fijo": res["N_fijo"],
                    "generacion_convergencia": res["generacion_convergencia"],
                    "parametros_usados": res["parametros_usados"],
                    "error": None,
                }
            )
        except Exception as exc:  # pragma: no cover - protección ante fallos en hilo
            registro.update(
                {
                    "estado": "error",
                    "fecha_fin": datetime.now(timezone.utc).isoformat(),
                    "error": str(exc),
                }
            )

        self._actualizar_estado(ejecucion_id, registro)
        return copy.deepcopy(registro)

    def lanzar_ejecucion(
        self,
        escenario: dict[str, Any],
        escenario_id: str,
        parametros: dict[str, Any] | None = None,
        semilla: int | None = 42,
        modo: str = "n_variable",
        sincrono: bool = False,
    ) -> dict[str, Any]:
        """Registra una ejecución de NSGA-II y la lanza en segundo plano (o síncrona)."""
        if modo not in ("n_variable", "n_fijo"):
            raise ValueError(f"Modo de ejecución inválido: {modo!r}. Usa 'n_variable' o 'n_fijo'.")

        ejecucion_id = uuid.uuid4().hex[:12]
        registro_inicial: dict[str, Any] = {
            "id": ejecucion_id,
            "escenario_id": escenario_id,
            "modo": modo,
            "estado": "pendiente",
            "fecha_creacion": datetime.now(timezone.utc).isoformat(),
            "parametros_solicitados": copy.deepcopy(parametros) if parametros else {},
            "semilla": semilla,
            "frente_pareto": [],
            "historial": [],
            "metricas": None,
            "error": None,
        }
        self._actualizar_estado(ejecucion_id, registro_inicial)

        if sincrono:
            return self._correr_nsga2(ejecucion_id, escenario, escenario_id, parametros, semilla, modo)

        self._executor.submit(
            self._correr_nsga2,
            ejecucion_id,
            copy.deepcopy(escenario),
            escenario_id,
            copy.deepcopy(parametros) if parametros else None,
            semilla,
            modo,
        )
        return copy.deepcopy(registro_inicial)

    def obtener_ejecucion(self, ejecucion_id: str) -> dict[str, Any] | None:
        """Recupera una ejecución por su ID desde memoria o desde disco."""
        with self._lock:
            if ejecucion_id in self._ejecuciones:
                return copy.deepcopy(self._ejecuciones[ejecucion_id])

        if not self.directorio_escenarios.exists():
            return None

        for carpeta in self.directorio_escenarios.iterdir():
            archivo = carpeta / "ejecuciones" / f"{ejecucion_id}.json"
            if carpeta.is_dir() and archivo.is_file():
                datos = json.loads(archivo.read_text(encoding="utf-8"))
                with self._lock:
                    self._ejecuciones[ejecucion_id] = datos
                return copy.deepcopy(datos)
        return None

    def listar_ejecuciones(self, escenario_id: str) -> list[dict[str, Any]]:
        """Lista las ejecuciones almacenadas para un escenario ordenadas por fecha descendente."""
        carpeta = self.directorio_escenarios / escenario_id / "ejecuciones"
        por_id: dict[str, dict[str, Any]] = {}
        if carpeta.is_dir():
            for archivo in carpeta.glob("*.json"):
                datos = json.loads(archivo.read_text(encoding="utf-8"))
                por_id[datos["id"]] = datos

        with self._lock:
            for eid, datos in self._ejecuciones.items():
                if datos.get("escenario_id") == escenario_id:
                    por_id[eid] = copy.deepcopy(datos)

        return sorted(por_id.values(), key=lambda d: d.get("fecha_creacion", ""), reverse=True)
