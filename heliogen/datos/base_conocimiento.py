"""Carga y validación de integridad de la base de conocimientos y escenarios de HelioGen."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

CLASES_ZONA_VALIDAS = {"permitida", "condicionada", "prohibida"}
CLASES_CANDIDATAS_VALIDAS = {"permitida", "condicionada"}
CALIDADES_TARIFA_VALIDAS = {"medido", "estimado"}


class ErrorIntegridadDatos(ValueError):
    """Error lanzado cuando un archivo de base de conocimientos o escenario incumple una regla de integridad."""


def _es_numero(valor: Any) -> bool:
    """Retorna True si el valor es int o float (excluyendo bool)."""
    return isinstance(valor, (int, float)) and not isinstance(valor, bool)


def _es_texto_valido(valor: Any) -> bool:
    """Retorna True si el valor es una cadena no vacía."""
    return isinstance(valor, str) and bool(valor.strip())


def _validar_numero_positivo(item: dict[str, Any], campo: str, contexto: str) -> None:
    """Valida que un campo exista, no sea nulo y sea estrictamente mayor a cero."""
    if campo not in item or item[campo] is None:
        raise ErrorIntegridadDatos(f"{contexto}: falta el campo obligatorio '{campo}'.")
    if not _es_numero(item[campo]) or item[campo] <= 0:
        raise ErrorIntegridadDatos(
            f"{contexto}: '{campo}' debe ser un número positivo (recibido: {item[campo]!r})."
        )


def _validar_catalogo(datos: dict[str, Any]) -> set[str]:
    """Valida el catálogo de paneles y devuelve los IDs válidos."""
    catalogo = datos.get("catalogo")
    if catalogo is None:
        catalogo = datos.get("modelo_panel")

    if not isinstance(catalogo, list) or not catalogo:
        raise ErrorIntegridadDatos(
            "Catálogo inválido: la base de conocimientos debe incluir una lista no vacía en 'catalogo'."
        )

    ids_catalogo: set[str] = set()
    for idx, modelo in enumerate(catalogo):
        if not isinstance(modelo, dict):
            raise ErrorIntegridadDatos(f"Catálogo[{idx}]: cada modelo debe ser un objeto JSON.")

        modelo_id = modelo.get("id")
        if not _es_texto_valido(modelo_id):
            raise ErrorIntegridadDatos(f"Catálogo[{idx}]: falta un 'id' de modelo válido.")

        ctx = f"Panel '{modelo_id}'"

        # Regla estricta de ficha técnica (02-datos-catalogo.md §§1, 4): sin los 6 datos mínimos no entra al catálogo.
        if "NOCT_C" not in modelo or modelo["NOCT_C"] is None:
            raise ErrorIntegridadDatos(
                f"{ctx}: falta el campo obligatorio 'NOCT_C' (no se estima ni se inventa)."
            )
        if not _es_numero(modelo["NOCT_C"]) or modelo["NOCT_C"] <= 0:
            raise ErrorIntegridadDatos(
                f"{ctx}: 'NOCT_C' debe ser un número positivo (recibido: {modelo['NOCT_C']!r})."
            )

        for campo in ("P_STC_W", "largo_mm", "ancho_mm", "eficiencia", "precio_ref_MXN"):
            _validar_numero_positivo(modelo, campo, ctx)

        if "coef_temp_Pmax_pct_C" not in modelo or modelo["coef_temp_Pmax_pct_C"] is None:
            raise ErrorIntegridadDatos(f"{ctx}: falta el campo obligatorio 'coef_temp_Pmax_pct_C'.")
        if not _es_numero(modelo["coef_temp_Pmax_pct_C"]):
            raise ErrorIntegridadDatos(
                f"{ctx}: 'coef_temp_Pmax_pct_C' debe ser numérico (recibido: {modelo['coef_temp_Pmax_pct_C']!r})."
            )

        for campo_texto in ("fuente", "fecha"):
            if not _es_texto_valido(modelo.get(campo_texto)):
                raise ErrorIntegridadDatos(f"{ctx}: falta el campo obligatorio '{campo_texto}'.")

        ids_catalogo.add(modelo_id)

    return ids_catalogo


def _validar_regla_1_paneles_activos(datos: dict[str, Any], ids_catalogo: set[str]) -> None:
    """Regla 1: todo panel activo debe referenciar un modelo existente en el catálogo."""
    for clave in ("paneles", "configuracion", "individuos"):
        coleccion = datos.get(clave)
        if coleccion is None:
            continue
        if not isinstance(coleccion, list):
            raise ErrorIntegridadDatos(f"Regla 1: '{clave}' debe ser una lista.")

        for idx, elem in enumerate(coleccion):
            if not isinstance(elem, dict):
                raise ErrorIntegridadDatos(f"Regla 1: '{clave}[{idx}]' debe ser un objeto.")
            subpaneles = elem.get("paneles") if isinstance(elem.get("paneles"), list) else [elem]
            for j, panel in enumerate(subpaneles):
                if not isinstance(panel, dict):
                    raise ErrorIntegridadDatos(f"Regla 1: panel inválido en '{clave}[{idx}][{j}]'.")
                if "a_i" in panel:
                    activo = panel["a_i"] == 1
                elif "activo" in panel:
                    activo = bool(panel["activo"])
                else:
                    activo = True

                if not activo:
                    continue

                modelo_id = panel.get("modelo_id") if "modelo_id" in panel else panel.get("m_i")
                if not _es_texto_valido(modelo_id) or modelo_id not in ids_catalogo:
                    raise ErrorIntegridadDatos(
                        f"Regla 1 incumplida en '{clave}[{idx}]': el panel activo referencia el modelo "
                        f"{modelo_id!r}, que no existe en el catálogo."
                    )


def _validar_regla_2_celdas_y_zonas(datos: dict[str, Any]) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Regla 2: toda celda candidata debe pertenecer a una zona permitida o condicionada."""
    zonas = datos.get("zona_terreno")
    zonas_por_id: dict[str, dict[str, Any]] = {}
    lista_zonas: list[dict[str, Any]] = []

    if zonas is not None:
        if not isinstance(zonas, list):
            raise ErrorIntegridadDatos("Regla 2: 'zona_terreno' debe ser una lista.")
        for idx, zona in enumerate(zonas):
            if not isinstance(zona, dict):
                raise ErrorIntegridadDatos(f"Regla 2: 'zona_terreno[{idx}]' debe ser un objeto.")
            clase = zona.get("clase")
            if clase not in CLASES_ZONA_VALIDAS:
                raise ErrorIntegridadDatos(
                    f"Regla 2 incumplida en 'zona_terreno[{idx}]': clase {clase!r} inválida "
                    f"(permitidas: {sorted(CLASES_ZONA_VALIDAS)})."
                )
            if _es_texto_valido(zona.get("id")):
                zonas_por_id[zona["id"]] = zona
            lista_zonas.append(zona)

    candidatas = datos.get("colocacion_candidata")
    if candidatas is not None:
        if not isinstance(candidatas, list):
            raise ErrorIntegridadDatos("Regla 2: 'colocacion_candidata' debe ser una lista.")
        for idx, celda in enumerate(candidatas):
            if not isinstance(celda, dict):
                raise ErrorIntegridadDatos(f"Regla 2: 'colocacion_candidata[{idx}]' debe ser un objeto.")
            clase_celda = celda.get("clase_celda")
            if clase_celda not in CLASES_CANDIDATAS_VALIDAS:
                raise ErrorIntegridadDatos(
                    f"Regla 2 incumplida en 'colocacion_candidata[{idx}]': una celda candidata debe ser "
                    f"'permitida' o 'condicionada' (recibido: {clase_celda!r})."
                )

    return zonas_por_id, lista_zonas


def _validar_regla_3_obstaculos_protegidos(
    datos: dict[str, Any],
    zonas_por_id: dict[str, dict[str, Any]],
    lista_zonas: list[dict[str, Any]],
) -> None:
    """Regla 3: todo obstáculo protegido debe estar clasificado como zona prohibida."""
    obstaculos = datos.get("obstaculo")
    if obstaculos is None:
        return
    if not isinstance(obstaculos, list):
        raise ErrorIntegridadDatos("Regla 3: 'obstaculo' debe ser una lista.")

    for idx, obs in enumerate(obstaculos):
        if not isinstance(obs, dict):
            raise ErrorIntegridadDatos(f"Regla 3: 'obstaculo[{idx}]' debe ser un objeto.")
        if obs.get("protegido") is not True:
            continue

        obs_id = obs.get("id", f"obstaculo[{idx}]")
        if "clase" in obs and obs["clase"] != "prohibida":
            raise ErrorIntegridadDatos(
                f"Regla 3 incumplida en '{obs_id}': todo obstáculo protegido debe clasificarse "
                f"como zona 'prohibida' (recibido: {obs['clase']!r})."
            )

        if "zona_id" in obs and obs["zona_id"] is not None:
            zona = zonas_por_id.get(obs["zona_id"])
            if zona is None or zona.get("clase") != "prohibida":
                clase_zona = zona.get("clase") if zona else None
                raise ErrorIntegridadDatos(
                    f"Regla 3 incumplida en '{obs_id}': su zona asociada '{obs['zona_id']}' "
                    f"debe existir y tener clase 'prohibida' (actual: {clase_zona!r})."
                )

        if "poligono_latlon" in obs and obs["poligono_latlon"] is not None:
            for zona in lista_zonas:
                if zona.get("poligono_latlon") == obs["poligono_latlon"] and zona.get("clase") != "prohibida":
                    raise ErrorIntegridadDatos(
                        f"Regla 3 incumplida en '{obs_id}': la zona coincidente debe tener clase 'prohibida'."
                    )


def _parsear_timestamp(registro: dict[str, Any]) -> datetime | None:
    """Extrae un datetime ISO si el registro horario incluye marca temporal."""
    for clave in ("timestamp", "fecha_hora", "datetime"):
        val = registro.get(clave)
        if _es_texto_valido(val):
            try:
                return datetime.fromisoformat(val.replace("Z", "+00:00"))
            except ValueError:
                return None
    return None


def _es_hora_faltante(registro: Any) -> bool:
    """Determina si un registro horario carece de datos meteorológicos válidos."""
    if registro is None:
        return True
    if not isinstance(registro, dict):
        return False
    if registro.get("faltante") is True:
        return True
    for campo in ("GHI", "ALLSKY_SFC_SW_DWN", "ghi", "T2M", "temp_amb"):
        if campo in registro and registro[campo] is None:
            return True
    return False


def _validar_regla_4_serie_meteorologica(datos: dict[str, Any]) -> None:
    """Regla 4: la serie meteorológica debe cubrir el año completo sin huecos > 24 h seguidas."""
    serie = datos.get("serie_meteorologica")
    if serie is None:
        return
    if not isinstance(serie, dict):
        raise ErrorIntegridadDatos("Regla 4: 'serie_meteorologica' debe ser un objeto JSON.")
    if serie.get("incompleto") is True:
        raise ErrorIntegridadDatos(
            "Regla 4 incumplida: la serie meteorológica está marcada como incompleta y no puede usarse."
        )
    if _es_numero(serie.get("hueco_max_horas")) and serie["hueco_max_horas"] > 24:
        raise ErrorIntegridadDatos(
            f"Regla 4 incumplida: la serie meteorológica tiene un hueco de {serie['hueco_max_horas']} h (> 24 h)."
        )

    horas = serie.get("horas")
    if not isinstance(horas, list) or len(horas) < 8760:
        total = len(horas) if isinstance(horas, list) else 0
        raise ErrorIntegridadDatos(
            f"Regla 4 incumplida: la serie meteorológica debe cubrir el año completo (>= 8760 horas; tiene {total})."
        )

    hueco_consecutivo = 0
    ts_anterior: datetime | None = None
    for registro in horas:
        if _es_hora_faltante(registro):
            hueco_consecutivo += 1
            if hueco_consecutivo > 24:
                raise ErrorIntegridadDatos(
                    "Regla 4 incumplida: la serie meteorológica presenta un hueco mayor a 24 horas seguidas."
                )
        else:
            hueco_consecutivo = 0

        if isinstance(registro, dict):
            ts_actual = _parsear_timestamp(registro)
            if ts_actual is not None and ts_anterior is not None:
                delta_horas = (ts_actual - ts_anterior).total_seconds() / 3600.0
                if delta_horas > 24:
                    raise ErrorIntegridadDatos(
                        f"Regla 4 incumplida: salto temporal de {delta_horas:.1f} h (> 24 h) en la serie meteorológica."
                    )
            if ts_actual is not None:
                ts_anterior = ts_actual


def _validar_regla_5_tarifas(datos: dict[str, Any]) -> None:
    """Regla 5: toda tarifa debe llevar su fuente, su fecha y su calidad."""
    reglas = datos.get("regla_costo")
    if reglas is not None:
        if not isinstance(reglas, list):
            raise ErrorIntegridadDatos("Regla 5: 'regla_costo' debe ser una lista.")
        for idx, tarifa in enumerate(reglas):
            if not isinstance(tarifa, dict):
                raise ErrorIntegridadDatos(f"Regla 5: 'regla_costo[{idx}]' debe ser un objeto.")
            concepto = tarifa.get("concepto", f"regla_costo[{idx}]")
            monto = tarifa.get("tarifa_MXN")
            if not _es_numero(monto) or monto < 0:
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa '{concepto}': 'tarifa_MXN' debe ser >= 0."
                )
            for campo in ("fuente", "fecha"):
                if not _es_texto_valido(tarifa.get(campo)):
                    raise ErrorIntegridadDatos(
                        f"Regla 5 incumplida en tarifa '{concepto}': falta el campo obligatorio '{campo}'."
                    )
            calidad = tarifa.get("calidad")
            if calidad not in CALIDADES_TARIFA_VALIDAS:
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa '{concepto}': 'calidad' debe ser 'medido' o 'estimado' "
                    f"(recibido: {calidad!r})."
                )

    reglas_est = datos.get("reglas_costo_estimadas")
    if reglas_est is not None:
        if not isinstance(reglas_est, list):
            raise ErrorIntegridadDatos("Regla 5: 'reglas_costo_estimadas' debe ser una lista.")
        tiene_meta_raiz = _es_texto_valido(datos.get("documento")) or _es_texto_valido(datos.get("nota"))
        for idx, tarifa in enumerate(reglas_est):
            if not isinstance(tarifa, dict):
                raise ErrorIntegridadDatos(f"Regla 5: 'reglas_costo_estimadas[{idx}]' debe ser un objeto.")
            if not _es_texto_valido(tarifa.get("concepto")):
                raise ErrorIntegridadDatos(f"Regla 5 incumplida en 'reglas_costo_estimadas[{idx}]': falta 'concepto'.")
            concepto = tarifa["concepto"]
            monto = tarifa.get("tarifa_MXN")
            if not _es_numero(monto) or monto < 0:
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa estimada '{concepto}': 'tarifa_MXN' debe ser >= 0."
                )
            if not _es_texto_valido(tarifa.get("unidad")):
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa estimada '{concepto}': falta 'unidad'."
                )
            if tarifa.get("calidad") not in CALIDADES_TARIFA_VALIDAS:
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa estimada '{concepto}': 'calidad' inválida."
                )
            for campo in ("fuente", "fecha"):
                if campo in tarifa and not _es_texto_valido(tarifa[campo]):
                    raise ErrorIntegridadDatos(
                        f"Regla 5 incumplida en tarifa estimada '{concepto}': '{campo}' no puede estar vacío."
                    )
            if ("fuente" not in tarifa or "fecha" not in tarifa) and not tiene_meta_raiz:
                raise ErrorIntegridadDatos(
                    f"Regla 5 incumplida en tarifa estimada '{concepto}': faltan 'fuente' y 'fecha' de respaldo."
                )


def _validar_fuente_y_fecha(entidad: dict[str, Any], contexto: str) -> None:
    """Valida que una entidad de escenario registre fuente y fecha de origen."""
    if not _es_texto_valido(entidad.get("fuente")):
        raise ErrorIntegridadDatos(f"{contexto}: falta el campo obligatorio 'fuente'.")
    fecha = entidad.get("fecha") or entidad.get("fecha_consulta") or entidad.get("fecha_descarga")
    if not _es_texto_valido(fecha):
        raise ErrorIntegridadDatos(f"{contexto}: falta el campo obligatorio 'fecha'.")


def _validar_regla_6_escenario(datos: dict[str, Any], requerir_serie: bool = True) -> None:
    """Regla 6: un escenario activo debe referenciar sitio, serie meteorológica, demanda y costos."""
    escenario = datos.get("escenario")
    if escenario is None:
        return
    if not isinstance(escenario, dict):
        raise ErrorIntegridadDatos("Regla 6: 'escenario' debe ser un objeto JSON.")

    esta_activo = escenario.get("id") is not None or escenario.get("sitio_id") is not None
    if not esta_activo:
        return

    sitio = datos.get("sitio")
    if not isinstance(sitio, dict) or not sitio:
        raise ErrorIntegridadDatos("Regla 6 incumplida: el escenario activo no tiene 'sitio' definido.")
    _validar_fuente_y_fecha(sitio, "Regla 6 (sitio)")
    if escenario.get("sitio_id") is not None and sitio.get("id") is not None:
        if escenario["sitio_id"] != sitio["id"]:
            raise ErrorIntegridadDatos(
                f"Regla 6 incumplida: 'escenario.sitio_id' ({escenario['sitio_id']!r}) "
                f"no coincide con 'sitio.id' ({sitio['id']!r})."
            )

    if requerir_serie and datos.get("serie_meteorologica") is None:
        raise ErrorIntegridadDatos(
            "Regla 6 incumplida: el escenario activo requiere una 'serie_meteorologica'."
        )
    demanda = datos.get("perfil_demanda")
    if not isinstance(demanda, dict) or demanda.get("D_dia_kWh_dia") is None:
        raise ErrorIntegridadDatos(
            "Regla 6 incumplida: el escenario activo requiere un 'perfil_demanda' con 'D_dia_kWh_dia'."
        )
    if not _es_numero(demanda["D_dia_kWh_dia"]) or demanda["D_dia_kWh_dia"] <= 0:
        raise ErrorIntegridadDatos(
            f"Regla 6 incumplida: 'D_dia_kWh_dia' debe ser positivo (recibido: {demanda['D_dia_kWh_dia']!r})."
        )
    _validar_fuente_y_fecha(demanda, "Regla 6 (perfil_demanda)")

    for idx, zona in enumerate(datos.get("zona_terreno") or []):
        _validar_fuente_y_fecha(zona, f"Regla 6 (zona_terreno[{idx}])")
    for idx, obs in enumerate(datos.get("obstaculo") or []):
        _validar_fuente_y_fecha(obs, f"Regla 6 (obstaculo[{idx}])")

    tiene_costos = bool(datos.get("regla_costo")) or bool(datos.get("reglas_costo_estimadas"))
    if not tiene_costos:
        raise ErrorIntegridadDatos(
            "Regla 6 incumplida: el escenario activo requiere un conjunto de reglas de costo."
        )


def validar_integridad(datos: dict[str, Any], requerir_serie: bool = True) -> bool:
    """Valida la base de conocimientos o escenario contra las 6 reglas de integridad de 02-datos-catalogo.md §3.

    Lanza `ErrorIntegridadDatos` (subclase de `ValueError`) con un mensaje claro si alguna regla falla.
    Retorna `True` cuando la validación es exitosa.
    """
    if not isinstance(datos, dict):
        raise ErrorIntegridadDatos("Los datos deben corresponder a un objeto JSON (dict).")

    ids_catalogo = _validar_catalogo(datos)
    _validar_regla_1_paneles_activos(datos, ids_catalogo)
    zonas_por_id, lista_zonas = _validar_regla_2_celdas_y_zonas(datos)
    _validar_regla_3_obstaculos_protegidos(datos, zonas_por_id, lista_zonas)
    _validar_regla_4_serie_meteorologica(datos)
    _validar_regla_5_tarifas(datos)
    _validar_regla_6_escenario(datos, requerir_serie=requerir_serie)
    return True


def cargar_base_conocimiento(ruta: str | Path) -> dict[str, Any]:
    """Carga un archivo JSON de base de conocimientos, valida su integridad y retorna el diccionario."""
    archivo = Path(ruta)
    if not archivo.is_file():
        raise FileNotFoundError(f"No se encontró el archivo de base de conocimientos: {archivo}")

    try:
        contenido = archivo.read_text(encoding="utf-8")
        datos = json.loads(contenido)
    except json.JSONDecodeError as exc:
        raise ErrorIntegridadDatos(f"JSON mal formado en '{archivo}': {exc}") from exc

    validar_integridad(datos)
    return datos
