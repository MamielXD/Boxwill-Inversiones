import React, { useCallback, useEffect, useState } from 'react';
import { getLocalDateInput } from '../../utils/localDate';
import MetricsCards from './MetricsCards';
import DistributionChart from './DistributionChart';
import PortfolioAnalysis from './PortfolioAnalysis';
import EditModal from './EditModal';
import PortfolioInvestmentForm from './PortfolioInvestmentForm';
import SellInvestmentModal from './SellInvestmentModal';
import BrandLabSection from './BrandLabSection';
import CuentaBancariaSection from './CuentaBancariaSection';
import AccionesSection from './AccionesSection';
import PrestamosSection from './PrestamosSection';
import HerramientasSection from './HerramientasSection';
import PanelSettings, { SECTION_DEFS } from './PanelSettings';
import DespieceModal from './DespieceModal';
import { Edit2, Trash2, AlertTriangle, Info, DollarSign, PlusCircle, Wrench, Boxes, ChevronUp, ChevronDown, Layers, BarChart2, TrendingUp, TrendingDown, X, LayoutDashboard, Settings2, LogOut } from 'lucide-react';

const API_URL = import.meta.env.PUBLIC_API_URL + '/inversiones.php';
const CUENTA_API = import.meta.env.PUBLIC_API_URL + '/cuenta.php';
const PRESTAMOS_API = import.meta.env.PUBLIC_API_URL + '/prestamos.php';
const HERRAMIENTAS_API = import.meta.env.PUBLIC_API_URL + '/herramientas.php';
const ACCIONES_API = import.meta.env.PUBLIC_API_URL + '/acciones_usa.php';

function parseApiJson(response, text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} respondió con un formato no JSON (HTTP ${response.status}).`);
  }
}

// Estilos reutilizables del panel
const S = {
  input: {
    background: 'var(--color-bw-raised)',
    border: '1px solid var(--color-bw-border-strong)',
    color: 'var(--color-bw-white)',
    borderRadius: 0,
    padding: '0.625rem 0.75rem',
    width: '100%',
  },
  card: {
    background: 'var(--color-bw-surface)',
    border: '1px solid var(--color-bw-border)',
  },
  sectionDivider: {
    borderTop: '1px solid var(--color-bw-border)',
  },
};

function useInversiones() {
  const [rows, setRows] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  async function fetchInversiones() {
    try {
      setLoading(true);
      const res = await fetch(API_URL, { credentials: 'include' });
      if (!res.ok) throw new Error('Error al cargar inversiones');
      const data = await res.json();
      setRows(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function fetchMetrics() {
    try {
      const res = await fetch(`${API_URL}?metrics=true`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al cargar métricas');

      try {
        const [accionesRes, legacyRes] = await Promise.all([
          fetch(`${ACCIONES_API}?mercado=todos&cache_only=1`, { credentials: 'include' }),
          fetch(`${API_URL}?action=acciones_legacy`, { credentials: 'include' }),
        ]);
        const [accionesData, legacyRows] = await Promise.all([accionesRes.json(), legacyRes.json()]);
        if (accionesRes.ok) {
          const markets = ['usa', 'colombia', 'europa'].map(market => accionesData[market] || {});
          data.acciones_mercados = markets;
          const appendStockMetrics = (items, field) => {
            const values = markets.map(market => market[field]);
            if (!values.every(value => value != null && Number.isFinite(Number(value)))) return items;
            const stockValue = values.reduce((sum, value) => sum + Number(value), 0);
            return stockValue > 0
              ? [...items.filter(item => item.categoria !== 'Acciones en Bolsa'), { categoria: 'Acciones en Bolsa', total: stockValue }]
              : items;
          };

          data.distribucion = appendStockMetrics(data.distribucion || [], 'costo_base');
          data.distribucion_activa = appendStockMetrics(data.distribucion_activa || [], 'valor_mercado_cop');
        }
        if (legacyRes.ok && Array.isArray(legacyRows)) data.acciones_legacy = legacyRows.filter(row => !row.migracion_id);
      } catch (accionesError) {
        console.error('Error al cargar valoración de acciones para el análisis:', accionesError);
      }
      setMetrics(data);
    } catch (err) {
      console.error('Error al cargar métricas:', err);
    }
  }

  async function addInversion(inversion) {
    try {
      const res = await fetch(API_URL, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inversion)
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Error al agregar'); }
      await fetchInversiones(); await fetchMetrics();
      return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
  }

  async function updateInversion(id, data) {
    try {
      const res = await fetch(API_URL, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...data })
      });
      if (!res.ok) throw new Error('Error al actualizar');
      await fetchInversiones(); await fetchMetrics();
      return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
  }

  async function deleteInversion(id) {
    try {
      const res = await fetch(API_URL, {
        method: 'DELETE', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      if (!res.ok) throw new Error('Error al eliminar');
      await fetchInversiones(); await fetchMetrics();
      return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
  }

  useEffect(() => { fetchInversiones(); fetchMetrics(); }, []);

  return { rows, metrics, loading, error, addInversion, updateInversion, deleteInversion, fetchInversiones, fetchMetrics };
}

function useInventarioItems() {
  const [items, setItems] = useState([]);

  async function fetchItems() {
    try {
      const res = await fetch(HERRAMIENTAS_API, { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.filter(i => i.estado === 'activo'));
    } catch (e) { console.error('Error al cargar inventario:', e); }
  }

  useEffect(() => { fetchItems(); }, []);
  return { items, fetchItems };
}

function usePatrimonioData() {
  const [data, setData] = useState({ saldoBanco: 0, totalEsperado: 0, capitalEnCalle: 0, totalInteresRecibido: 0, totalPrestado: 0, accionesCotizadas: 0, error: null });

  const fetchPatrimonio = useCallback(async () => {
    try {
      const [cuentaRes, prestamosRes, accionesRes] = await Promise.all([
        fetch(`${CUENTA_API}?action=metrics`, { credentials: 'include' }),
        fetch(`${PRESTAMOS_API}?action=metrics`, { credentials: 'include' }),
        fetch(`${import.meta.env.PUBLIC_API_URL}/acciones_usa.php?mercado=todos&cache_only=1`, { credentials: 'include' }),
      ]);
      const [cuentaText, prestamosText, accionesText] = await Promise.all([
        cuentaRes.text(), prestamosRes.text(), accionesRes.text(),
      ]);
      const cuentaData = parseApiJson(cuentaRes, cuentaText, 'El servicio de cuentas');
      const prestamosData = parseApiJson(prestamosRes, prestamosText, 'El servicio de préstamos');
      const accionesData = parseApiJson(accionesRes, accionesText, 'El servicio de acciones');
      if (!cuentaRes.ok) throw new Error(cuentaData.error || 'No se pudieron convertir los saldos a COP.');
      if (!prestamosRes.ok) throw new Error(prestamosData.error || 'No se pudieron actualizar los préstamos.');
      if (!accionesRes.ok) throw new Error(accionesData.error || `No se pudo valorar la cartera de acciones (HTTP ${accionesRes.status}).`);
      const stockValues = ['usa', 'colombia', 'europa'].map(market => accionesData[market]?.valor_mercado_cop);
      setData({
        saldoBanco: parseFloat(cuentaData.saldo || 0),
        totalEsperado: parseFloat(cuentaData.total_esperado || 0),
        capitalEnCalle: parseFloat(prestamosData.capital_en_calle || 0),
        totalInteresRecibido: parseFloat(prestamosData.total_interes_recibido || 0),
        totalPrestado: parseFloat(prestamosData.total_prestado || 0),
        accionesCotizadas: stockValues.some(value => value == null)
          ? null
          : stockValues.reduce((total, value) => total + Number(value), 0),
        error: null,
      });
    } catch (e) {
      console.error('Error fetching patrimonio:', e);
      setData(current => ({ ...current, error: e.message }));
    }
  }, []);

  useEffect(() => { fetchPatrimonio(); }, [fetchPatrimonio]);
  return { data, fetchPatrimonio };
}

export default function AdminPanel({ onLogout, userId, initPrefs }) {
  const { rows, metrics, loading, error, addInversion, updateInversion, deleteInversion, fetchInversiones, fetchMetrics } = useInversiones();
  const { items: inventarioItems, fetchItems: fetchInventarioItems } = useInventarioItems();
  const { data: patrimonioData, fetchPatrimonio } = usePatrimonioData();
  const [showSold, setShowSold] = useState(false);
  const [tasaOportunidad, setTasaOportunidad] = useState(9.35);
  const today = getLocalDateInput();

  const [editingRow, setEditingRow] = useState(null);
  const [sellingRow, setSellingRow] = useState(null);
  const [addingDivId, setAddingDivId] = useState(null);
  const [addingGastoId, setAddingGastoId] = useState(null);
  const [gastosList, setGastosList] = useState([]);
  const [editingGastoId, setEditingGastoId] = useState(null);
  const [despieceRow, setDespieceRow] = useState(null);
  const [divForm, setDivForm] = useState({ monto: '', fecha: '', registrar_en_cuenta: true });
  const gastoManualInicial = { modo: 'manual', monto: '', concepto: '', item_id: '', cantidad_usada: '', fecha: today, registrar_en_cuenta: true };
  const [gastoForm, setGastoForm] = useState(gastoManualInicial);
  const [showCharts, setShowCharts] = useState(false);
  const [chartMode, setChartMode] = useState('activo');
  const [openSections, setOpenSections] = useState({});
  const [activeSection, setActiveSection] = useState('metrics');
  const [showSettings, setShowSettings] = useState(false);

  async function fetchGastos(inversionId) {
    try {
      const res = await fetch(`${API_URL}?gastos=true&inversion_id=${inversionId}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Error al cargar gastos');
      setGastosList(await res.json());
    } catch (err) { console.error(err); }
  }

  useEffect(() => { if (addingGastoId) fetchGastos(addingGastoId); }, [addingGastoId]);

  // Load user preferences from backend (passed via initPrefs)
  useEffect(() => {
    if (initPrefs) {
      setOpenSections(Object.fromEntries(SECTION_DEFS.map(({ key }, index) => [
        key,
        { visible: true, order: index, ...(initPrefs[key] || {}) },
      ])));
    }
  }, [initPrefs]);

  function renderSection(key, title, content) {
    if (openSections[key]?.visible === false) return null;
    return content;
  }

  async function handleAddGasto(id) {
    const esInventario = gastoForm.modo === 'inventario';
    if (esInventario && !gastoForm.item_id) return alert('Selecciona un item de inventario');
    const item = inventarioItems.find(i => String(i.id) === String(gastoForm.item_id));
    if (esInventario && ['consumible', 'repuesto'].includes(item?.tipo) && (!gastoForm.cantidad_usada || Number(gastoForm.cantidad_usada) <= 0)) return alert('Indica la cantidad utilizada');
    if (!esInventario && (!gastoForm.monto || !gastoForm.concepto)) return alert('Monto y concepto son obligatorios');
    try {
      const res = await fetch(API_URL, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(esInventario
          ? { action: 'add_gasto', inversion_id: id, item_id: Number(gastoForm.item_id), cantidad_usada: ['consumible', 'repuesto'].includes(item?.tipo) ? Number(gastoForm.cantidad_usada) : null, fecha: gastoForm.fecha || today }
          : { action: 'add_gasto', inversion_id: id, monto: parseFloat(gastoForm.monto), concepto: gastoForm.concepto, fecha: gastoForm.fecha || today, registrar_en_cuenta: gastoForm.registrar_en_cuenta })
      });
      if (!res.ok) { const data = await res.json(); throw new Error(data.error || 'Error al registrar gasto'); }
      setGastoForm(gastoManualInicial);
      fetchGastos(id); fetchInversiones(); fetchMetrics(); fetchInventarioItems();
    } catch (err) { alert(err.message); }
  }

  async function handleEditGasto(gasto) {
    try {
      const res = await fetch(API_URL, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'actualizar_gasto', id: gasto.id, monto: parseFloat(gasto.monto), concepto: gasto.concepto, fecha: gasto.fecha })
      });
      if (!res.ok) throw new Error('Error al actualizar gasto');
      setEditingGastoId(null);
      fetchGastos(addingGastoId); fetchInversiones(); fetchMetrics(); fetchInventarioItems();
    } catch (err) { alert(err.message); }
  }

  async function handleDeleteGasto(gastoId) {
    if (!confirm('¿Eliminar este gasto detallado?')) return;
    try {
      const res = await fetch(API_URL, {
        method: 'DELETE', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_gasto', id: gastoId })
      });
      if (!res.ok) throw new Error('Error al eliminar gasto');
      fetchGastos(addingGastoId); fetchInversiones(); fetchMetrics();
    } catch (err) { alert(err.message); }
  }

  async function handleAddDividendo(id) {
    if (!divForm.monto) return alert('Monto del dividendo es obligatorio');
    try {
      const res = await fetch(API_URL, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add_dividendo', inversion_id: id, monto: parseFloat(divForm.monto), fecha: divForm.fecha || getLocalDateInput(), registrar_en_cuenta: divForm.registrar_en_cuenta })
      });
      if (!res.ok) throw new Error('Error al registrar dividendo');
      setAddingDivId(null);
      setDivForm({ monto: '', fecha: '', registrar_en_cuenta: true });
      fetchInversiones(); fetchMetrics();
    } catch (err) { alert(err.message); }
  }

  async function handleDelete(id) {
    if (!confirm('¿Eliminar registro? Se borrarán sus dividendos asociados también.')) return;
    const result = await deleteInversion(id);
    if (!result.success) alert(result.error);
  }

  async function handleSaveEdit(id, data) {
    const result = await updateInversion(id, data);
    if (!result.success) throw new Error(result.error);
  }

  async function handleSellInvestment(id, data) {
    const response = await fetch(`${API_URL}?action=vender`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...data }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo registrar la venta.');
    await Promise.all([fetchInversiones(), fetchMetrics(), fetchPatrimonio()]);
  }

  function calcularMétricasRow(r) {
    const totalDivs = parseFloat(r.total_dividendos) || 0;
    const totalGastosDet = parseFloat(r.total_gastos_detallados) || 0;
    const costoOpVenta = parseFloat(r.costo_operativo_venta) || 0;
    const costoTotal = parseFloat(r.monto) + (parseFloat(r.costo_operativo) || 0) + costoOpVenta + totalGastosDet - (parseFloat(r.valor_transferido) || 0);
    const esVendido = r.estado === 'vendido';
    const venta = esVendido && r.precio_venta ? parseFloat(r.precio_venta) : 0;
    const ganancia = (venta + totalDivs) - costoTotal;
    const roi = (ganancia / costoTotal) * 100;
    const dividendYield = costoTotal > 0 ? (totalDivs / costoTotal) * 100 : 0;
    const fechaCompraObj = new Date(r.fecha);
    const endDate = esVendido && r.fecha_venta ? new Date(r.fecha_venta) : new Date();
    const diffDays = Math.max(1, Math.ceil((endDate - fechaCompraObj) / (1000 * 60 * 60 * 24)));
    let factorEA = Math.pow(1 + (roi / 100), 365 / diffDays);
    let eaPercent = (factorEA - 1) * 100;
    if (!isFinite(eaPercent)) eaPercent = 999999;
    eaPercent = Math.max(-100, eaPercent);
    let usaEM = eaPercent > 999;
    let emPercent = usaEM ? (Math.pow(1 + (roi / 100), 30 / diffDays) - 1) * 100 : null;
    let eaPrevisto = null, emPrevisto = null, usaEMPrev = false, gananciaPrevista = null;
    if (!esVendido && r.categoria === 'Acciones en Bolsa' && r.valor_actual > 0) {
      gananciaPrevista = (parseFloat(r.valor_actual) + totalDivs) - costoTotal;
      const roiProy = (gananciaPrevista / costoTotal) * 100;
      const fProy = Math.pow(1 + (roiProy / 100), 365 / diffDays);
      eaPrevisto = (fProy - 1) * 100;
      if (!isFinite(eaPrevisto)) eaPrevisto = 999999;
      eaPrevisto = Math.max(-100, eaPrevisto);
      usaEMPrev = eaPrevisto > 999;
      if (usaEMPrev) emPrevisto = (Math.pow(1 + (roiProy / 100), 30 / diffDays) - 1) * 100;
    }
    return { costoTotal, ganancia, roi, diffDays, eaPercent, esVendido, totalDivs, dividendYield, eaPrevisto, gananciaPrevista, totalGastosDet, costoOpVenta, usaEM, emPercent, usaEMPrev, emPrevisto };
  }

  const generalPortfolioRows = rows.filter(r => r.categoria !== 'Acciones en Bolsa');
  const hasSoldInvestments = generalPortfolioRows.some(r => r.estado === 'vendido');
  const orderedSections = SECTION_DEFS
    .map((section, index) => [
      section.key,
      { visible: true, order: index, ...(openSections[section.key] || {}) },
    ])
    .sort((a, b) => a[1].order - b[1].order);
  const availableSections = orderedSections.filter(([key, prefs]) =>
    prefs.visible !== false
    && (key !== 'brandlab' || userId === 1)
    && (key !== 'vendidos' || hasSoldInvestments)
  );
  const currentSection = availableSections.some(([key]) => key === activeSection)
    ? activeSection
    : availableSections[0]?.[0];

  if (loading) return <div className="text-center py-8" style={{ color: 'var(--color-bw-muted)' }}>Cargando...</div>;
  if (error) return <div className="text-center py-8 text-red-500">Error: {error}</div>;

  return (
    <div className="min-h-screen p-6" style={{ background: 'var(--color-bw-black)', color: 'var(--color-bw-primary)', fontFamily: 'var(--font-bw-body)' }}>
      <div className="max-w-7xl mx-auto">

        {/* Header */}
        <header className="mb-8 p-5 sm:p-7 flex flex-col md:flex-row justify-between items-start md:items-center gap-6" style={{ ...S.card, borderTop: '2px solid var(--color-bw-accent)' }}>
          <div className="flex items-start gap-4">
            <div className="hidden sm:flex w-12 h-12 shrink-0 items-center justify-center" style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', color: 'var(--color-bw-accent)' }}>
              <LayoutDashboard size={21} strokeWidth={1.6} />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--color-bw-accent)', letterSpacing: 'var(--tracking-bw-wide)' }}>BOXWILL <span aria-hidden="true" className="mx-1">/</span> CENTRO DE CONTROL</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold mb-1" style={{ color: 'var(--color-bw-white)', letterSpacing: 'var(--tracking-bw-tight)', fontFamily: 'var(--font-bw-display)' }}>
                Panel de Administración
              </h1>
              <p className="text-sm" style={{ color: 'var(--color-bw-secondary)' }}>Gestiona flujo de caja y rentabilidad real</p>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full md:w-auto">
            <button onClick={() => setShowSettings(true)} title="Preferencias" aria-label="Preferencias" className="bw-btn-ghost text-sm px-3 py-2.5"><Settings2 size={16} /></button>
            <button onClick={onLogout} className="bw-btn-ghost text-sm px-4 py-2.5 flex items-center justify-center gap-2 flex-1 md:flex-none"><LogOut size={15} /><span>Cerrar sesión</span></button>
          </div>
        </header>

        <PanelSettings initPrefs={initPrefs} open={showSettings} onClose={() => setShowSettings(false)} onSave={(prefs) => setOpenSections(prefs)} />

        <div className="mb-6 border-b border-[var(--color-bw-border)]">
          <div className="flex overflow-x-auto" role="tablist" aria-label="Secciones del panel">
            {availableSections.map(([key]) => {
              const section = SECTION_DEFS.find(item => item.key === key);
              const selected = key === currentSection;
              return (
                <button
                  key={key}
                  id={`admin-tab-${key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="admin-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveSection(key)}
                  onKeyDown={event => {
                    const index = availableSections.findIndex(([sectionKey]) => sectionKey === key);
                    let nextIndex;
                    if (event.key === 'ArrowRight') nextIndex = (index + 1) % availableSections.length;
                    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + availableSections.length) % availableSections.length;
                    else if (event.key === 'Home') nextIndex = 0;
                    else if (event.key === 'End') nextIndex = availableSections.length - 1;
                    if (nextIndex !== undefined) {
                      event.preventDefault();
                      event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
                      setActiveSection(availableSections[nextIndex][0]);
                    }
                  }}
                  className="shrink-0 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors"
                  style={{
                    color: selected ? 'var(--color-bw-white)' : 'var(--color-bw-muted)',
                    borderColor: selected ? 'var(--color-bw-secondary)' : 'transparent',
                  }}
                >
                  {section?.label}
                </button>
              );
            })}
          </div>
        </div>

        {currentSection ? (
          <div id="admin-tabpanel" role="tabpanel" aria-labelledby={`admin-tab-${currentSection}`}>
        {/* Contenido de la pestaña seleccionada */}
        {(() => {
          return orderedSections.filter(([key]) => key === currentSection).map(([key]) => {
            switch (key) {
              case 'metrics':
                return renderSection('metrics', 'Métricas generales',
                  <MetricsCards metrics={metrics} tasaOportunidad={tasaOportunidad} patrimonioData={patrimonioData} />);
              case 'brandlab':
                return userId === 1 ? renderSection('brandlab', 'BrandLab', <BrandLabSection />) : null;
              case 'cuenta':
                return renderSection('cuenta', 'Cuentas y balances',
                  <CuentaBancariaSection onTasaChange={setTasaOportunidad} globalMetrics={metrics} onChanged={fetchPatrimonio} />);
              case 'acciones_usa':
                return renderSection('acciones_usa', 'Acciones y ETFs', <AccionesSection onChanged={async () => { await Promise.all([fetchPatrimonio(), fetchMetrics()]); }} />);
              case 'herramientas':
                return renderSection('herramientas', 'Herramientas e Inventario', <HerramientasSection onSaved={async () => { await fetchInversiones(); await fetchMetrics(); }} />);
              case 'prestamos':
                return renderSection('prestamos', 'Préstamos', <PrestamosSection onChanged={async () => { await fetchPatrimonio(); await fetchMetrics(); }} />);
              case 'portafolio':
                return renderSection('portafolio', 'Portafolio General',
                  <div className="mb-12 overflow-hidden" style={S.card}>
                    <div className="p-4 flex items-center justify-between" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                      <h3 className="font-medium flex gap-2 items-center" style={{ color: 'var(--color-bw-white)' }}>
                        <DollarSign size={18} /> Portafolio General
                      </h3>
                      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                        <Info size={13} />
                        <span>Benchmark: <strong style={{ color: 'var(--color-bw-secondary)' }}>{tasaOportunidad}% E.A.</strong> (Cuenta Alto Rendimiento)</span>
                      </div>
                    </div>
                    <PortfolioInvestmentForm onAdd={addInversion} />
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-sm">
                        <thead style={{ background: 'var(--color-bw-raised)' }}>
                          <tr>
                            {['Activo', 'Estado', 'Costo Inversión', 'Flujo (Venta/Div/Est.)', 'Retorno Neto', 'Rendimiento', 'Acciones'].map((h, i) => (
                              <th key={i} className={`py-3 px-4 text-xs font-medium uppercase ${i >= 2 && i <= 5 ? 'text-right' : i === 6 ? 'text-center' : 'text-left'}`}
                                style={{ color: 'var(--color-bw-muted)', letterSpacing: 'var(--tracking-bw-wide)' }}>
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {generalPortfolioRows.filter(r => r.estado === 'activo').map(r => {
                            const m = calcularMétricasRow(r);
                            const pierdeVsBench = m.eaPercent < tasaOportunidad && m.ganancia > 0;
                            const esEquity = m.totalDivs > 0;

                            return (
                              <React.Fragment key={r.id}>
                                <tr className="transition-colors" style={{ borderBottom: '1px solid var(--color-bw-border)' }}
                                  onMouseEnter={e => e.currentTarget.style.background = 'var(--color-bw-raised)'}
                                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                >
                                  {/* Activo */}
                                  <td className="py-4 px-4">
                                    <div className="font-medium" style={{ color: 'var(--color-bw-white)' }}>{r.nombre}</div>
                                    <div className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>
                                      {r.fecha} • {r.categoria}
                                      {r.conceptos_gastos && (
                                        <div className="mt-1.5 flex flex-wrap gap-1">
                                          {r.conceptos_gastos.split(', ').map((c, idx) => (
                                            <span key={idx} className="text-orange-400 text-[9px] px-1.5 py-0.5 flex items-center gap-1"
                                              style={{ background: 'rgba(194,65,12,0.1)', border: '1px solid rgba(194,65,12,0.2)' }}>
                                              <Wrench size={8} /> {c}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  {/* Estado */}
                                  <td className="py-4 px-4">
                                    <span className="px-2 py-1 text-xs"
                                      style={m.esVendido
                                        ? { background: 'rgba(99,102,241,0.1)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.25)' }
                                        : { background: 'rgba(34,197,94,0.08)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.2)' }
                                      }>
                                      {m.esVendido ? 'Vendido' : 'Activo'}
                                    </span>
                                  </td>
                                  {/* Costo */}
                                  <td className="py-4 px-4 text-right" style={{ color: 'var(--color-bw-white)' }}>
                                    <div className="flex flex-col items-end">
                                      <span>{m.costoTotal.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}</span>
                                      {m.totalGastosDet > 0 && (
                                        <span className="text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>
                                          (inc. {m.totalGastosDet.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })} det.)
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  {/* Flujo */}
                                  <td className="py-4 px-4 text-right">
                                    <div className="flex flex-col items-end">
                                      {m.esVendido && r.precio_venta && (
                                        <div style={{ color: 'var(--color-bw-white)' }}>
                                          + {parseFloat(r.precio_venta).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                                          <span className="text-[10px] ml-1" style={{ color: 'var(--color-bw-muted)' }}>(Venta)</span>
                                        </div>
                                      )}
                                      {!m.esVendido && r.valor_actual && parseFloat(r.valor_actual) > 0 && (
                                        <div className="text-green-400">
                                          ~ {parseFloat(r.valor_actual).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                                          <span className="text-[10px] ml-1 text-green-700">(Est.)</span>
                                        </div>
                                      )}
                                      {esEquity && (
                                        <div className="text-green-400 mt-1">
                                          + {m.totalDivs.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                                          <span className="text-[10px] ml-1 text-green-700">(Div)</span>
                                        </div>
                                      )}
                                      {!m.esVendido && !esEquity && !r.valor_actual && <span style={{ color: 'var(--color-bw-muted)' }}>-</span>}
                                    </div>
                                  </td>

                                  {/* Retorno Neto */}
                                  <td className="py-4 px-4 text-right">
                                    <div className="flex flex-col items-end">
                                      {m.gananciaPrevista !== null ? (
                                        <>
                                          <span className={`font-bold ${m.gananciaPrevista >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                            {m.gananciaPrevista >= 0 ? '+' : ''}{m.gananciaPrevista.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                                          </span>
                                          <span className="text-[10px] text-green-600 font-medium uppercase tracking-tighter">Proyectado</span>
                                        </>
                                      ) : (
                                        <span className={`font-bold ${m.ganancia >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                          {m.ganancia >= 0 ? '+' : ''}{m.ganancia.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                                        </span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Rendimiento (E.A.) */}
                                  <td className="py-4 px-4 text-right">
                                    <div className="flex flex-col items-end">
                                      {m.eaPrevisto !== null ? (
                                        <>
                                          <span className="text-green-400 font-bold">
                                            {m.gananciaPrevista !== null ? `+${((m.gananciaPrevista / m.costoTotal) * 100).toFixed(1)}% ROI` : ''}
                                          </span>
                                          <span className="text-[10px] text-green-600 font-medium uppercase">
                                            {m.usaEMPrev ? `${m.emPrevisto.toFixed(1)}% EM` : `${m.eaPrevisto.toFixed(1)}% EA`}
                                          </span>
                                        </>
                                      ) : !m.esVendido && esEquity ? (
                                        <span className="text-green-400 font-bold">{m.dividendYield.toFixed(1)}% Div. Yield</span>
                                      ) : m.esVendido ? (
                                        <>
                                          <span className={`font-bold ${m.roi >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                            {m.roi >= 0 ? '+' : ''}{m.roi.toFixed(1)}% ROI
                                          </span>
                                          <span className={`text-[10px] font-medium uppercase ${pierdeVsBench ? 'text-yellow-500' : 'text-gray-500'}`}>
                                            {m.usaEM ? (m.emPercent > 999 ? 'Extremo' : `${m.emPercent.toFixed(1)}% EM`) : `${m.eaPercent.toFixed(1)}% EA`}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="italic" style={{ color: 'var(--color-bw-muted)' }}>En marcha</span>
                                      )}
                                      <span className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>{m.diffDays} d. inmov.</span>
                                    </div>
                                  </td>

                                  {/* Acciones */}
                                  <td className="py-4 px-4 text-center">
                                    <div className="flex justify-center gap-3">
                                      <button onClick={() => setEditingRow(r)} className="p-1 hover:text-blue-400 transition-colors" title="Editar">
                                        <Edit2 size={15} />
                                      </button>
                                      <button onClick={() => setSellingRow(r)} className="inline-flex items-center gap-1 p-1 text-xs text-emerald-400 hover:text-emerald-300 transition-colors" title="Vender inversión">
                                        <DollarSign size={14} /> Vender
                                      </button>
                                      {r.categoria === 'Equity / Empresas' && (
                                        <button onClick={() => setAddingDivId(r.id)} className="p-1 hover:text-green-400 transition-colors" title="Añadir Dividendo/Ingreso">
                                          <PlusCircle size={15} />
                                        </button>
                                      )}
                                      <button onClick={() => setAddingGastoId(r.id)} className="p-1 hover:text-orange-400 transition-colors" title="Añadir Gasto Detallado">
                                        <Wrench size={15} />
                                      </button>
                                      <button onClick={() => setDespieceRow(r)} className="p-1 hover:text-purple-400 transition-colors" title="Despiece (Mover a Inventario)">
                                        <Boxes size={15} />
                                      </button>
                                      <button onClick={() => handleDelete(r.id)} className="p-1 hover:text-red-400 transition-colors" title="Eliminar">
                                        <Trash2 size={15} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              </React.Fragment>
                            );
                          })}
                          {generalPortfolioRows.filter(r => r.estado === 'activo').length === 0 && (
                            <tr>
                              <td colSpan="7" className="py-12 text-center text-sm" style={{ color: 'var(--color-bw-muted)' }}>
                                No hay inversiones activas. Usa “Registrar inversión” para añadir una.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>);
              default:
                return null;
            }
          });
        })()}

        {/* Análisis de Portafolio */}
        {currentSection === 'graficos' && renderSection('graficos', 'Análisis de Portafolio',
          <div className="p-6">
            <div className="flex justify-end mb-6">
              <div className="flex p-1" style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border)' }}>
                <button onClick={() => setChartMode('activo')}
                  className="px-4 py-1.5 text-xs font-medium transition-colors"
                  style={{ background: chartMode === 'activo' ? '#2563eb' : 'transparent', color: chartMode === 'activo' ? '#fff' : 'var(--color-bw-muted)', borderRadius: 0 }}>
                  Actuales
                </button>
                <button onClick={() => setChartMode('historico')}
                  className="px-4 py-1.5 text-xs font-medium transition-colors"
                  style={{ background: chartMode === 'historico' ? '#4f46e5' : 'transparent', color: chartMode === 'historico' ? '#fff' : 'var(--color-bw-muted)', borderRadius: 0 }}>
                  Históricos
                </button>
              </div>
            </div>
            {chartMode === 'activo' && metrics && <DistributionChart data={metrics.distribucion_activa} />}
            {metrics && <PortfolioAnalysis rows={rows} metrics={metrics} mode={chartMode} />}
          </div>
        )}

        {/* Inversiones liquidadas */}
        {currentSection === 'vendidos' && hasSoldInvestments && renderSection('vendidos', 'Inversiones Liquidadas (Vendidas)',
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead style={{ background: 'var(--color-bw-raised)' }}>
                <tr>
                  {['Activo', 'Costo', 'Venta / Flujo', 'Retorno', 'Rendimiento', 'Acciones'].map((h, i) => (
                    <th key={i} className={`py-3 px-4 text-xs font-medium uppercase ${i === 0 ? 'text-left' : i === 5 ? 'text-center' : 'text-right'}`}
                      style={{ color: 'var(--color-bw-muted)', letterSpacing: 'var(--tracking-bw-wide)' }}>
                      {h}
                    </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {generalPortfolioRows.filter(r => r.estado === 'vendido').map(r => {
                      const m = calcularMétricasRow(r);
                      const pierdeVsBench = m.eaPercent < tasaOportunidad && m.ganancia > 0;
                      return (
                        <tr key={r.id} className="transition-colors" style={{ borderBottom: '1px solid var(--color-bw-border)' }}
                          onMouseEnter={e => e.currentTarget.style.background = 'var(--color-bw-raised)'}
                          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                          <td className="py-4 px-4">
                            <div className="font-medium" style={{ color: 'var(--color-bw-white)' }}>{r.nombre}</div>
                            <div className="text-[10px] mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>{r.fecha} • {r.fecha_venta}</div>
                          </td>
                          <td className="py-4 px-4 text-right" style={{ color: 'var(--color-bw-secondary)' }}>
                            {m.costoTotal.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-4 px-4 text-right" style={{ color: 'var(--color-bw-white)' }}>
                            {parseFloat(r.precio_venta || 0).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-4 px-4 text-right">
                            <span className={`font-bold ${m.ganancia >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {m.ganancia >= 0 ? '+' : ''}{m.ganancia.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}
                            </span>
                          </td>
                          <td className="py-4 px-4 text-right">
                            <div className="flex flex-col items-end">
                              <span className={`font-bold ${m.roi >= 0 ? 'text-green-400' : 'text-red-500'}`}>
                                {m.roi >= 0 ? '+' : ''}{m.roi.toFixed(1)}% ROI
                              </span>
                              <span className={`text-[10px] font-medium uppercase ${pierdeVsBench ? 'text-yellow-500' : 'text-gray-500'}`}>
                                {m.usaEM ? (m.emPercent > 999 ? 'Extremo' : `${m.emPercent.toFixed(1)}% EM`) : `${m.eaPercent.toFixed(1)}% EA`}
                              </span>
                            </div>
                          </td>
                          <td className="py-4 px-4">
                            <div className="flex items-center justify-center gap-2">
                              <button onClick={() => setEditingRow(r)} className="text-blue-500 hover:text-blue-400 transition-colors"><Edit2 size={15} /></button>
                              <button onClick={() => handleDelete(r.id)} className="text-red-500 hover:text-red-400 transition-colors"><Trash2 size={15} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Análisis de desempeño */}
                <div className="p-6" style={{ borderTop: '1px solid var(--color-bw-border)', background: 'var(--color-bw-raised)' }}>
                  <h4 className="text-sm font-semibold mb-4" style={{ color: 'var(--color-bw-white)' }}>Análisis de Desempeño (Top 3)</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-4" style={{ background: 'var(--color-bw-surface)', border: '1px solid rgba(34,197,94,0.2)' }}>
                      <h5 className="text-xs font-bold uppercase tracking-wider mb-3 flex items-center gap-2 text-green-500">
                        <TrendingUp size={13} /> Mejores Inversiones (Para repetir)
                      </h5>
                      <div className="space-y-3">
                        {(() => {
                          const soldRows = rows.filter(r => r.estado === 'vendido').map(r => ({ ...r, ...calcularMétricasRow(r) }));
                          const top3 = [...soldRows].filter(r => r.ganancia > 0).sort((a, b) => b.eaPercent - a.eaPercent).slice(0, 3);
                          if (top3.length === 0) return <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Aún no hay inversiones ganadoras.</p>;
                          return top3.map((r, i) => (
                            <div key={r.id} className="flex justify-between items-center p-2"
                              style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border)' }}>
                              <div className="flex gap-2 items-center">
                                <span className="text-green-600 font-bold text-xs">{i + 1}.</span>
                                <span className="text-sm truncate max-w-[150px]" style={{ color: 'var(--color-bw-secondary)' }} title={r.nombre}>{r.nombre}</span>
                              </div>
                              <div className="flex flex-col items-end">
                                <span className="text-sm text-green-500 font-semibold">{r.eaPercent.toFixed(1)}% EA</span>
                                <span className="text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>+{r.ganancia.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })} neto</span>
                              </div>
                            </div>
                          ));
                        })()}
                      </div>
                    </div>
                    <div className="p-4" style={{ background: 'var(--color-bw-surface)', border: '1px solid rgba(239,68,68,0.2)' }}>
                      <h5 className="text-xs font-bold uppercase tracking-wider mb-3 flex items-center gap-2 text-red-500">
                        <TrendingDown size={13} /> Peores Inversiones (Evitar errores)
                      </h5>
                      <div className="space-y-3">
                        {(() => {
                          const soldRows = rows.filter(r => r.estado === 'vendido').map(r => ({ ...r, ...calcularMétricasRow(r) }));
                          const top3Peores = [...soldRows].sort((a, b) => a.eaPercent - b.eaPercent).slice(0, 3);
                          if (top3Peores.length === 0) return <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>No hay registros suficientes.</p>;
                          return top3Peores.map((r, i) => (
                            <div key={r.id} className="flex justify-between items-center p-2"
                              style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border)' }}>
                              <div className="flex gap-2 items-center">
                                <span className="text-red-600 font-bold text-xs">{i + 1}.</span>
                                <span className="text-sm truncate max-w-[150px]" style={{ color: 'var(--color-bw-secondary)' }} title={r.nombre}>{r.nombre}</span>
                              </div>
                              <div className="flex flex-col items-end">
                                <span className={`text-sm font-semibold ${r.ganancia > 0 ? 'text-yellow-500' : 'text-red-500'}`}>
                                  {r.eaPercent.toFixed(1)}% EA
                                </span>
                                <span className="text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>
                                  {r.ganancia >= 0 ? '+' : ''}{r.ganancia.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })} neto
                                </span>
                              </div>
                            </div>
                          ));
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--color-bw-muted)' }}>
            No hay módulos habilitados. Activa alguna sección desde Preferencias.
          </div>
        )}

        {/* --- Modales de Acción --- */}
        {editingRow && (
          <EditModal
            row={editingRow}
            onClose={() => setEditingRow(null)}
            onSave={(id, data) => handleSaveEdit(id, data)}
          />
        )}

        {sellingRow && (
          <SellInvestmentModal
            row={sellingRow}
            onClose={() => setSellingRow(null)}
            onSell={handleSellInvestment}
          />
        )}

        {despieceRow && (
          <DespieceModal row={despieceRow} onClose={() => setDespieceRow(null)} onSaved={async () => { await fetchInversiones(); await fetchMetrics(); }} />
        )}

        {/* Modal: Añadir Dividendo / Ingreso */}
        {addingDivId && (() => {
          const inv = rows.find(r => r.id === addingDivId);
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.85)' }}>
              <div className="w-full max-w-md mx-4" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
                <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                  <div>
                    <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Añadir Dividendo / Ingreso</h2>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>{inv?.nombre}</p>
                  </div>
                  <button onClick={() => setAddingDivId(null)} className="transition-colors" style={{ color: 'var(--color-bw-muted)' }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--color-bw-white)'} onMouseLeave={e => e.currentTarget.style.color = 'var(--color-bw-muted)'}>
                    <X size={18} />
                  </button>
                </div>
                <div className="p-5 space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Monto del dividendo/ingreso*</label>
                    <input type="number" step="0.01" value={divForm.monto} onChange={e => setDivForm({ ...divForm, monto: e.target.value })}
                      placeholder="Ej: 15000" style={S.input} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fecha</label>
                    <input type="date" value={divForm.fecha} onChange={e => setDivForm({ ...divForm, fecha: e.target.value })} style={S.input} />
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--color-bw-secondary)' }}>
                    <input type="checkbox" checked={divForm.registrar_en_cuenta} onChange={e => setDivForm({ ...divForm, registrar_en_cuenta: e.target.checked })} />
                    Sincronizar con Cuenta Bancaria
                  </label>
                </div>
                <div className="flex justify-end gap-3 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
                  <button onClick={() => setAddingDivId(null)} className="bw-btn-ghost text-sm px-4 py-2">Cancelar</button>
                  <button onClick={() => handleAddDividendo(addingDivId)} className="bw-btn-primary text-sm px-4 py-2">Guardar</button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modal: Añadir Gasto Detallado */}
        {addingGastoId && (() => {
          const inv = rows.find(r => r.id === addingGastoId);
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.85)' }}>
              <div className="w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
                <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                  <div>
                    <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Añadir Gasto Detallado</h2>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--color-bw-muted)' }}>{inv?.nombre}</p>
                  </div>
                  <button onClick={() => setAddingGastoId(null)} className="transition-colors" style={{ color: 'var(--color-bw-muted)' }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--color-bw-white)'} onMouseLeave={e => e.currentTarget.style.color = 'var(--color-bw-muted)'}>
                    <X size={18} />
                  </button>
                </div>
                <div className="p-5 space-y-4">
                  {/* Lista de gastos ya registrados */}
                  {gastosList.length > 0 && (
                    <div className="pt-2" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
                      <p className="text-xs mb-2" style={{ color: 'var(--color-bw-muted)' }}>Gastos registrados</p>
                      <div className="space-y-1">
                        {gastosList.map(g => (
                          <div key={g.id} className="flex justify-between items-center text-xs p-2 group transition-colors"
                            style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border)' }}>
                            {editingGastoId === g.id ? (
                              <div className="flex items-center gap-2 w-full">
                                <input className="text-sm p-1" style={{ ...S.input, width: '8rem', padding: '0.25rem 0.5rem' }}
                                  value={g.concepto} onChange={e => setGastosList(prev => prev.map(x => x.id === g.id ? { ...x, concepto: e.target.value } : x))} />
                                <input type="number" className="text-sm p-1" style={{ ...S.input, width: '6rem', padding: '0.25rem 0.5rem' }}
                                  value={g.monto} onChange={e => setGastosList(prev => prev.map(x => x.id === g.id ? { ...x, monto: e.target.value } : x))} />
                                <input type="date" className="text-sm p-1" style={{ ...S.input, width: 'auto', padding: '0.25rem 0.5rem' }}
                                  value={g.fecha} onChange={e => setGastosList(prev => prev.map(x => x.id === g.id ? { ...x, fecha: e.target.value } : x))} />
                                <button onClick={() => handleEditGasto(g)} className="text-[10px] text-white px-2 py-1 bw-btn-primary">Guardar</button>
                                <button onClick={() => setEditingGastoId(null)} className="text-[10px] px-2 py-1" style={{ color: 'var(--color-bw-muted)' }}>Cancelar</button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-4">
                                  <span style={{ color: 'var(--color-bw-muted)' }}>{g.fecha}</span>
                                  <span className="font-medium" style={{ color: 'var(--color-bw-white)' }}>{g.concepto}</span>
                                  <span className="font-bold" style={{ color: 'var(--color-bw-secondary)' }}>{Number(g.monto).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 })}</span>
                                </div>
                                <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {!g.item_id && <button onClick={() => setEditingGastoId(g.id)} className="transition-colors" style={{ color: 'var(--color-bw-muted)' }}
                                    onMouseEnter={e => e.currentTarget.style.color = 'var(--color-bw-white)'} onMouseLeave={e => e.currentTarget.style.color = 'var(--color-bw-muted)'}><Edit2 size={12} /></button>}
                                  <button onClick={() => handleDeleteGasto(g.id)} className="transition-colors" style={{ color: 'var(--color-bw-muted)' }}
                                    onMouseEnter={e => e.currentTarget.style.color = '#f87171'} onMouseLeave={e => e.currentTarget.style.color = 'var(--color-bw-muted)'}><Trash2 size={12} /></button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Formulario nuevo gasto */}
                  <div className="pt-3" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
                    <p className="text-xs font-medium mb-3 flex items-center gap-1.5" style={{ color: 'var(--color-bw-secondary)' }}><PlusCircle size={13} /> Nuevo gasto</p>
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Tipo</label>
                        <select value={gastoForm.modo} onChange={e => setGastoForm({ ...gastoManualInicial, modo: e.target.value, fecha: gastoForm.fecha })} style={S.input}>
                          <option value="manual">Gasto manual</option>
                          <option value="inventario">Usar inventario</option>
                        </select>
                      </div>
                      {gastoForm.modo === 'inventario' ? (
                        <>
                          <div className="space-y-1">
                            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Item de inventario</label>
                            <select value={gastoForm.item_id} onChange={e => setGastoForm({ ...gastoForm, item_id: e.target.value, cantidad_usada: '' })} style={S.input}>
                              <option value="">Selecciona herramienta o consumible</option>
                              {inventarioItems.map(item => (
                                <option key={item.id} value={item.id}>
                                  {item.nombre} · {['consumible', 'repuesto'].includes(item.tipo) ? `${item.cantidad_restante} ${item.unidad_medida} disp.` : 'Herramienta'}
                                </option>
                              ))}
                            </select>
                          </div>
                          {['consumible', 'repuesto'].includes(inventarioItems.find(i => String(i.id) === String(gastoForm.item_id))?.tipo) && (
                            <div className="space-y-1">
                              <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cantidad usada</label>
                              <input type="number" min="0.0001" step="0.0001" value={gastoForm.cantidad_usada}
                                onChange={e => setGastoForm({ ...gastoForm, cantidad_usada: e.target.value })} placeholder="Ej: 2" style={S.input} />
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="space-y-1">
                            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Concepto*</label>
                            <input value={gastoForm.concepto} onChange={e => setGastoForm({ ...gastoForm, concepto: e.target.value })}
                              placeholder="Ej: Envío, comisión, reparación" style={S.input} />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Monto*</label>
                            <input type="number" step="0.01" value={gastoForm.monto} onChange={e => setGastoForm({ ...gastoForm, monto: e.target.value })}
                              placeholder="Ej: 5000" style={S.input} />
                          </div>
                        </>
                      )}
                      <div className="space-y-1">
                        <label className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fecha</label>
                        <input type="date" value={gastoForm.fecha} onChange={e => setGastoForm({ ...gastoForm, fecha: e.target.value })} style={S.input} />
                      </div>
                      {gastoForm.modo === 'manual' && (
                        <label className="flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--color-bw-secondary)' }}>
                          <input type="checkbox" checked={gastoForm.registrar_en_cuenta} onChange={e => setGastoForm({ ...gastoForm, registrar_en_cuenta: e.target.checked })} />
                          Registrar en Cuenta Bancaria
                        </label>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex justify-end gap-3 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
                  <button onClick={() => setAddingGastoId(null)} className="bw-btn-ghost text-sm px-4 py-2">Cerrar</button>
                  <button onClick={() => handleAddGasto(addingGastoId)} className="bw-btn-primary text-sm px-4 py-2">Añadir Gasto</button>
                </div>
              </div>
            </div>
          );
        })()}

      </div>
    </div>
  );
}
