import React, { useState, useEffect } from 'react';
import { X, Lock } from 'lucide-react';
import { S, calcEA, calcNA, MODALIDADES, PERIODICIDADES, LINEAS_CREDITO, GARANTIAS } from './prestamos/prestamosUtils';

export default function EditPrestamoModal({ prestamo, clientes = [], onClose, onSave }) {
  const [f, setF] = useState({
    cliente_id: '',
    prestatario: '',
    monto_original: '',
    tasa_mensual: '',
    tasa_mora_mensual: '',
    comision: '',
    num_cuotas: '',
    modalidad: 'amortizacion',
    periodicidad: 'mensual',
    linea_credito: 'comercial',
    dias_gracia: '5',
    garantia_tipo: 'ninguna',
    garantia_detalle: '',
    fecha_inicio: '',
    notas: '',
    estado: 'activo',
  });
  const [saving, setSaving] = useState(false);

  const tienePagos = parseInt(prestamo?.num_pagos || 0) > 0;

  useEffect(() => {
    if (prestamo) {
      setF({
        id: prestamo.id,
        cliente_id: prestamo.cliente_id ? String(prestamo.cliente_id) : '',
        prestatario: prestamo.prestatario || '',
        monto_original: prestamo.monto_original || '',
        tasa_mensual: prestamo.tasa_mensual ?? '0',
        tasa_mora_mensual: prestamo.tasa_mora_mensual !== null && prestamo.tasa_mora_mensual !== undefined ? String(prestamo.tasa_mora_mensual) : '',
        comision: prestamo.comision ?? '0',
        num_cuotas: prestamo.num_cuotas || '1',
        modalidad: prestamo.modalidad || 'amortizacion',
        periodicidad: prestamo.periodicidad || 'mensual',
        linea_credito: prestamo.linea_credito || 'comercial',
        dias_gracia: prestamo.dias_gracia !== undefined ? String(prestamo.dias_gracia) : '5',
        garantia_tipo: prestamo.garantia_tipo || 'ninguna',
        garantia_detalle: prestamo.garantia_detalle || '',
        fecha_inicio: prestamo.fecha_inicio || '',
        notas: prestamo.notas || '',
        estado: prestamo.estado || 'activo',
      });
    }
  }, [prestamo]);

  if (!prestamo) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!f.prestatario || f.monto_original === '' || f.tasa_mensual === '' || !f.num_cuotas) {
      return alert('Completa todos los campos requeridos');
    }
    setSaving(true);
    try {
      await onSave({
        ...f,
        cliente_id: f.cliente_id ? parseInt(f.cliente_id) : null,
        monto_original: parseFloat(f.monto_original),
        tasa_mensual: parseFloat(f.tasa_mensual),
        tasa_mora_mensual: f.tasa_mora_mensual !== '' ? parseFloat(f.tasa_mora_mensual) : null,
        comision: parseFloat(f.comision || 0),
        num_cuotas: parseInt(f.num_cuotas),
        dias_gracia: parseInt(f.dias_gracia || 5),
      });
      onClose();
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.88)' }}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Editar Préstamo #{prestamo.id}</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>{f.prestatario}</p>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--color-bw-muted)' }} className="p-1">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-5 space-y-4">
            {tienePagos && (
              <div className="p-3 text-xs flex items-center gap-2 text-amber-300" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)' }}>
                <Lock size={13} className="shrink-0" />
                <span>Ya tiene pagos registrados: capital, tasa, plazo, modalidad y periodicidad están bloqueados (usa Refinanciar para cambiarlos).</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label style={S.label}>Cliente CRM</label>
                <select
                  value={f.cliente_id}
                  onChange={(e) => {
                    const cid = e.target.value;
                    const cli = clientes.find((c) => String(c.id) === cid);
                    setF({ ...f, cliente_id: cid, prestatario: cli ? cli.nombre : f.prestatario });
                  }}
                  style={S.input}
                >
                  <option value="">-- Seleccionar cliente --</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>
              <div>
                <label style={S.label}>Prestatario *</label>
                <input value={f.prestatario} onChange={(e) => setF({ ...f, prestatario: e.target.value })} required style={S.input} />
              </div>

              <div>
                <label style={S.label}>Capital Prestado (COP) *</label>
                <input type="number" step="0.01" disabled={tienePagos} value={f.monto_original} onChange={(e) => setF({ ...f, monto_original: e.target.value })} required style={{ ...S.input, opacity: tienePagos ? 0.5 : 1 }} />
              </div>

              <div>
                <label style={S.label}>Tasa Mensual (%) *</label>
                <input type="number" step="0.01" min="0" disabled={tienePagos} value={f.tasa_mensual} onChange={(e) => setF({ ...f, tasa_mensual: e.target.value })} required style={{ ...S.input, opacity: tienePagos ? 0.5 : 1 }} />
                {parseFloat(f.tasa_mensual) > 0 && (
                  <p className="text-[11px] mt-1 text-violet-400">≈ {calcEA(f.tasa_mensual)}% E.A. · {calcNA(f.tasa_mensual)}% N.A.</p>
                )}
              </div>

              <div>
                <label style={S.label}>Tasa Mora Mensual (%)</label>
                <input type="number" step="0.01" min="0" value={f.tasa_mora_mensual} onChange={(e) => setF({ ...f, tasa_mora_mensual: e.target.value })} placeholder="Auto: 1.5x tasa mensual" style={S.input} />
              </div>

              <div>
                <label style={S.label}>Días de Gracia</label>
                <input type="number" min="0" value={f.dias_gracia} onChange={(e) => setF({ ...f, dias_gracia: e.target.value })} style={S.input} />
              </div>

              <div>
                <label style={S.label}>Modalidad</label>
                <select disabled={tienePagos} value={f.modalidad} onChange={(e) => setF({ ...f, modalidad: e.target.value })} style={{ ...S.input, opacity: tienePagos ? 0.5 : 1 }}>
                  {MODALIDADES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>

              <div>
                <label style={S.label}>Periodicidad</label>
                <select disabled={tienePagos} value={f.periodicidad} onChange={(e) => setF({ ...f, periodicidad: e.target.value })} style={{ ...S.input, opacity: tienePagos ? 0.5 : 1 }}>
                  {PERIODICIDADES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </div>

              <div>
                <label style={S.label}>Número de Cuotas *</label>
                <input type="number" min="1" disabled={tienePagos} value={f.num_cuotas} onChange={(e) => setF({ ...f, num_cuotas: e.target.value })} required style={{ ...S.input, opacity: tienePagos ? 0.5 : 1 }} />
              </div>

              <div>
                <label style={S.label}>Comisión (COP)</label>
                <input type="number" step="0.01" min="0" value={f.comision} onChange={(e) => setF({ ...f, comision: e.target.value })} style={S.input} />
              </div>

              <div>
                <label style={S.label}>Línea de Crédito</label>
                <select value={f.linea_credito} onChange={(e) => setF({ ...f, linea_credito: e.target.value })} style={S.input}>
                  {LINEAS_CREDITO.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                </select>
              </div>

              <div>
                <label style={S.label}>Estado *</label>
                <select value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })} style={S.input}>
                  <option value="activo">Activo</option>
                  <option value="pagado">Pagado / Completado</option>
                  <option value="vencido">Vencido</option>
                  <option value="refinanciado">Refinanciado</option>
                  <option value="castigado">Castigado</option>
                </select>
              </div>

              <div>
                <label style={S.label}>Garantía</label>
                <select value={f.garantia_tipo} onChange={(e) => setF({ ...f, garantia_tipo: e.target.value })} style={S.input}>
                  {GARANTIAS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                </select>
              </div>

              <div>
                <label style={S.label}>Fecha de Inicio *</label>
                <input type="date" value={f.fecha_inicio} onChange={(e) => setF({ ...f, fecha_inicio: e.target.value })} required style={S.input} />
              </div>

              <div className="sm:col-span-2">
                <label style={S.label}>Detalle de Garantía</label>
                <input value={f.garantia_detalle} onChange={(e) => setF({ ...f, garantia_detalle: e.target.value })} placeholder="Pagaré #, codeudor, prenda..." style={S.input} />
              </div>

              <div className="sm:col-span-2">
                <label style={S.label}>Notas</label>
                <textarea rows={2} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} style={{ ...S.input, resize: 'none' }} />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
            <button type="button" onClick={onClose} className="bw-btn-ghost text-xs px-5 py-2">Cancelar</button>
            <button type="submit" disabled={saving} className="px-6 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50" style={{ borderRadius: 0 }}>
              {saving ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
