import React, { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import type { ModeloPanel } from "../types";

interface EditorCatalogoProps {
  catalogo: ModeloPanel[];
  onRefrescarCatalogo: () => Promise<void>;
}

interface FormularioModelo {
  id: string;
  fabricante: string;
  modelo: string;
  P_STC_W: string;
  largo_mm: string;
  ancho_mm: string;
  eficiencia: string;
  coef_temp_Pmax_pct_C: string;
  NOCT_C: string;
  precio_ref_MXN: string;
  fuente: string;
  fecha: string;
  calcularPrecioRef: boolean;
}

function formularioVacio(): FormularioModelo {
  return {
    id: "",
    fabricante: "",
    modelo: "",
    P_STC_W: "",
    largo_mm: "",
    ancho_mm: "",
    eficiencia: "",
    coef_temp_Pmax_pct_C: "",
    NOCT_C: "",
    precio_ref_MXN: "",
    fuente: "",
    fecha: new Date().toISOString().slice(0, 10),
    calcularPrecioRef: false,
  };
}

export const EditorCatalogo: React.FC<EditorCatalogoProps> = ({
  catalogo,
  onRefrescarCatalogo,
}) => {
  const [form, setForm] = useState<FormularioModelo>(formularioVacio);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [confirmarEliminarId, setConfirmarEliminarId] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);

  const cargarParaEditar = (m: ModeloPanel) => {
    setEditandoId(m.id);
    setMensajeOk(null);
    setMensajeError(null);
    setForm({
      id: m.id,
      fabricante: m.fabricante,
      modelo: m.modelo,
      P_STC_W: String(m.P_STC_W),
      largo_mm: String(m.largo_mm),
      ancho_mm: String(m.ancho_mm),
      eficiencia: String(m.eficiencia),
      coef_temp_Pmax_pct_C: String(m.coef_temp_Pmax_pct_C),
      NOCT_C: String(m.NOCT_C),
      precio_ref_MXN: String(m.precio_ref_MXN),
      fuente: m.fuente,
      fecha: m.fecha,
      calcularPrecioRef: false,
    });
  };

  const limpiarFormulario = () => {
    setEditandoId(null);
    setForm(formularioVacio());
  };

  const validarCamposMinimos = (): ModeloPanel => {
    const faltantes: string[] = [];
    if (!form.id.trim()) faltantes.push("identificador (id)");
    if (!form.P_STC_W.trim() || Number(form.P_STC_W) <= 0) faltantes.push("potencia nominal STC (W)");
    if (!form.largo_mm.trim() || Number(form.largo_mm) <= 0) faltantes.push("largo (mm)");
    if (!form.ancho_mm.trim() || Number(form.ancho_mm) <= 0) faltantes.push("ancho (mm)");
    if (!form.eficiencia.trim() || Number(form.eficiencia) <= 0) faltantes.push("eficiencia");
    if (!form.coef_temp_Pmax_pct_C.trim() || Number.isNaN(Number(form.coef_temp_Pmax_pct_C))) {
      faltantes.push("coeficiente de temperatura Pmax (%/°C)");
    }
    if (!form.NOCT_C.trim() || Number(form.NOCT_C) <= 0) faltantes.push("NOCT (°C)");
    if (!form.calcularPrecioRef && (!form.precio_ref_MXN.trim() || Number(form.precio_ref_MXN) <= 0)) {
      faltantes.push("precio de referencia (MXN)");
    }
    if (!form.fuente.trim()) faltantes.push("fuente de la ficha/precio");
    if (!form.fecha.trim()) faltantes.push("fecha de la ficha/precio");

    if (faltantes.length > 0) {
      throw new Error(
        `Regla de ampliación del catálogo: faltan datos obligatorios (${faltantes.join(", ")}).`
      );
    }

    return {
      id: form.id.trim(),
      fabricante: form.fabricante.trim() || "Sin definir",
      modelo: form.modelo.trim() || form.id.trim(),
      P_STC_W: Number(form.P_STC_W),
      largo_mm: Number(form.largo_mm),
      ancho_mm: Number(form.ancho_mm),
      eficiencia: Number(form.eficiencia),
      coef_temp_Pmax_pct_C: Number(form.coef_temp_Pmax_pct_C),
      NOCT_C: Number(form.NOCT_C),
      precio_ref_MXN: form.calcularPrecioRef
        ? (undefined as unknown as number)
        : Number(form.precio_ref_MXN),
      fuente: form.fuente.trim(),
      fecha: form.fecha.trim(),
    };
  };

  const guardarModelo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensajeOk(null);
    setMensajeError(null);
    try {
      const modeloValidado = validarCamposMinimos();
      setGuardando(true);
      if (editandoId) {
        const { id: _idIgnorado, ...cambios } = modeloValidado;
        await api.modificarModelo(editandoId, cambios, form.calcularPrecioRef);
        setMensajeOk(`Modelo '${editandoId}' actualizado en el catálogo local.`);
      } else {
        await api.agregarModelo(modeloValidado, form.calcularPrecioRef);
        setMensajeOk(`Modelo '${modeloValidado.id}' agregado al catálogo local.`);
      }
      limpiarFormulario();
      await onRefrescarCatalogo();
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "No se pudo guardar el modelo.");
    } finally {
      setGuardando(false);
    }
  };

  const eliminarModelo = async (id: string) => {
    setMensajeOk(null);
    setMensajeError(null);
    try {
      await api.eliminarModelo(id);
      setConfirmarEliminarId(null);
      if (editandoId === id) limpiarFormulario();
      setMensajeOk(`Modelo '${id}' eliminado del catálogo.`);
      await onRefrescarCatalogo();
    } catch (err) {
      setMensajeError(err instanceof Error ? err.message : "Error al eliminar modelo.");
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Catálogo de paneles fotovoltaicos</h2>
          <p className="text-sm text-slate-600">
            Todo modelo requiere los 6 datos mínimos de su ficha técnica y su precio de referencia con fuente y fecha.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th className="py-2 pr-3 font-semibold">ID</th>
                <th className="py-2 pr-3 font-semibold">Fabricante / Modelo</th>
                <th className="py-2 pr-3 font-semibold">P_STC (W)</th>
                <th className="py-2 pr-3 font-semibold">Dimensiones (mm)</th>
                <th className="py-2 pr-3 font-semibold">Eficiencia</th>
                <th className="py-2 pr-3 font-semibold">Coef. Pmax (%/°C)</th>
                <th className="py-2 pr-3 font-semibold">NOCT (°C)</th>
                <th className="py-2 pr-3 font-semibold">Precio ref. (MXN)</th>
                <th className="py-2 pr-3 font-semibold">Fuente / Fecha</th>
                <th className="py-2 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {catalogo.map((m) => (
                <tr key={m.id}>
                  <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-slate-900">{m.id}</td>
                  <td className="py-2.5 pr-3 text-slate-800">
                    <div className="font-semibold">{m.fabricante}</div>
                    <div className="text-xs text-slate-600">{m.modelo}</div>
                  </td>
                  <td className="py-2.5 pr-3">{m.P_STC_W}</td>
                  <td className="py-2.5 pr-3">{m.largo_mm} × {m.ancho_mm}</td>
                  <td className="py-2.5 pr-3">{(m.eficiencia * 100).toFixed(2)} %</td>
                  <td className="py-2.5 pr-3">{m.coef_temp_Pmax_pct_C}</td>
                  <td className="py-2.5 pr-3">{m.NOCT_C}</td>
                  <td className="py-2.5 pr-3 font-semibold">${m.precio_ref_MXN.toLocaleString("es-MX")}</td>
                  <td className="py-2.5 pr-3 text-xs text-slate-600">
                    <div>{m.fuente}</div>
                    <div>{m.fecha}</div>
                  </td>
                  <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      aria-label={`Editar modelo ${m.modelo}`}
                      title="Editar modelo"
                      onClick={() => cargarParaEditar(m)}
                      className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-[#10243a]"
                    >
                      <Pencil size={16} />
                    </button>
                    {confirmarEliminarId === m.id ? (
                      <>
                        <button
                          type="button"
                          aria-label="Confirmar eliminación"
                          title="Confirmar eliminación"
                          onClick={() => void eliminarModelo(m.id)}
                          className="inline-grid h-9 w-9 place-items-center rounded-lg bg-red-700 text-white hover:bg-red-800"
                        >
                          <Check size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancelar eliminación"
                          title="Cancelar"
                          onClick={() => setConfirmarEliminarId(null)}
                          className="inline-grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Eliminar modelo ${m.modelo}`}
                        title="Eliminar modelo"
                        onClick={() => setConfirmarEliminarId(m.id)}
                        className="inline-grid h-9 w-9 place-items-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {mensajeOk && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 font-medium">
          {mensajeOk}
        </div>
      )}
      {mensajeError && (
        <div className="p-4 bg-red-50 border border-red-300 rounded-xl text-red-900 font-medium">
          {mensajeError}
        </div>
      )}

      <form
        onSubmit={guardarModelo}
        className="bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">
            {editandoId ? `Editar modelo (${editandoId})` : "Añadir modelo al catálogo"}
          </h3>
          {editandoId && (
            <button
              type="button"
              onClick={limpiarFormulario}
              className="px-3 py-1.5 text-sm bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
            >
              Cancelar edición
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">ID catálogo</label>
            <input
              type="text"
              disabled={Boolean(editandoId)}
              placeholder="Sin definir"
              value={form.id}
              onChange={(e) => setForm({ ...form, id: e.target.value })}
              className="w-full disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">Fabricante</label>
            <input
              type="text"
              placeholder="Sin definir"
              value={form.fabricante}
              onChange={(e) => setForm({ ...form, fabricante: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">Nombre comercial</label>
            <input
              type="text"
              placeholder="Sin definir"
              value={form.modelo}
              onChange={(e) => setForm({ ...form, modelo: e.target.value })}
              className="w-full"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">1. Potencia STC (W)</label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.P_STC_W}
              onChange={(e) => setForm({ ...form, P_STC_W: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">2a. Largo (mm)</label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.largo_mm}
              onChange={(e) => setForm({ ...form, largo_mm: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">2b. Ancho (mm)</label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.ancho_mm}
              onChange={(e) => setForm({ ...form, ancho_mm: e.target.value })}
              className="w-full"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              3. Eficiencia (decimal, ej. 0.225)
            </label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.eficiencia}
              onChange={(e) => setForm({ ...form, eficiencia: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              4. Coef. temperatura Pmax (%/°C)
            </label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.coef_temp_Pmax_pct_C}
              onChange={(e) => setForm({ ...form, coef_temp_Pmax_pct_C: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              5. Temperatura nominal NOCT (°C)
            </label>
            <input
              type="number"
              step="any"
              placeholder="Sin definir"
              value={form.NOCT_C}
              onChange={(e) => setForm({ ...form, NOCT_C: e.target.value })}
              className="w-full"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              6. Precio referencia (MXN)
            </label>
            <input
              type="number"
              step="any"
              disabled={form.calcularPrecioRef}
              placeholder={form.calcularPrecioRef ? "Calculado con 9 MXN/Wp" : "Sin definir"}
              value={form.calcularPrecioRef ? "" : form.precio_ref_MXN}
              onChange={(e) => setForm({ ...form, precio_ref_MXN: e.target.value })}
              className="w-full disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">Fuente ficha / precio</label>
            <input
              type="text"
              placeholder="Sin definir"
              value={form.fuente}
              onChange={(e) => setForm({ ...form, fuente: e.target.value })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">Fecha ficha / precio</label>
            <input
              type="date"
              value={form.fecha}
              onChange={(e) => setForm({ ...form, fecha: e.target.value })}
              className="w-full"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={form.calcularPrecioRef}
            onChange={(e) => setForm({ ...form, calcularPrecioRef: e.target.checked })}
            className="h-4 w-4 accent-sky-700"
          />
          Calcular precio de referencia con la regla explícita de 9 MXN/Wp
        </label>

        <div>
          <button
            type="submit"
            disabled={guardando}
            className="px-6 py-2.5 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg disabled:opacity-60"
          >
            {guardando ? "Guardando…" : editandoId ? "Guardar cambios" : <><Plus size={16} className="mr-1.5 inline" />Añadir modelo</>}
          </button>
        </div>
      </form>
    </div>
  );
};
