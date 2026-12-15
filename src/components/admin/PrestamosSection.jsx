import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { getLocalDateInput } from '../../utils/localDate';
import {
  HandCoins, PlusCircle, X, Landmark, AlertTriangle, Users, Scale,
  ArrowRightLeft, Search, LayoutGrid, Table2, ChevronLeft, ChevronRight, Check,
} from 'lucide-react';
import EditPrestamoModal from './EditPrestamoModal';
import RefinanciarModal from './RefinanciarModal';
import ClientesModal from './prestamos/ClientesModal';
import SimuladorDecisionModal from './prestamos/SimuladorDecisionModal';
import ComprarCarteraModal from './prestamos/ComprarCarteraModal';
import PagareModal from './prestamos/PagareModal';
import PrestamoCard from './prestamos/PrestamoCard';
import {
  API_URL, CUENTA_API_URL, S, fmt, fmtCompact, calcEA, calcNA,
  MODALIDADES, PERIODICIDADES, LINEAS_CREDITO, GARANTIAS, AGING_META,
  calcularPreviewLocal, getPeriodicidadMeta,
} from './prestamos/prestamosUtils';

const PAGE_SIZE = 10;

function NuevoPrestamoForm({ clientes, config, initialDraft, onSaved, onCancel, onOpenSimulator, onOpenClientes }) {
  const [f, setF] = useState({
    cliente_id: '',
    prestatario: '',
    monto_original: initialDraft?.monto_original || '',
    tasa_mensual: initialDraft?.tasa_mensual || '',
    tasa_mora_mensual: '',
    comision: initialDraft?.comision || '',
    comision_tipo: 'diferida',
    num_cuotas: initialDraft?.num_cuotas || '12',
    modalidad: initialDraft?.modalidad || 'amortizacion',
    periodicidad: initialDraft?.periodicidad || 'mensual',
    linea_credito: 'comercial',
    dias_gracia: '5',
    garantia_tipo: 'ninguna',
    garantia_detalle: '',
    fecha_inicio: getLocalDateInput(),
    notas: '',
    registrar_en_cuenta: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!initialDraft) return;
    setF((prev) => ({
      ...prev,
      monto_original: initialDraft.monto_original ?? prev.monto_original,
      tasa_mensual: initialDraft.tasa_mensual ?? prev.tasa_mensual,
      num_cuotas: initialDraft.num_cuotas ?? prev.num_cuotas,
      comision: initialDraft.comision ?? prev.comision,
      modalidad: initialDraft.modalidad ?? prev.modalidad,
      periodicidad: initialDraft.periodicidad ?? prev.periodicidad,
    }));
  }, [initialDraft]);

  const preview = useMemo(() => {
    if (!f.monto_original || !f.fecha_inicio) return null;
    return calcularPreviewLocal({
      monto: f.monto_original,
      tasaMensual: f.tasa_mensual,
      numCuotas: f.num_cuotas,
      comision: f.comision,
      comisionTipo: f.comision_tipo,
      modalidad: f.modalidad,
      periodicidad: f.periodicidad,
    });
  }, [f.monto_original, f.tasa_mensual, f.num_cuotas, f.comision, f.comision_tipo, f.modalidad, f.periodicidad, f.fecha_inicio]);

  const tasaEA = parseFloat(calcEA(f.tasa_mensual));
  const usuraEA = parseFloat(config?.tasa_usura_ea ?? 29.27);
  const usuraMensual = parseFloat(config?.tasa_usura_mensual ?? ((Math.pow(1 + usuraEA / 100, 1 / 12) - 1) * 100).toFixed(2));
  const civilMensual = parseFloat(config?.tasa_civil_mensual ?? 0.49);
  const superaUsura = parseFloat(f.tasa_mensual || 0) > 0 && tasaEA > usuraEA;
  const moraSuperaUsura = f.tasa_mora_mensual !== '' && parseFloat(f.tasa_mora_mensual) > usuraMensual;
  const perMeta = getPeriodicidadMeta(f.periodicidad);

  const clienteSel = clientes.find((c) => String(c.id) === String(f.cliente_id));
  const cupoDisp = clienteSel?.resumen?.cupo_disponible;
  const superaCupo = cupoDisp !== null && cupoDisp !== undefined && parseFloat(f.monto_original || 0) > cupoDisp;

  async function handleSave(e) {
    e.preventDefault();
    if ((!f.cliente_id && !f.prestatario.trim()) || f.monto_original === '' || f.tasa_mensual === '') {
      return alert('Completa cliente/prestatario, capital y tasa');
    }
    if (f.modalidad !== 'solo_interes' && (!f.num_cuotas || parseInt(f.num_cuotas) <= 0)) {
      return alert('Número de cuotas inválido');
    }
    setSaving(true);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...f,
          cliente_id: f.cliente_id ? parseInt(f.cliente_id) : null,
          monto_original: parseFloat(f.monto_original),
          tasa_mensual: parseFloat(f.tasa_mensual),
          tasa_mora_mensual: f.tasa_mora_mensual !== '' ? parseFloat(f.tasa_mora_mensual) : null,
          comision: parseFloat(f.comision || 0),
          num_cuotas: parseInt(f.num_cuotas || 1),
          dias_gracia: parseInt(f.dias_gracia || 5),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando préstamo');
      onSaved();
    } catch (error) {
      alert(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="mb-6 p-5" style={S.card}>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--color-bw-white)' }}>Nuevo Préstamo Comercial (Boxwill)</h3>
          <p className="text-[11px]" style={{ color: 'var(--color-bw-muted)' }}>Originación formal con control de cliente, mora legal y garantías</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenSimulator(f)}
            className="flex items-center gap-1 text-xs text-cyan-400 hover:underline"
          >
            <Scale size={12} /> Comparar Personal vs Holding
          </button>
          <button type="button" onClick={onCancel} style={{ color: 'var(--color-bw-muted)' }}>
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div>
          <div className="flex items-center justify-between">
            <label style={S.label}>Cliente CRM</label>
            <button type="button" onClick={onOpenClientes} className="text-[10px] text-violet-400 hover:underline mb-1">
              + Gestionar
            </button>
          </div>
          <select
            value={f.cliente_id}
            onChange={(e) => {
              const cid = e.target.value;
              const cli = clientes.find((c) => String(c.id) === cid);
              setF({ ...f, cliente_id: cid, prestatario: cli ? cli.nombre : f.prestatario });
            }}
            style={S.input}
          >
            <option value="">-- Seleccionar o escribir nuevo --</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} {c.resumen?.num_en_mora > 0 ? '⚠ Mora' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={S.label}>Nombre Prestatario *</label>
          <input
            value={f.prestatario}
            onChange={(e) => setF({ ...f, prestatario: e.target.value, cliente_id: '' })}
            placeholder="Nombre o razón social"
            style={S.input}
          />
        </div>

        <div>
          <label style={S.label}>Línea de Crédito</label>
          <select value={f.linea_credito} onChange={(e) => setF({ ...f, linea_credito: e.target.value })} style={S.input}>
            {LINEAS_CREDITO.filter((l) => l.value !== 'cartera_adquirida').map((l) => (
              <option key={l.value} value={l.value}>{l.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label style={S.label}>Capital Prestado (COP) *</label>
          <input type="number" step="0.01" value={f.monto_original} onChange={(e) => setF({ ...f, monto_original: e.target.value })} placeholder="Ej: 2000000" style={S.input} />
          {superaCupo && (
            <p className="text-[11px] text-amber-400 mt-1">Supera el cupo disponible del cliente ({fmtCompact(cupoDisp)}).</p>
          )}
        </div>

        <div>
          <label style={S.label}>Tasa Mensual (%) *</label>
          <input type="number" step="0.01" min="0" value={f.tasa_mensual} onChange={(e) => setF({ ...f, tasa_mensual: e.target.value })} placeholder="Ej: 2.5" style={S.input} />
          {parseFloat(f.tasa_mensual) > 0 && (
            <p className={`text-[11px] mt-1 ${superaUsura ? 'text-red-400' : 'text-violet-400'}`}>
              ≈ {tasaEA}% E.A. · {calcNA(f.tasa_mensual)}% N.A. {superaUsura ? `(> ${usuraEA}% usura)` : ''}
            </p>
          )}
        </div>

        <div>
          <label style={S.label}>Tasa Mora Mensual (%)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={f.tasa_mora_mensual}
            onChange={(e) => setF({ ...f, tasa_mora_mensual: e.target.value })}
            placeholder={
              parseFloat(f.tasa_mensual) > 0
                ? `Auto: ${Math.min(parseFloat(f.tasa_mensual) * 1.5, usuraMensual).toFixed(2)}% (máx. usura ${usuraMensual}%)`
                : f.garantia_tipo === 'pagare'
                  ? `Auto: ${usuraMensual}% (Pagaré / Usura)`
                  : `Auto: ${civilMensual}% (6% E.A. civil)`
            }
            style={S.input}
          />
          {moraSuperaUsura && (
            <p className="text-[11px] text-amber-400 mt-1">
              El sistema limitará la mora al techo legal vigente ({usuraMensual}%/m · {usuraEA}% E.A.).
            </p>
          )}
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
          <label style={S.label}>{f.modalidad === 'solo_interes' ? 'Periodos ref.' : 'Número de Cuotas *'}</label>
          <input
            type="number"
            min="1"
            disabled={f.modalidad === 'solo_interes'}
            value={f.num_cuotas}
            onChange={(e) => setF({ ...f, num_cuotas: e.target.value })}
            style={{ ...S.input, opacity: f.modalidad === 'solo_interes' ? 0.45 : 1 }}
          />
        </div>

        <div>
          <label style={S.label}>Comisión / Estudio (COP)</label>
          <input type="number" step="0.01" min="0" value={f.comision} onChange={(e) => setF({ ...f, comision: e.target.value })} placeholder="Ej: 50000" style={S.input} />
        </div>

        <div>
          <label style={S.label}>Tipo de Comisión</label>
          <select value={f.comision_tipo} onChange={(e) => setF({ ...f, comision_tipo: e.target.value })} style={S.input}>
            <option value="diferida">Diferida en cuotas</option>
            <option value="descontada">Descontada al desembolso</option>
          </select>
        </div>

        <div>
          <label style={S.label}>Fecha de Inicio *</label>
          <input type="date" value={f.fecha_inicio} onChange={(e) => setF({ ...f, fecha_inicio: e.target.value })} style={S.input} />
        </div>

        <div>
          <label style={S.label}>Garantía</label>
          <select value={f.garantia_tipo} onChange={(e) => setF({ ...f, garantia_tipo: e.target.value })} style={S.input}>
            {GARANTIAS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </div>

        <div>
          <label style={S.label}>Días de Gracia</label>
          <input type="number" min="0" value={f.dias_gracia} onChange={(e) => setF({ ...f, dias_gracia: e.target.value })} style={S.input} />
        </div>

        <div>
          <label style={S.label}>Detalle de Garantía</label>
          <input value={f.garantia_detalle} onChange={(e) => setF({ ...f, garantia_detalle: e.target.value })} placeholder="Pagaré #, codeudor, prenda..." style={S.input} />
        </div>

        <div className="sm:col-span-3">
          <label style={S.label}>Notas del Contrato</label>
          <input value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} placeholder="Destino del crédito, acuerdos especiales..." style={S.input} />
        </div>
      </div>

      {superaUsura && (
        <div className="mb-4 p-3 flex items-center gap-2 text-xs text-red-400" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)' }}>
          <AlertTriangle size={14} className="shrink-0" />
          <span>Alerta legal: {tasaEA}% E.A. supera el umbral configurado de Tasa de Usura ({usuraEA}% E.A.).</span>
        </div>
      )}

      {preview && (
        <div className="mb-4 p-4" style={{ background: 'rgba(139,92,246,0.05)', border: '1px solid rgba(139,92,246,0.25)' }}>
          <p className="text-xs font-semibold text-violet-400 mb-2 uppercase tracking-wider">Vista Previa Financiera</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div>
              <p className="text-xs mb-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                {preview.esSoloInteres ? `Interés ${perMeta.sufijo}` : `Cuota ${perMeta.label}`}
              </p>
              <p className="font-bold" style={{ color: 'var(--color-bw-white)' }}>{fmt(preview.cuota)}</p>
            </div>
            <div>
              <p className="text-xs mb-0.5" style={{ color: 'var(--color-bw-muted)' }}>Total a Recibir</p>
              <p className="font-bold text-emerald-400">{preview.totalPagar !== null ? fmt(preview.totalPagar) : 'Capital abierto'}</p>
            </div>
            <div>
              <p className="text-xs mb-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                {preview.esSoloInteres ? 'Renta / Periodo' : 'Ganancia Bruta'}
              </p>
              <p className="font-bold text-emerald-400">{fmt(preview.totalIntereses)}</p>
            </div>
            <div>
              <p className="text-xs mb-0.5" style={{ color: 'var(--color-bw-muted)' }}>Desembolso Neto</p>
              <p className="font-bold text-cyan-400">
                {fmt(f.comision_tipo === 'descontada' ? Math.max(0, parseFloat(f.monto_original || 0) - parseFloat(f.comision || 0)) : parseFloat(f.monto_original || 0))}
              </p>
            </div>
          </div>
        </div>
      )}

      <label className="flex items-center gap-2.5 mb-4 cursor-pointer">
        <input type="checkbox" checked={f.registrar_en_cuenta} onChange={(e) => setF({ ...f, registrar_en_cuenta: e.target.checked })} className="accent-cyan-500 w-4 h-4" />
        <div className="flex items-center gap-1.5">
          <Landmark size={13} className="text-cyan-400" />
          <span className="text-xs text-cyan-300">Registrar desembolso en Cuenta Bancaria al crear</span>
        </div>
      </label>

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="px-6 py-2.5 text-white text-sm font-medium disabled:opacity-50" style={{ background: '#7c3aed', borderRadius: 0 }}>
          {saving ? 'Creando...' : 'Crear Préstamo'}
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2.5 text-sm" style={{ color: 'var(--color-bw-muted)' }}>Cancelar</button>
      </div>
    </form>
  );
}

export default function PrestamosSection({ onChanged }) {
  const [prestamos, setPrestamos] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [alertas, setAlertas] = useState(null);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [formDraft, setFormDraft] = useState(null);
  const [showClientesModal, setShowClientesModal] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [simInitial, setSimInitial] = useState(null);
  const [showComprarCartera, setShowComprarCartera] = useState(false);

  const [editingPrestamo, setEditingPrestamo] = useState(null);
  const [refinanciandoPrestamo, setRefinanciandoPrestamo] = useState(null);
  const [pagarePrestamo, setPagarePrestamo] = useState(null);
  const [editingIBC, setEditingIBC] = useState(false);
  const [ibcInput, setIbcInput] = useState('19.51');

  // Filtros y vista escalable
  const [search, setSearch] = useState('');
  const [estadoFilter, setEstadoFilter] = useState('activos'); // activos | en_mora | pagado | refinanciado | castigado | todos
  const [clienteFilter, setClienteFilter] = useState('');
  const [origenFilter, setOrigenFilter] = useState('');
  const [agingFilter, setAgingFilter] = useState('');
  const [viewMode, setViewMode] = useState('cards'); // cards | table
  const [page, setPage] = useState(1);

  const fetchAll = useCallback(async () => {
    try {
      const [pRes, mRes, cRes, aRes, cfgRes] = await Promise.all([
        fetch(API_URL, { credentials: 'include' }),
        fetch(`${API_URL}?action=metrics`, { credentials: 'include' }),
        fetch(`${API_URL}?action=clientes`, { credentials: 'include' }),
        fetch(`${API_URL}?action=alertas`, { credentials: 'include' }),
        fetch(`${API_URL}?action=config`, { credentials: 'include' }),
      ]);
      if (pRes.ok) setPrestamos(await pRes.json());
      if (mRes.ok) setMetrics(await mRes.json());
      if (cRes.ok) setClientes(await cRes.json());
      if (aRes.ok) setAlertas(await aRes.json());
      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        setConfig(cfgData);
        setIbcInput(String(cfgData.ibc_ea ?? 19.51));
      }
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const notifyAndReload = useCallback(async () => {
    await fetchAll();
    if (onChanged) await onChanged();
  }, [fetchAll, onChanged]);

  async function handleDelete(id) {
    await fetch(API_URL, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await notifyAndReload();
  }

  async function handleSaveEdit(updatedData) {
    const res = await fetch(API_URL, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedData),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error actualizando');
    await notifyAndReload();
  }

  async function handleCastigar(prestamo) {
    const motivo = prompt(`Castigar préstamo #${prestamo.id} (${prestamo.prestatario}) como incobrable.\nMotivo:`, 'Cartera irrecuperable');
    if (motivo === null) return;
    try {
      const res = await fetch(`${API_URL}?action=castigar`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prestamo_id: prestamo.id, motivo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al castigar');
      await notifyAndReload();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleSaveIBC(e) {
    e.preventDefault();
    const ibc = parseFloat(ibcInput);
    if (isNaN(ibc) || ibc < 0) return alert('IBC inválido');
    try {
      const cfgRes = await fetch(`${CUENTA_API_URL}?action=config`, { credentials: 'include' });
      const actual = cfgRes.ok ? await cfgRes.json() : {};
      const res = await fetch(`${CUENTA_API_URL}?action=config`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre_banco: actual.nombre_banco || 'Cuenta Alto Rendimiento',
          tasa_rendimiento: parseFloat(actual.tasa_rendimiento ?? 8),
          porcentaje_salario: parseFloat(actual.porcentaje_salario ?? 0),
          ibc_ea: ibc,
          tasa_usura_ea: parseFloat((ibc * 1.5).toFixed(2)),
        }),
      });
      if (!res.ok) throw new Error('Error guardando IBC');
      setEditingIBC(false);
      await fetchAll();
    } catch (err) {
      alert(err.message);
    }
  }

  const filteredPrestamos = useMemo(() => {
    return prestamos.filter((p) => {
      if (estadoFilter === 'activos' && !['activo', 'vencido'].includes(p.estado)) return false;
      if (estadoFilter === 'en_mora' && (!['activo', 'vencido'].includes(p.estado) || !p.en_mora)) return false;
      if (['pagado', 'refinanciado', 'castigado'].includes(estadoFilter) && p.estado !== estadoFilter) return false;
      if (clienteFilter && String(p.cliente_id) !== String(clienteFilter)) return false;
      if (origenFilter && p.tipo_origen !== origenFilter) return false;
      if (agingFilter && p.aging_bucket !== agingFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          (p.prestatario || '').toLowerCase().includes(q) ||
          (p.notas || '').toLowerCase().includes(q) ||
          (p.cedente || '').toLowerCase().includes(q) ||
          (p.garantia_detalle || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [prestamos, estadoFilter, clienteFilter, origenFilter, agingFilter, search]);

  useEffect(() => { setPage(1); }, [estadoFilter, clienteFilter, origenFilter, agingFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredPrestamos.length / PAGE_SIZE));
  const paginatedPrestamos = filteredPrestamos.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedClienteObj = clienteFilter ? clientes.find((c) => String(c.id) === String(clienteFilter)) : null;

  return (
    <div className="mb-8 bw-finance-unified">
      {editingPrestamo && (
        <EditPrestamoModal
          prestamo={editingPrestamo}
          clientes={clientes}
          onClose={() => setEditingPrestamo(null)}
          onSave={handleSaveEdit}
        />
      )}

      {refinanciandoPrestamo && (
        <RefinanciarModal
          prestamo={refinanciandoPrestamo}
          onClose={() => setRefinanciandoPrestamo(null)}
          onSuccess={() => notifyAndReload()}
        />
      )}

      {showClientesModal && (
        <ClientesModal
          clientes={clientes}
          onClose={() => setShowClientesModal(false)}
          onSaved={fetchAll}
          onSelectCliente={(cid) => setClienteFilter(String(cid))}
        />
      )}

      {showSimulator && (
        <SimuladorDecisionModal
          config={config}
          initialValues={simInitial}
          onClose={() => { setShowSimulator(false); setSimInitial(null); }}
          onConfigUpdated={fetchAll}
          onUseInNewLoan={(draft) => { setFormDraft(draft); setShowForm(true); }}
        />
      )}

      {showComprarCartera && (
        <ComprarCarteraModal
          clientes={clientes}
          onClose={() => setShowComprarCartera(false)}
          onSuccess={() => notifyAndReload()}
        />
      )}

      {pagarePrestamo && (
        <PagareModal
          prestamo={pagarePrestamo}
          cliente={clientes.find((c) => String(c.id) === String(pagarePrestamo.cliente_id))}
          config={config}
          onClose={() => setPagarePrestamo(null)}
        />
      )}

      {/* Header Empresarial */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 flex items-center justify-center" style={{ background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.25)' }}>
            <HandCoins size={14} className="text-violet-400" />
          </div>
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Cartera de Préstamos · Unidad de Negocio</h2>
            <p className="text-xs flex items-center gap-2 flex-wrap" style={{ color: 'var(--color-bw-muted)' }}>
              <span>Originación comercial, compra de cartera, mora legal y cobranza</span>
              {config && !editingIBC && (
                <button
                  type="button"
                  onClick={() => setEditingIBC(true)}
                  className="text-[11px] text-cyan-400 hover:underline"
                  title="Actualizar Interés Bancario Corriente (Superfinanciera)"
                >
                  · IBC: {config.ibc_ea}% E.A. → Usura: {config.tasa_usura_ea}% E.A. ({config.tasa_usura_mensual}%/m) ✎
                </button>
              )}
            </p>
            {editingIBC && (
              <form onSubmit={handleSaveIBC} className="flex items-center gap-2 mt-1.5 text-xs">
                <span style={{ color: 'var(--color-bw-muted)' }}>IBC E.A. (%):</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={ibcInput}
                  onChange={(e) => setIbcInput(e.target.value)}
                  className="w-20 px-2 py-0.5 text-xs text-cyan-300"
                  style={{ ...S.raised, borderRadius: 0 }}
                />
                <span style={{ color: 'var(--color-bw-secondary)' }}>→ Usura: {(parseFloat(ibcInput || 0) * 1.5).toFixed(2)}% E.A.</span>
                <button type="submit" className="px-2 py-0.5 text-white bg-cyan-700">Guardar</button>
                <button type="button" onClick={() => setEditingIBC(false)} style={{ color: 'var(--color-bw-muted)' }}>✕</button>
              </form>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowClientesModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs transition-colors"
            style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', color: 'var(--color-bw-secondary)', borderRadius: 0 }}
          >
            <Users size={13} /> Clientes ({clientes.length})
          </button>
          <button
            type="button"
            onClick={() => { setSimInitial(null); setShowSimulator(true); }}
            className="flex items-center gap-1.5 px-3 py-2 text-cyan-400 text-xs transition-colors"
            style={{ background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.25)', borderRadius: 0 }}
          >
            <Scale size={13} /> Personal vs Holding
          </button>
          <button
            type="button"
            onClick={() => setShowComprarCartera(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-amber-400 text-xs transition-colors"
            style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 0 }}
          >
            <ArrowRightLeft size={13} /> Comprar Cartera
          </button>
          <button
            type="button"
            onClick={() => { setFormDraft(null); setShowForm(!showForm); }}
            className="flex items-center gap-1.5 px-3 py-2 text-white text-xs font-medium transition-colors"
            style={{ background: '#7c3aed', borderRadius: 0 }}
          >
            <PlusCircle size={13} /> Nuevo Préstamo
          </button>
        </div>
      </div>

      {showForm && (
        <NuevoPrestamoForm
          clientes={clientes}
          config={config}
          initialDraft={formDraft}
          onSaved={() => { setShowForm(false); setFormDraft(null); notifyAndReload(); }}
          onCancel={() => { setShowForm(false); setFormDraft(null); }}
          onOpenSimulator={(draft) => { setSimInitial(draft); setShowSimulator(true); }}
          onOpenClientes={() => setShowClientesModal(true)}
        />
      )}

      {/* KPIs Ejecutivos */}
      {metrics && (
        <div className="space-y-3 mb-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4" style={S.card}>
              <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Capital en Calle</p>
              <p className="text-xl font-bold text-violet-400">{fmt(metrics.capital_en_calle)}</p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                {metrics.num_prestamos_activos} activos · Tasa prom. {metrics.tasa_promedio_ponderada_mensual}%/m ({metrics.tasa_promedio_ponderada_ea}% E.A.)
              </p>
            </div>
            <div className="p-4" style={S.card}>
              <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Cartera Hoy (Liquidación)</p>
              <p className="text-xl font-bold text-cyan-400">{fmt(metrics.cartera_liquidacion_con_mora ?? metrics.cartera_liquidacion)}</p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                Int. por cobrar: {fmt(metrics.interes_en_cartera)} {metrics.total_mora_por_cobrar > 0 ? `+ ${fmtCompact(metrics.total_mora_por_cobrar)} mora` : ''}
              </p>
            </div>
            <div className="p-4" style={S.card}>
              <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Interés + Mora Cobrada</p>
              <p className="text-xl font-bold text-emerald-400">{fmt(metrics.total_interes_recibido)}</p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                Recuperado total: {fmtCompact(metrics.total_recuperado)}
              </p>
            </div>
            <div className="p-4" style={{ ...S.card, border: metrics.num_en_mora > 0 ? '1px solid rgba(239,68,68,0.4)' : S.card.border }}>
              <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Morosidad (PAR)</p>
              <p className={`text-xl font-bold ${metrics.indice_morosidad_pct > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                {metrics.indice_morosidad_pct ?? 0}%
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>
                {metrics.num_en_mora || 0} mora · {metrics.num_en_gracia || 0} gracia · {metrics.num_castigados || 0} castig.
              </p>
            </div>
          </div>

          {/* Aging de Cartera + Alertas rápidas */}
          {metrics.aging && (
            <div className="p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]" style={S.card}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="uppercase tracking-wider mr-1" style={{ color: 'var(--color-bw-muted)' }}>Aging:</span>
                {Object.entries(AGING_META).map(([key, meta]) => {
                  const count = metrics.aging[key] || 0;
                  const active = agingFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setAgingFilter(active ? '' : key);
                        if (!active) setEstadoFilter('activos');
                      }}
                      className={`px-2 py-0.5 transition-opacity ${meta.color} ${count === 0 && !active ? 'opacity-40' : ''}`}
                      style={{
                        background: active ? meta.bg : 'var(--color-bw-raised)',
                        border: `1px solid ${active ? meta.border : 'var(--color-bw-border)'}`,
                        borderRadius: 0,
                      }}
                    >
                      {meta.label}: <strong>{count}</strong>
                    </button>
                  );
                })}
              </div>
              {alertas?.summary && (alertas.summary.count_mora > 0 || alertas.summary.count_gracia > 0 || alertas.summary.count_proximos > 0) && (
                <div className="text-amber-300 flex items-center gap-2">
                  <AlertTriangle size={12} />
                  <span>
                    Alertas: {alertas.summary.count_mora} mora · {alertas.summary.count_gracia} gracia · {alertas.summary.count_proximos} vencen ≤7d
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Toolbar de Filtros y Vista */}
      <div className="p-3 mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-center" style={S.card}>
        <div className="relative lg:col-span-2">
          <Search size={13} className="absolute left-2.5 top-2.5" style={{ color: 'var(--color-bw-muted)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente, garantía, cedente, notas..."
            style={{ ...S.input, paddingLeft: '1.85rem' }}
          />
        </div>

        <select value={estadoFilter} onChange={(e) => { setEstadoFilter(e.target.value); setAgingFilter(''); }} style={S.input}>
          <option value="activos">Activos</option>
          <option value="en_mora">Solo En Mora</option>
          <option value="pagado">Pagados / Completados</option>
          <option value="refinanciado">Refinanciados</option>
          <option value="castigado">Castigados</option>
          <option value="todos">Todos los Estados</option>
        </select>

        <select value={clienteFilter} onChange={(e) => setClienteFilter(e.target.value)} style={S.input}>
          <option value="">Todos los Clientes</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>

        <select value={origenFilter} onChange={(e) => setOrigenFilter(e.target.value)} style={S.input}>
          <option value="">Cualquier Origen</option>
          <option value="originacion_propia">Originación Propia</option>
          <option value="compra_cartera">Cartera Adquirida (Cesión)</option>
        </select>

        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`px-3 py-2 text-xs flex items-center gap-1 ${viewMode === 'cards' ? 'text-white bg-violet-600' : 'text-gray-400'}`}
            style={{ border: '1px solid var(--color-bw-border-strong)', borderRadius: 0 }}
            title="Vista Tarjetas"
          >
            <LayoutGrid size={13} />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3 py-2 text-xs flex items-center gap-1 ${viewMode === 'table' ? 'text-white bg-violet-600' : 'text-gray-400'}`}
            style={{ border: '1px solid var(--color-bw-border-strong)', borderRadius: 0 }}
            title="Vista Tabla Ejecutiva"
          >
            <Table2 size={13} />
          </button>
        </div>
      </div>

      {/* Resumen consolidado del cliente filtrado */}
      {selectedClienteObj && (
        <div className="mb-4 p-4 flex flex-wrap items-center justify-between gap-4 text-xs" style={{ background: 'rgba(139,92,246,0.06)', border: '1px solid rgba(139,92,246,0.3)' }}>
          <div>
            <p className="font-bold text-sm text-white">{selectedClienteObj.nombre}</p>
            <p style={{ color: 'var(--color-bw-muted)' }}>
              {[selectedClienteObj.documento ? `ID: ${selectedClienteObj.documento}` : null, selectedClienteObj.telefono ? `Tel: ${selectedClienteObj.telefono}` : null].filter(Boolean).join(' · ') || 'Cliente CRM'}
            </p>
          </div>
          <div className="flex flex-wrap gap-5">
            <div>
              <span style={{ color: 'var(--color-bw-muted)' }}>Capital en calle</span>
              <p className="font-bold text-violet-300">{fmtCompact(selectedClienteObj.resumen?.capital_en_calle || 0)}</p>
            </div>
            <div>
              <span style={{ color: 'var(--color-bw-muted)' }}>Interés generado</span>
              <p className="font-bold text-emerald-400">{fmtCompact(selectedClienteObj.resumen?.interes_pagado || 0)}</p>
            </div>
            {selectedClienteObj.resumen?.cupo_disponible !== null && (
              <div>
                <span style={{ color: 'var(--color-bw-muted)' }}>Cupo disponible</span>
                <p className="font-bold text-cyan-400">{fmtCompact(selectedClienteObj.resumen?.cupo_disponible || 0)}</p>
              </div>
            )}
          </div>
          <button type="button" onClick={() => setClienteFilter('')} className="text-xs text-gray-400 hover:text-white">
            Quitar filtro ✕
          </button>
        </div>
      )}

      {/* Listado */}
      {loading ? (
        <div className="text-center py-8 text-sm" style={{ color: 'var(--color-bw-muted)' }}>Cargando cartera de préstamos...</div>
      ) : filteredPrestamos.length === 0 ? (
        <div className="text-center py-8 text-sm" style={{ color: 'var(--color-bw-muted)', border: '1px dashed var(--color-bw-border)' }}>
          No hay préstamos para los filtros seleccionados.
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-x-auto" style={S.card}>
          <table className="w-full text-xs">
            <thead style={{ background: 'var(--color-bw-raised)', borderBottom: '1px solid var(--color-bw-border)' }}>
              <tr>
                {['Cliente', 'Origen / Modalidad', 'Capital Orig.', 'Saldo Cap.', 'Tasa', 'Próx. Cuota', 'Vencimiento', 'Estado', 'Acciones'].map((h, i) => (
                  <th key={h} className={`py-2.5 px-3 font-medium uppercase ${i >= 2 && i <= 5 ? 'text-right' : i === 8 ? 'text-center' : 'text-left'}`} style={{ color: 'var(--color-bw-muted)' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedPrestamos.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                  <td className="py-2.5 px-3 font-medium text-white">
                    {p.prestatario}
                    {p.garantia_tipo && p.garantia_tipo !== 'ninguna' && (
                      <span className="block text-[10px] text-cyan-400">{p.garantia_tipo}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3" style={{ color: 'var(--color-bw-secondary)' }}>
                    {p.tipo_origen === 'compra_cartera' ? `Cesión (${p.cedente})` : 'Propio'} · {p.modalidad}
                  </td>
                  <td className="py-2.5 px-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{fmtCompact(p.monto_original)}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-violet-300">{fmtCompact(p.saldo_capital)}</td>
                  <td className="py-2.5 px-3 text-right">{p.tasa_mensual}%/m</td>
                  <td className="py-2.5 px-3 text-right text-emerald-400">{fmtCompact(p.en_mora ? p.cuota_con_mora : (p.modalidad === 'solo_interes' ? p.cuota : p.pendiente_cuota))}</td>
                  <td className={`py-2.5 px-3 ${p.en_mora ? 'text-red-400 font-semibold' : ''}`} style={!p.en_mora ? { color: 'var(--color-bw-secondary)' } : {}}>
                    {p.proxima_cuota?.fecha_vencimiento || (p.modalidad === 'solo_interes' ? 'Rotativo' : '—')}
                  </td>
                  <td className="py-2.5 px-3">
                    {p.estado === 'pagado' ? (
                      <span className="text-green-400 flex items-center gap-1"><Check size={11} /> Pagado</span>
                    ) : p.en_mora ? (
                      <span className="text-red-400 font-semibold">Mora +{p.dias_atraso}d</span>
                    ) : p.en_gracia ? (
                      <span className="text-amber-400">Gracia</span>
                    ) : (
                      <span className="text-violet-400 uppercase text-[10px]">{p.estado}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      className="text-cyan-400 hover:underline mr-2"
                    >
                      Operar
                    </button>
                    <button type="button" onClick={() => setEditingPrestamo(p)} className="text-gray-400 hover:text-white">
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedPrestamos.map((p) => (
            <PrestamoCard
              key={p.id}
              prestamo={p}
              onPagoAdded={notifyAndReload}
              onDeleted={handleDelete}
              onEdit={setEditingPrestamo}
              onRefinanciar={setRefinanciandoPrestamo}
              onCastigar={handleCastigar}
              onPagare={setPagarePrestamo}
            />
          ))}
        </div>
      )}

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 pt-3 text-xs" style={S.divider}>
          <span style={{ color: 'var(--color-bw-muted)' }}>
            Mostrando {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredPrestamos.length)} de {filteredPrestamos.length} créditos
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((x) => Math.max(1, x - 1))}
              className="px-2.5 py-1 disabled:opacity-30 flex items-center gap-1"
              style={S.raised}
            >
              <ChevronLeft size={13} /> Anterior
            </button>
            <span style={{ color: 'var(--color-bw-secondary)' }}>Página {page} / {totalPages}</span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((x) => Math.min(totalPages, x + 1))}
              className="px-2.5 py-1 disabled:opacity-30 flex items-center gap-1"
              style={S.raised}
            >
              Siguiente <ChevronRight size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
