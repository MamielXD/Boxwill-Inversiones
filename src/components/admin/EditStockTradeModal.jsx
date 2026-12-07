import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const inputStyle = {
  background: 'var(--color-bw-raised)',
  border: '1px solid var(--color-bw-border-strong)',
  color: 'var(--color-bw-white)',
  borderRadius: 0,
  width: '100%',
  padding: '0.625rem 0.75rem',
};

export default function EditStockTradeModal({ operation, accounts, onClose, onSave }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!operation) return;
    setForm({
      simbolo: operation.simbolo || '',
      empresa: operation.empresa || '',
      tipo: operation.tipo,
      cantidad: String(operation.cantidad),
      precio: String(operation.precio),
      comision: String(operation.comision || 0),
      account_id: String(operation.account_id),
      fecha: operation.fecha,
    });
    setError('');
  }, [operation]);

  if (!operation || !form) return null;

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSave(operation.id, {
        ...form,
        mercado: operation.mercado,
        moneda: operation.moneda,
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
      <form onSubmit={submit} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div>
            <h2 className="text-lg font-bold" style={{ color: 'var(--color-bw-white)' }}>Editar operación de acción</h2>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-bw-muted)' }}>{operation.simbolo} · {operation.fecha}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ color: 'var(--color-bw-muted)' }}>
            <X size={20} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-5">
          {error && <div className="sm:col-span-2 p-3 text-sm text-red-200" role="alert" style={{ background: 'rgba(127,29,29,0.35)' }}>{error}</div>}
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Tipo</label>
            <select value={form.tipo} onChange={event => setForm({ ...form, tipo: event.target.value })} style={inputStyle}>
              <option value="compra">Compra</option>
              <option value="venta">Venta</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cuenta ({operation.moneda})</label>
            <select required value={form.account_id} onChange={event => setForm({ ...form, account_id: event.target.value })} style={inputStyle}>
              {accounts.map(account => <option key={account.id} value={account.id}>{account.nombre} · {account.tipo === 'broker' ? 'Broker' : 'Banco'}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Ticker</label>
            <input required maxLength={12} value={form.simbolo} onChange={event => setForm({ ...form, simbolo: event.target.value.toUpperCase() })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Empresa</label>
            <input required maxLength={120} value={form.empresa} onChange={event => setForm({ ...form, empresa: event.target.value })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cantidad</label>
            <input required type="number" min="0.00000001" step="0.00000001" value={form.cantidad} onChange={event => setForm({ ...form, cantidad: event.target.value })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Precio por acción ({operation.moneda})</label>
            <input required type="number" min="0.00000001" step="0.00000001" value={form.precio} onChange={event => setForm({ ...form, precio: event.target.value })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Comisión ({operation.moneda})</label>
            <input type="number" min="0" step="0.01" value={form.comision} onChange={event => setForm({ ...form, comision: event.target.value })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fecha</label>
            <input required type="date" value={form.fecha} onChange={event => setForm({ ...form, fecha: event.target.value })} style={inputStyle} />
          </div>
        </div>

        <div className="flex justify-end gap-3 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
          <button type="button" onClick={onClose} className="bw-btn-ghost px-4 py-2 text-sm">Cancelar</button>
          <button type="submit" disabled={saving} className="bw-btn-primary px-5 py-2 text-sm disabled:opacity-40">
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </div>
  );
}
