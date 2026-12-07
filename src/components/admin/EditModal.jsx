import React, { useState, useEffect } from 'react';
import { X, Unlock, Lock, AlertTriangle } from 'lucide-react';

const CATEGORIAS = [
  'Tecnología', 'Electrónica', 'Ropa y Accesorios', 'Equity / Empresas',
  'Bienes Raíces', 'Vehículos', 'Servicios', 'Otro', 'Sin categoría',
];

// Estilos de input reutilizables
const inputStyle = {
  background: 'var(--color-bw-raised)',
  border: '1px solid var(--color-bw-border-strong)',
  color: 'var(--color-bw-white)',
  borderRadius: 0,
  width: '100%',
  padding: '0.625rem 0.75rem',
  fontSize: 'var(--text-bw-sm)',
};

const labelStyle = {
  display: 'block',
  fontSize: 'var(--text-bw-xs)',
  color: 'var(--color-bw-muted)',
  marginBottom: '0.375rem',
};

export default function EditModal({ row, onClose, onSave }) {
  const [f, setF] = useState({});
  const [advancedMode, setAdvancedMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (row) {
      setF({
        nombre: row.nombre || '',
        monto: row.monto || '',
        categoria: row.categoria || 'Sin categoría',
        fecha: row.fecha || '',
        costo_operativo: row.costo_operativo || '',
        valor_actual: row.valor_actual || '',
        notas: row.notas || '',
        cantidad: row.cantidad || '',
        precio_unitario: row.precio_unitario || '',
        valor_actual_unitario: row.valor_actual_unitario || '',
      });
      setAdvancedMode(false);
      setError('');
    }
  }, [row]);

  if (!row) return null;

  async function handleSave() {
    setError('');
    setSaving(true);
    try {
      await onSave(row.id, {
        costo_operativo: f.costo_operativo !== '' ? parseFloat(f.costo_operativo) : 0,
        valor_actual: f.valor_actual !== '' ? parseFloat(f.valor_actual) : null,
        notas: f.notas || null,
        ...(advancedMode ? {
          nombre: f.nombre,
          monto: parseFloat(f.monto),
          categoria: f.categoria,
          fecha: f.fecha,
        } : {}),
      });
      onClose();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.85)' }}>
      <div
        className="w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto"
        style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div>
            <h2 className="text-lg font-bold" style={{ color: 'var(--color-bw-white)', letterSpacing: 'var(--tracking-bw-tight)' }}>
              Editar Inversión
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>{row.nombre}</p>
          </div>
          <button onClick={onClose} className="transition-colors" style={{ color: 'var(--color-bw-muted)' }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--color-bw-white)'}
            onMouseLeave={e => e.currentTarget.style.color = 'var(--color-bw-muted)'}
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-6">

          {error && <div className="p-3 text-sm text-red-200" role="alert" style={{ background: 'rgba(127,29,29,0.35)' }}>{error}</div>}

          {/* Valuación */}
          <div>
            <h3 className="bw-eyebrow mb-4">Valuación y datos de inversión</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label style={labelStyle}>Costos operativos de compra</label>
                <input type="number" min="0" step="0.01" value={f.costo_operativo} onChange={e => setF({ ...f, costo_operativo: e.target.value })} placeholder="0" style={inputStyle} />
              </div>
              <div className="space-y-1">
                <label style={labelStyle}>Valor de mercado / patrimonio estimado</label>
                <input type="number" min="0" step="0.01" value={f.valor_actual} onChange={e => setF({ ...f, valor_actual: e.target.value })} placeholder="Precio actual de mercado" style={{ ...inputStyle, border: '1px solid rgba(96,165,250,0.4)' }} />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label style={labelStyle}>Notas</label>
                <textarea rows={2} value={f.notas} onChange={e => setF({ ...f, notas: e.target.value })} placeholder="Observaciones, compradores, plataforma usada..."
                  style={{ ...inputStyle, resize: 'none' }} />
              </div>
            </div>
          </div>

          {/* Modo Avanzado */}
          <div className="pt-4" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
            <button
              type="button"
              onClick={() => setAdvancedMode(!advancedMode)}
              className="flex items-center gap-2 text-sm font-medium transition-colors px-4 py-2"
              style={{
                background: advancedMode ? 'rgba(194,65,12,0.15)' : 'var(--color-bw-raised)',
                border: advancedMode ? '1px solid rgba(194,65,12,0.4)' : '1px solid var(--color-bw-border-strong)',
                color: advancedMode ? '#fb923c' : 'var(--color-bw-secondary)',
                borderRadius: 0,
              }}
            >
              {advancedMode ? <Unlock size={13} /> : <Lock size={13} />}
              {advancedMode ? 'Modo Avanzado Activo' : 'Activar Modo Avanzado'}
              {!advancedMode && <span className="text-xs ml-1" style={{ color: 'var(--color-bw-muted)' }}>(editar datos clave)</span>}
            </button>

            {advancedMode && (
              <div className="mt-4 p-4" style={{ background: 'rgba(194,65,12,0.06)', border: '1px solid rgba(194,65,12,0.2)' }}>
                <div className="flex items-center gap-2 mb-4 text-orange-400">
                  <AlertTriangle size={14} />
                  <span className="text-xs font-medium">Modo Avanzado: Cambiar estos valores afecta los cálculos históricos de ROI y E.A.%</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1 sm:col-span-2">
                    <label style={{ ...labelStyle, color: '#fdba74' }}>Nombre / Activo</label>
                    <input type="text" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} style={{ ...inputStyle, border: '1px solid rgba(194,65,12,0.4)' }} />
                  </div>
                  <div className="space-y-1">
                    <label style={{ ...labelStyle, color: '#fdba74' }}>Costo de Compra / Capital Inicial</label>
                    <input type="number" value={f.monto} onChange={e => setF({ ...f, monto: e.target.value })} style={{ ...inputStyle, border: '1px solid rgba(194,65,12,0.4)' }} />
                  </div>

                  <div className="space-y-1">
                    <label style={{ ...labelStyle, color: '#fdba74' }}>Fecha de Compra / Inversión</label>
                    <input type="date" value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} style={{ ...inputStyle, border: '1px solid rgba(194,65,12,0.4)' }} />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label style={{ ...labelStyle, color: '#fdba74' }}>Categoría</label>
                    <select value={f.categoria} onChange={e => setF({ ...f, categoria: e.target.value })} style={{ ...inputStyle, border: '1px solid rgba(194,65,12,0.4)' }}>
                      {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 p-6" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
          <button onClick={onClose} disabled={saving} className="bw-btn-ghost text-sm px-5 py-2.5 disabled:opacity-40">Cancelar</button>
          <button onClick={handleSave} disabled={saving} className="px-6 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-40" style={{ borderRadius: 0 }}>
            {saving ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </div>
    </div>
  );
}