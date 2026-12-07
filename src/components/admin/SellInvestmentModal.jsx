import React, { useState } from 'react';
import { getLocalDateInput } from '../../utils/localDate';
import { Landmark, X } from 'lucide-react';

const inputStyle = {
  background: 'var(--color-bw-raised)',
  border: '1px solid var(--color-bw-border-strong)',
  color: 'var(--color-bw-white)',
  borderRadius: 0,
  width: '100%',
  padding: '0.625rem 0.75rem',
};

export default function SellInvestmentModal({ row, onClose, onSell }) {
  const [price, setPrice] = useState('');
  const [costs, setCosts] = useState('0');
  const [date, setDate] = useState(getLocalDateInput());
  const [registerInAccount, setRegisterInAccount] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!row) return null;

  const net = Math.max(0, Number(price || 0) - Number(costs || 0));

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSell(row.id, {
        precio_venta: Number(price),
        costo_operativo_venta: Number(costs || 0),
        fecha_venta: date,
        registrar_en_cuenta: registerInAccount,
      });
      onClose();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.85)' }}>
      <form onSubmit={submit} className="w-full max-w-lg" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div>
            <h2 className="text-lg font-bold" style={{ color: 'var(--color-bw-white)' }}>Vender inversión</h2>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-bw-muted)' }}>{row.nombre}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ color: 'var(--color-bw-muted)' }}>
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && <div className="p-3 text-sm text-red-200" role="alert" style={{ background: 'rgba(127,29,29,0.35)' }}>{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Precio bruto de venta*</label>
              <input required type="number" min="0.01" step="0.01" value={price} onChange={event => setPrice(event.target.value)} style={inputStyle} />
            </div>
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Costos de venta</label>
              <input type="number" min="0" step="0.01" value={costs} onChange={event => setCosts(event.target.value)} style={inputStyle} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fecha de venta*</label>
              <input required type="date" min={row.fecha || undefined} value={date} onChange={event => setDate(event.target.value)} style={inputStyle} />
            </div>
          </div>
          <div className="p-3 text-sm" style={{ background: 'var(--color-bw-raised)', color: 'var(--color-bw-secondary)' }}>
            Neto estimado: {net.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
          </div>
          <label className="flex items-start gap-3 cursor-pointer text-sm" style={{ color: 'var(--color-bw-secondary)' }}>
            <input type="checkbox" checked={registerInAccount} onChange={event => setRegisterInAccount(event.target.checked)} className="mt-0.5" />
            <span><Landmark size={14} className="mr-1 inline" />Registrar el ingreso neto en Cuenta Bancaria</span>
          </label>
        </div>

        <div className="flex justify-end gap-3 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
          <button type="button" onClick={onClose} className="bw-btn-ghost px-4 py-2 text-sm">Cancelar</button>
          <button type="submit" disabled={saving} className="bw-btn-primary px-5 py-2 text-sm disabled:opacity-40">
            {saving ? 'Registrando venta...' : 'Confirmar venta'}
          </button>
        </div>
      </form>
    </div>
  );
}
