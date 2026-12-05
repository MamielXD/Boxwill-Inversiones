import React, { useState } from 'react';
import { X, Users, Plus, Pencil, Trash2, Building2, User, AlertTriangle } from 'lucide-react';
import { API_URL, S, fmtCompact } from './prestamosUtils';

const EMPTY_FORM = {
  id: null,
  nombre: '',
  tipo_persona: 'natural',
  documento: '',
  telefono: '',
  email: '',
  direccion: '',
  cupo_maximo: '',
  notas: '',
};

export default function ClientesModal({ clientes, onClose, onSaved, onSelectCliente }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const filtered = clientes.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (c.nombre || '').toLowerCase().includes(q) ||
      (c.documento || '').toLowerCase().includes(q) ||
      (c.telefono || '').toLowerCase().includes(q)
    );
  });

  function startNew() {
    setForm(EMPTY_FORM);
    setShowForm(true);
  }

  function startEdit(c) {
    setForm({
      id: c.id,
      nombre: c.nombre || '',
      tipo_persona: c.tipo_persona || 'natural',
      documento: c.documento || '',
      telefono: c.telefono || '',
      email: c.email || '',
      direccion: c.direccion || '',
      cupo_maximo: c.cupo_maximo !== null && c.cupo_maximo !== undefined ? String(c.cupo_maximo) : '',
      notas: c.notas || '',
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.nombre.trim()) return alert('El nombre del cliente es obligatorio');
    setSaving(true);
    try {
      const isEdit = !!form.id;
      const res = await fetch(`${API_URL}?action=cliente`, {
        method: isEdit ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          cupo_maximo: form.cupo_maximo !== '' ? parseFloat(form.cupo_maximo) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando cliente');
      setShowForm(false);
      setForm(EMPTY_FORM);
      await onSaved();
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c) {
    if (!confirm(`¿Eliminar cliente "${c.nombre}"? Sus préstamos cerrados quedarán sin vínculo.`)) return;
    try {
      const res = await fetch(`${API_URL}?action=cliente`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar');
      await onSaved();
    } catch (err) {
      alert(err.message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.9)' }}>
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        {/* Header */}
        <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div className="flex items-center gap-2.5">
            <Users size={18} className="text-violet-400" />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>CRM de Clientes Crediticios</h2>
              <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                Cupos máximos, exposición activa e historial por deudor ({clientes.length})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={startNew}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white"
              style={{ background: '#7c3aed', borderRadius: 0 }}
            >
              <Plus size={13} /> Nuevo Cliente
            </button>
            <button type="button" onClick={onClose} style={{ color: 'var(--color-bw-muted)' }} className="p-1">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {showForm && (
            <form onSubmit={handleSubmit} className="p-4 space-y-3" style={S.raised}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
                  {form.id ? 'Editar Cliente' : 'Registrar Cliente'}
                </span>
                <button type="button" onClick={() => setShowForm(false)} style={{ color: 'var(--color-bw-muted)' }}>
                  <X size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label style={S.label}>Nombre / Razón Social *</label>
                  <input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Nombre completo o empresa" style={S.input} required />
                </div>
                <div>
                  <label style={S.label}>Tipo</label>
                  <select value={form.tipo_persona} onChange={(e) => setForm({ ...form, tipo_persona: e.target.value })} style={S.input}>
                    <option value="natural">Persona Natural</option>
                    <option value="empresa">Empresa / Jurídica</option>
                  </select>
                </div>
                <div>
                  <label style={S.label}>Cédula / NIT</label>
                  <input value={form.documento} onChange={(e) => setForm({ ...form, documento: e.target.value })} placeholder="Ej: 1020304050" style={S.input} />
                </div>
                <div>
                  <label style={S.label}>Teléfono / WhatsApp</label>
                  <input value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="Ej: 3001234567" style={S.input} />
                </div>
                <div>
                  <label style={S.label}>Cupo Máximo (COP)</label>
                  <input type="number" step="0.01" min="0" value={form.cupo_maximo} onChange={(e) => setForm({ ...form, cupo_maximo: e.target.value })} placeholder="Sin límite si vacío" style={S.input} />
                </div>
                <div>
                  <label style={S.label}>Email</label>
                  <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="correo@ejemplo.com" style={S.input} />
                </div>
                <div className="sm:col-span-2">
                  <label style={S.label}>Dirección / Referencias</label>
                  <input value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} placeholder="Ciudad, dirección o codeudor habitual" style={S.input} />
                </div>
                <div className="sm:col-span-3">
                  <label style={S.label}>Notas / Scoring interno</label>
                  <input value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} placeholder="Comportamiento de pago, actividad económica..." style={S.input} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-1.5 text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="px-5 py-1.5 text-xs font-medium text-white disabled:opacity-50" style={{ background: '#7c3aed', borderRadius: 0 }}>
                  {saving ? 'Guardando...' : form.id ? 'Guardar Cambios' : 'Crear Cliente'}
                </button>
              </div>
            </form>
          )}

          {/* Buscador */}
          <div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, documento o teléfono..."
              style={S.input}
            />
          </div>

          {/* Listado */}
          {filtered.length === 0 ? (
            <div className="text-center py-8 text-xs" style={{ color: 'var(--color-bw-muted)', border: '1px dashed var(--color-bw-border)' }}>
              No hay clientes registrados que coincidan.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filtered.map((c) => {
                const r = c.resumen || {};
                const cupo = c.cupo_maximo !== null && c.cupo_maximo !== undefined ? parseFloat(c.cupo_maximo) : null;
                const enCalle = parseFloat(r.capital_en_calle || 0);
                const excedeCupo = cupo !== null && enCalle > cupo;
                return (
                  <div key={c.id} className="p-4 flex flex-col justify-between gap-3" style={{ ...S.card, border: r.num_en_mora > 0 ? '1px solid rgba(239,68,68,0.4)' : '1px solid var(--color-bw-border)' }}>
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {c.tipo_persona === 'empresa' ? (
                            <Building2 size={14} className="text-cyan-400 shrink-0" />
                          ) : (
                            <User size={14} className="text-violet-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold truncate" style={{ color: 'var(--color-bw-white)' }}>{c.nombre}</h4>
                            <p className="text-[11px]" style={{ color: 'var(--color-bw-muted)' }}>
                              {[c.documento ? `ID: ${c.documento}` : null, c.telefono ? `Tel: ${c.telefono}` : null].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button type="button" onClick={() => startEdit(c)} className="p-1.5 hover:text-white" style={{ color: 'var(--color-bw-muted)' }} title="Editar">
                            <Pencil size={12} />
                          </button>
                          <button type="button" onClick={() => handleDelete(c)} className="p-1.5 hover:text-red-400" style={{ color: 'var(--color-bw-muted)' }} title="Eliminar">
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {c.notas && <p className="text-[11px] mt-2 italic" style={{ color: 'var(--color-bw-secondary)' }}>{c.notas}</p>}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 text-[11px]" style={S.divider}>
                      <div>
                        <span style={{ color: 'var(--color-bw-muted)' }}>En calle</span>
                        <p className="font-bold text-violet-400">{fmtCompact(enCalle)}</p>
                      </div>
                      <div>
                        <span style={{ color: 'var(--color-bw-muted)' }}>Interés gen.</span>
                        <p className="font-bold text-emerald-400">{fmtCompact(r.interes_pagado || 0)}</p>
                      </div>
                      <div>
                        <span style={{ color: 'var(--color-bw-muted)' }}>Créditos</span>
                        <p className="font-semibold" style={{ color: 'var(--color-bw-white)' }}>
                          {r.num_activos || 0} act · {r.num_pagados || 0} pag
                        </p>
                      </div>
                    </div>

                    {(cupo !== null || r.num_en_mora > 0 || onSelectCliente) && (
                      <div className="flex items-center justify-between gap-2 pt-2 text-[11px]" style={S.divider}>
                        <div className="flex items-center gap-2">
                          {r.num_en_mora > 0 && (
                            <span className="text-red-400 flex items-center gap-1 font-medium">
                              <AlertTriangle size={11} /> {r.num_en_mora} en mora
                            </span>
                          )}
                          {cupo !== null && (
                            <span className={excedeCupo ? 'text-red-400 font-medium' : ''} style={!excedeCupo ? { color: 'var(--color-bw-muted)' } : {}}>
                              Cupo disp: {fmtCompact(r.cupo_disponible || 0)} / {fmtCompact(cupo)}
                            </span>
                          )}
                        </div>
                        {onSelectCliente && (
                          <button
                            type="button"
                            onClick={() => { onSelectCliente(c.id); onClose(); }}
                            className="text-cyan-400 hover:underline font-medium"
                          >
                            Filtrar cartera →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
