import React, { useState } from 'react';
import { getLocalDateInput } from '../../utils/localDate';
import { PlusCircle } from 'lucide-react';

const CATEGORIES = [
  'Tecnología', 'Electrónica', 'Ropa y Accesorios', 'Equity / Empresas',
  'Bienes Raíces', 'Vehículos', 'Servicios', 'Inventario', 'Otro', 'Sin categoría',
];

const inputStyle = {
  background: 'var(--color-bw-raised)',
  border: '1px solid var(--color-bw-border-strong)',
  color: 'var(--color-bw-white)',
  borderRadius: 0,
  padding: '0.625rem 0.75rem',
  width: '100%',
};

export default function PortfolioInvestmentForm({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    nombre: '',
    monto: '',
    categoria: 'Sin categoría',
    fecha: getLocalDateInput(),
    costo_operativo: '',
    valor_actual: '',
    notas: '',
    cantidad: '',
    precio_unitario: '',
    valor_actual_unitario: '',
  });

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!form.nombre || !form.monto) {
      setError('Nombre y costo de compra son obligatorios.');
      return;
    }

    setSaving(true);
    try {
      const result = await onAdd({
        nombre: form.nombre,
        monto: Number(form.monto),
        categoria: form.categoria,
        fecha: form.fecha || getLocalDateInput(),
        costo_operativo: Number(form.costo_operativo || 0),
        estado: 'activo',
        valor_actual: form.valor_actual ? Number(form.valor_actual) : null,
        notas: form.notas || null,
        cantidad: form.cantidad ? Number(form.cantidad) : null,
        precio_unitario: form.precio_unitario ? Number(form.precio_unitario) : null,
        valor_actual_unitario: form.valor_actual_unitario ? Number(form.valor_actual_unitario) : null,
      });
      if (!result.success) {
        setError(result.error || 'No se pudo registrar la inversión.');
        return;
      }

      setForm({
        nombre: '',
        monto: '',
        categoria: 'Sin categoría',
        fecha: getLocalDateInput(),
        costo_operativo: '',
        valor_actual: '',
        notas: '',
        cantidad: '',
        precio_unitario: '',
        valor_actual_unitario: '',
      });
      setAdvanced(false);
      setOpen(false);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
      <button
        type="button"
        onClick={() => { setOpen(value => !value); setError(''); }}
        className="bw-btn-primary flex items-center gap-2 px-4 py-2 text-sm"
        aria-expanded={open}
      >
        <PlusCircle size={16} />
        {open ? 'Cancelar registro' : 'Registrar inversión'}
      </button>

      {open && (
        <form onSubmit={submit} className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4">
          {error && <div className="md:col-span-4 p-3 text-sm text-red-200" role="alert" style={{ background: 'rgba(127,29,29,0.35)' }}>{error}</div>}
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Nombre de la inversión</label>
            <input required value={form.nombre} onChange={event => setForm({ ...form, nombre: event.target.value })} placeholder="Ej: Boxwill BrandLab" style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Categoría</label>
            <select value={form.categoria} onChange={event => setForm({ ...form, categoria: event.target.value })} style={inputStyle}>
              {CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Costo total de compra*</label>
            <input required type="number" min="0.01" step="0.01" value={form.monto} onChange={event => setForm({ ...form, monto: event.target.value })} placeholder="Ej: 30000" style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Costos extra</label>
            <input type="number" min="0" step="0.01" value={form.costo_operativo} onChange={event => setForm({ ...form, costo_operativo: event.target.value })} placeholder="Ej: 40000" style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fecha de inversión</label>
            <input required type="date" value={form.fecha} onChange={event => setForm({ ...form, fecha: event.target.value })} style={inputStyle} />
          </div>
          <div className="space-y-1">
            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Patrimonio estimado inicial</label>
            <input type="number" min="0" step="0.01" value={form.valor_actual} onChange={event => setForm({ ...form, valor_actual: event.target.value })} placeholder="Precio actual de mercado" style={inputStyle} />
          </div>
          <div className="md:col-span-4">
            <button type="button" onClick={() => setAdvanced(value => !value)} className="text-xs" style={{ color: 'var(--color-bw-secondary)' }}>
              {advanced ? 'Ocultar' : 'Mostrar'} campos avanzados
            </button>
          </div>
          {advanced && (
            <div className="md:col-span-4 grid grid-cols-1 md:grid-cols-4 gap-4 p-3" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
              <div className="space-y-1">
                <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cantidad</label>
                <input type="number" min="0" step="0.0001" value={form.cantidad} onChange={event => setForm({ ...form, cantidad: event.target.value })} style={inputStyle} />
              </div>
              <div className="space-y-1">
                <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Precio unitario</label>
                <input type="number" min="0" step="0.01" value={form.precio_unitario} onChange={event => setForm({ ...form, precio_unitario: event.target.value })} style={inputStyle} />
              </div>
              <div className="space-y-1">
                <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Valor actual unitario</label>
                <input type="number" min="0" step="0.01" value={form.valor_actual_unitario} onChange={event => setForm({ ...form, valor_actual_unitario: event.target.value })} style={inputStyle} />
              </div>
              <div className="space-y-1 md:col-span-4">
                <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Notas / origen</label>
                <input value={form.notas} onChange={event => setForm({ ...form, notas: event.target.value })} style={inputStyle} />
              </div>
            </div>
          )}
          <div className="md:col-span-4 flex justify-end">
            <button type="submit" disabled={saving} className="bw-btn-primary px-6 py-2 text-sm disabled:opacity-40">
              {saving ? 'Registrando...' : 'Registrar inversión'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
