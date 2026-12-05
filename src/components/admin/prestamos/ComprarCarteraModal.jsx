import React, { useState } from 'react';
import { X, ArrowRightLeft, Landmark, AlertCircle, Check } from 'lucide-react';
import { getLocalDateInput } from '../../../utils/localDate';
import { API_URL, S, fmt, MODALIDADES, PERIODICIDADES, GARANTIAS } from './prestamosUtils';

export default function ComprarCarteraModal({ clientes, onClose, onSuccess }) {
  const [f, setF] = useState({
    cliente_id: '',
    prestatario: '',
    cedente: 'Daniel Personal',
    fecha_inicio: getLocalDateInput(),
    fecha_cesion: getLocalDateInput(),
    monto_original: '',
    tasa_mensual: '',
    tasa_mora_mensual: '',
    num_cuotas: '12',
    comision: '0',
    modalidad: 'amortizacion',
    periodicidad: 'mensual',
    pagos_previos: '0',
    valor_compra_cartera: '',
    garantia_tipo: 'ninguna',
    garantia_detalle: '',
    notas: '',
    registrar_en_cuenta: true,
  });

  const [preview, setPreview] = useState(null);
  const [calculando, setCalculando] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handlePreview() {
    if (!f.monto_original || parseFloat(f.monto_original) <= 0) {
      return setError('Ingresa el monto original del préstamo');
    }
    setCalculando(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}?action=preview_cesion`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monto_original: parseFloat(f.monto_original),
          tasa_mensual: parseFloat(f.tasa_mensual || 0),
          num_cuotas: parseInt(f.num_cuotas || 1),
          comision: parseFloat(f.comision || 0),
          modalidad: f.modalidad,
          periodicidad: f.periodicidad,
          fecha_inicio: f.fecha_inicio,
          fecha_cesion: f.fecha_cesion,
          pagos_previos: parseFloat(f.pagos_previos || 0),
          valor_compra_cartera: f.valor_compra_cartera !== '' ? parseFloat(f.valor_compra_cartera) : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error calculando cesión');
      setPreview(data);
      if (f.valor_compra_cartera === '') {
        setF((prev) => ({ ...prev, valor_compra_cartera: String(data.precio_sugerido_cesion) }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setCalculando(false);
    }
  }

  async function handleComprar(e) {
    e.preventDefault();
    if (!f.cliente_id && !f.prestatario.trim()) return setError('Selecciona o escribe el prestatario');
    if (!f.monto_original || parseFloat(f.monto_original) <= 0) return setError('Monto original inválido');

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}?action=comprar_cartera`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...f,
          cliente_id: f.cliente_id ? parseInt(f.cliente_id) : null,
          monto_original: parseFloat(f.monto_original),
          tasa_mensual: parseFloat(f.tasa_mensual || 0),
          tasa_mora_mensual: f.tasa_mora_mensual !== '' ? parseFloat(f.tasa_mora_mensual) : null,
          num_cuotas: parseInt(f.num_cuotas || 1),
          comision: parseFloat(f.comision || 0),
          pagos_previos: parseFloat(f.pagos_previos || 0),
          valor_compra_cartera: f.valor_compra_cartera !== '' ? parseFloat(f.valor_compra_cartera) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al comprar cartera');
      onSuccess(data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.9)' }}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5 sticky top-0 z-10" style={{ background: 'var(--color-bw-surface)', borderBottom: '1px solid var(--color-bw-border)' }}>
          <div className="flex items-center gap-2.5">
            <ArrowRightLeft size={18} className="text-amber-400" />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Adquirir / Comprar Cartera</h2>
              <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                Transfiere una deuda desde tu dashboard personal a Boxwill conservando cuotas previas y calculando el precio de cesión
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--color-bw-muted)' }} className="p-1">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleComprar} className="p-5 space-y-4">
          {error && (
            <div className="p-3 text-xs text-red-400 flex items-center gap-2" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)' }}>
              <AlertCircle size={14} /> <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label style={S.label}>Cliente existente</label>
              <select
                value={f.cliente_id}
                onChange={(e) => {
                  const cid = e.target.value;
                  const cli = clientes.find((c) => String(c.id) === cid);
                  setF({ ...f, cliente_id: cid, prestatario: cli ? cli.nombre : f.prestatario });
                }}
                style={S.input}
              >
                <option value="">-- Nuevo o escribir abajo --</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Prestatario (Deudor) *</label>
              <input value={f.prestatario} onChange={(e) => setF({ ...f, prestatario: e.target.value, cliente_id: '' })} placeholder="Nombre del deudor" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Cedente (Vendedor deuda)</label>
              <input value={f.cedente} onChange={(e) => setF({ ...f, cedente: e.target.value })} placeholder="Daniel Personal" style={S.input} />
            </div>

            <div>
              <label style={S.label}>Capital Original Pactado *</label>
              <input type="number" step="0.01" value={f.monto_original} onChange={(e) => setF({ ...f, monto_original: e.target.value })} placeholder="Ej: 2000000" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Tasa Mensual (%) *</label>
              <input type="number" step="0.01" min="0" value={f.tasa_mensual} onChange={(e) => setF({ ...f, tasa_mensual: e.target.value })} placeholder="Ej: 3" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Nº Cuotas Originales *</label>
              <input type="number" min="1" value={f.num_cuotas} onChange={(e) => setF({ ...f, num_cuotas: e.target.value })} style={S.input} />
            </div>

            <div>
              <label style={S.label}>Modalidad</label>
              <select value={f.modalidad} onChange={(e) => setF({ ...f, modalidad: e.target.value })} style={S.input}>
                {MODALIDADES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Periodicidad</label>
              <select value={f.periodicidad} onChange={(e) => setF({ ...f, periodicidad: e.target.value })} style={S.input}>
                {PERIODICIDADES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Total ya Pagado al Cedente (COP)</label>
              <input type="number" step="0.01" min="0" value={f.pagos_previos} onChange={(e) => setF({ ...f, pagos_previos: e.target.value })} placeholder="0 si no ha pagado" style={S.input} />
            </div>

            <div>
              <label style={S.label}>Fecha Inicio Original *</label>
              <input type="date" value={f.fecha_inicio} onChange={(e) => setF({ ...f, fecha_inicio: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Fecha de Cesión (Hoy) *</label>
              <input type="date" value={f.fecha_cesion} onChange={(e) => setF({ ...f, fecha_cesion: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Precio Compra Boxwill (COP)</label>
              <input type="number" step="0.01" min="0" value={f.valor_compra_cartera} onChange={(e) => setF({ ...f, valor_compra_cartera: e.target.value })} placeholder="Auto: Cap + Int causado" style={S.input} />
            </div>

            <div>
              <label style={S.label}>Garantía</label>
              <select value={f.garantia_tipo} onChange={(e) => setF({ ...f, garantia_tipo: e.target.value })} style={S.input}>
                {GARANTIAS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label style={S.label}>Detalle Garantía / Notas</label>
              <input value={f.garantia_detalle} onChange={(e) => setF({ ...f, garantia_detalle: e.target.value })} placeholder="Pagaré firmado, placa vehículo, observaciones..." style={S.input} />
            </div>
          </div>

          <button
            type="button"
            onClick={handlePreview}
            disabled={calculando}
            className="w-full py-2 text-xs font-semibold uppercase tracking-wider text-black"
            style={{ background: '#f59e0b', borderRadius: 0 }}
          >
            {calculando ? 'Calculando cesión...' : 'Calcular Valoración de Cesión'}
          </button>

          {preview && (
            <div className="p-4 space-y-3" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.3)' }}>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Check size={14} /> Resumen de Compra de Cartera
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span style={{ color: 'var(--color-bw-muted)' }}>Capital cedido</span>
                  <p className="font-bold text-white">{fmt(preview.capital_cedido)}</p>
                </div>
                <div>
                  <span style={{ color: 'var(--color-bw-muted)' }}>Int. causado al corte</span>
                  <p className="font-bold text-amber-300">{fmt(preview.interes_causado_cesion)}</p>
                </div>
                <div>
                  <span style={{ color: 'var(--color-bw-muted)' }}>Precio sugerido</span>
                  <p className="font-bold text-cyan-400">{fmt(preview.precio_sugerido_cesion)}</p>
                </div>
                <div>
                  <span style={{ color: 'var(--color-bw-muted)' }}>ROI Holding est.</span>
                  <p className="font-bold text-emerald-400">
                    +{fmt(preview.utilidad_estimada_holding)} ({preview.roi_estimado_holding_pct}%)
                  </p>
                </div>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--color-bw-secondary)' }}>
                Flujo futuro por cobrar al deudor: <strong>{fmt(preview.flujo_futuro_por_cobrar)}</strong> · Cuota vigente: <strong>{fmt(preview.cuota)}</strong>
                {preview.en_mora ? ` · ¡Ojo! Al corte ya tiene ${preview.dias_atraso}d de atraso.` : ''}
              </p>
            </div>
          )}

          <label className="flex items-center gap-2 cursor-pointer text-xs text-cyan-300">
            <input
              type="checkbox"
              checked={f.registrar_en_cuenta}
              onChange={(e) => setF({ ...f, registrar_en_cuenta: e.target.checked })}
              className="accent-cyan-500 w-4 h-4"
            />
            <Landmark size={13} className="text-cyan-400" />
            <span>Registrar retiro en Cuenta Bancaria de Boxwill al comprar la deuda</span>
          </label>

          <div className="flex justify-end gap-2 pt-2" style={S.divider}>
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cancelar</button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 text-xs font-semibold text-white disabled:opacity-50"
              style={{ background: '#059669', borderRadius: 0 }}
            >
              {saving ? 'Adquiriendo...' : 'Ejecutar Compra de Cartera'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
