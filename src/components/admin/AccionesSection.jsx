import React, { useCallback, useEffect, useState } from 'react';
import { getLocalDateInput } from '../../utils/localDate';
import { ArrowDownCircle, ArrowUpCircle, RefreshCw, TrendingUp } from 'lucide-react';

const API_URL = import.meta.env.PUBLIC_API_URL;
const EUROPE_CURRENCIES = ['EUR', 'GBP', 'CHF', 'DKK', 'NOK', 'SEK', 'PLN'];
const MARKET_INFO = {
  usa: { label: 'Estados Unidos', currency: 'USD', ticker: 'AAPL' },
  colombia: { label: 'Colombia', currency: 'COP', ticker: 'ECOPETROL.CL' },
  europa: { label: 'Europa', currency: 'EUR', ticker: 'ASML.AS' },
};

const S = {
  card: { background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)' },
  input: { background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', color: 'var(--color-bw-white)', borderRadius: 0, width: '100%', padding: '0.5rem 0.625rem', fontSize: 'var(--text-bw-sm)' },
  label: { color: 'var(--color-bw-muted)', fontSize: 'var(--text-bw-xs)', display: 'block', marginBottom: '0.25rem' },
};

const money = (value, currency = 'COP') => value == null
  ? '—'
  : Number(value).toLocaleString(currency === 'USD' ? 'en-US' : 'es-CO', {
    style: 'currency', currency, maximumFractionDigits: 2,
  });
const quantity = value => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 8 });

export default function AccionesSection({ onChanged }) {
  const [market, setMarket] = useState('usa');
  const [currency, setCurrency] = useState('USD');
  const [accounts, setAccounts] = useState([]);
  const [legacyPositions, setLegacyPositions] = useState([]);
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingDividend, setSavingDividend] = useState(false);
  const [savingMigration, setSavingMigration] = useState(false);
  const [migrationId, setMigrationId] = useState(null);
  const [error, setError] = useState('');
  const [showDividendForm, setShowDividendForm] = useState(false);
  const [migrationForm, setMigrationForm] = useState({
    simbolo: '', empresa: '', cantidad: '', account_id: '',
    precio_venta: '', costo_operativo_venta: '', fecha_venta: '',
  });
  const [dividendForm, setDividendForm] = useState({
    simbolo: '', account_id: '', bruto: '', retencion: '0',
    fecha: getLocalDateInput(), notas: '',
  });
  const [form, setForm] = useState({
    simbolo: '', empresa: '', tipo: 'compra', cantidad: '', precio: '', comision: '0',
    account_id: '', fecha: getLocalDateInput(),
  });

  const loadData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const [accountsRes, portfolioRes, legacyRes] = await Promise.all([
        fetch(`${API_URL}/cuenta.php?action=accounts`, { credentials: 'include' }),
        fetch(`${API_URL}/acciones_usa.php?mercado=${market}${forceRefresh ? '&refresh=1' : ''}`, { credentials: 'include' }),
        fetch(`${API_URL}/inversiones.php?action=acciones_legacy`, { credentials: 'include' }),
      ]);
      const [accountsData, portfolioData, legacyData] = await Promise.all([
        accountsRes.json(), portfolioRes.json(), legacyRes.json(),
      ]);
      if (!accountsRes.ok) throw new Error(accountsData.error || 'No se pudieron cargar las cuentas.');
      if (!portfolioRes.ok) throw new Error(portfolioData.error || 'No se pudo cargar la cartera.');
      if (!legacyRes.ok) throw new Error(legacyData.error || 'No se pudieron cargar las acciones trasladadas.');
      const compatibleAccounts = accountsData.filter(account => account.moneda === currency);
      setAccounts(compatibleAccounts);
      setPortfolio(portfolioData);
      setLegacyPositions(legacyData);
      setForm(current => ({
        ...current,
        account_id: compatibleAccounts.some(account => String(account.id) === String(current.account_id))
          ? current.account_id
          : String(compatibleAccounts[0]?.id || ''),
      }));
      setDividendForm(current => ({
        ...current,
        account_id: compatibleAccounts.some(account => String(account.id) === String(current.account_id))
          ? current.account_id
          : String(compatibleAccounts[0]?.id || ''),
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [currency, market]);

  useEffect(() => { loadData(); }, [loadData]);

  function changeMarket(nextMarket) {
    setMigrationId(null);
    setMarket(nextMarket);
    setCurrency(MARKET_INFO[nextMarket].currency);
  }

  function startMigration(item) {
    setError('');
    setMigrationId(item.id);
    setMigrationForm({
      simbolo: '',
      empresa: String(item.nombre || '').slice(0, 120),
      cantidad: item.cantidad || '',
      account_id: String(accounts[0]?.id || ''),
      precio_venta: item.precio_venta || '',
      costo_operativo_venta: item.costo_operativo_venta || '0',
      fecha_venta: item.fecha_venta || item.fecha || '',
    });
  }

  async function addTrade(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/acciones_usa.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'operacion', mercado: market, moneda: currency, ...form,
          cantidad: Number(form.cantidad),
          precio: Number(form.precio),
          comision: Number(form.comision || 0),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo guardar la operación.');
      setForm(current => ({ ...current, simbolo: '', empresa: '', cantidad: '', precio: '', comision: '0' }));
      await loadData();
      if (onChanged) await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function addDividend(event) {
    event.preventDefault();
    setSavingDividend(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/acciones_usa.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'dividendo', mercado: market, moneda: currency, ...dividendForm,
          bruto: Number(dividendForm.bruto),
          retencion: Number(dividendForm.retencion || 0),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo registrar el dividendo.');
      setDividendForm(current => ({ ...current, simbolo: '', bruto: '', retencion: '0', notas: '' }));
      setShowDividendForm(false);
      await loadData();
      if (onChanged) await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingDividend(false);
    }
  }

  async function migrateLegacy(event, item) {
    event.preventDefault();
    setSavingMigration(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/acciones_usa.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'migrar_legado',
          legacy_id: item.id,
          mercado: market,
          moneda: currency,
          ...migrationForm,
          cantidad: Number(migrationForm.cantidad),
          account_id: Number(migrationForm.account_id),
          precio_venta: Number(migrationForm.precio_venta || 0),
          costo_operativo_venta: Number(migrationForm.costo_operativo_venta || 0),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo migrar la inversión.');
      setMigrationId(null);
      await loadData();
      if (onChanged) await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingMigration(false);
    }
  }

  const positions = portfolio?.posiciones || [];
  const dividendTotals = portfolio?.totales_dividendos || [];
  const grossDividendsCop = dividendTotals.reduce((total, item) => total + Number(item.bruto_cop || 0), 0);
  const withholdingCop = dividendTotals.reduce((total, item) => total + Number(item.retencion_cop || 0), 0);

  return (
    <div className="mb-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 flex items-center justify-center" style={{ background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.2)' }}>
            <TrendingUp size={14} className="text-cyan-400" />
          </div>
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Acciones y ETFs</h2>
            <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Fracciones, operaciones, cotizaciones y dividendos por mercado</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="equity-market">Mercado</label>
          <select id="equity-market" value={market} onChange={event => changeMarket(event.target.value)} style={{ ...S.input, width: 'auto', minWidth: '170px' }}>
            {Object.entries(MARKET_INFO).map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}
          </select>
          {market === 'europa' && (
            <select aria-label="Moneda europea" value={currency} onChange={event => { setMigrationId(null); setCurrency(event.target.value); }} style={{ ...S.input, width: 'auto', minWidth: '100px' }}>
              {EUROPE_CURRENCIES.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          )}
          <button onClick={() => setShowDividendForm(value => !value)} disabled={!accounts.length} className="bw-btn-primary text-xs px-3 py-2 disabled:opacity-40">
            + Registrar dividendo
          </button>
          <button onClick={() => loadData(true)} disabled={loading} className="bw-btn-ghost text-xs px-3 py-2 flex items-center gap-2">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Actualizar
          </button>
        </div>
      </div>

      {error && <div className="mb-3 p-3 text-sm text-red-300" style={{ border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)' }}>{error}</div>}
      {portfolio?.error_tipo_cambio && <div className="mb-3 p-3 text-xs text-yellow-300" style={{ border: '1px solid rgba(234,179,8,0.3)' }}>Tipo de cambio no disponible: {portfolio.error_tipo_cambio}</div>}
      {Object.entries(portfolio?.errores_cotizacion || {}).map(([symbol, message]) => (
        <div key={symbol} className="mb-2 p-2 text-xs text-yellow-300" style={{ border: '1px solid rgba(234,179,8,0.25)' }}>{symbol}: {message}</div>
      ))}

      {showDividendForm && (
        <form onSubmit={addDividend} className="p-4 mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" style={S.card}>
          <div className="sm:col-span-2 lg:col-span-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--color-bw-white)' }}>Dividendo recibido · {MARKET_INFO[market].label}</h3>
            <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Ingresa el bruto y la retención del comprobante. El neto se acredita a la cuenta seleccionada.</p>
          </div>
          <div>
            <label style={S.label}>Ticker de Yahoo Finance</label>
            <input required maxLength={12} value={dividendForm.simbolo} onChange={e => setDividendForm({ ...dividendForm, simbolo: e.target.value.toUpperCase() })} placeholder={MARKET_INFO[market].ticker} style={S.input} />
          </div>
          <div>
            <label style={S.label}>Cuenta {currency}</label>
            <select required value={dividendForm.account_id} onChange={e => setDividendForm({ ...dividendForm, account_id: e.target.value })} style={S.input}>
              {accounts.map(account => <option key={account.id} value={account.id}>{account.nombre} · {account.tipo === 'broker' ? 'Broker' : 'Banco'}</option>)}
            </select>
          </div>
          <div>
            <label style={S.label}>Fecha de pago</label>
            <input required type="date" value={dividendForm.fecha} onChange={e => setDividendForm({ ...dividendForm, fecha: e.target.value })} style={S.input} />
          </div>
          <div>
            <label style={S.label}>Dividendo bruto ({currency})</label>
            <input required type="number" min="0.01" step="0.01" value={dividendForm.bruto} onChange={e => setDividendForm({ ...dividendForm, bruto: e.target.value })} style={S.input} />
          </div>
          <div>
            <label style={S.label}>Retención aplicada ({currency})</label>
            <input required type="number" min="0" step="0.01" value={dividendForm.retencion} onChange={e => setDividendForm({ ...dividendForm, retencion: e.target.value })} style={S.input} />
          </div>
          <div>
            <label style={S.label}>Neto a recibir ({currency})</label>
            <div className="px-3 py-2 text-sm" style={{ ...S.input, color: 'var(--color-bw-secondary)' }}>
              {money(Math.max(0, Number(dividendForm.bruto || 0) - Number(dividendForm.retencion || 0)), currency)}
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label style={S.label}>Notas</label>
            <input maxLength={500} value={dividendForm.notas} onChange={e => setDividendForm({ ...dividendForm, notas: e.target.value })} placeholder="Referencia del broker (opcional)" style={S.input} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowDividendForm(false)} className="bw-btn-ghost px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" disabled={savingDividend || !accounts.length} className="bw-btn-primary px-4 py-2 text-sm disabled:opacity-50">{savingDividend ? 'Guardando...' : 'Guardar dividendo'}</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-4">
        <div className="p-4" style={S.card}>
          <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Valor de mercado</p>
          <p className="text-xl font-bold text-cyan-400">{money(portfolio?.valor_mercado_cop)}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Cotizaciones convertidas a COP</p>
        </div>
        <div className="p-4" style={S.card}>
          <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Costo base</p>
          <p className="text-xl font-bold" style={{ color: 'var(--color-bw-white)' }}>{money(portfolio?.costo_base)}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Equivalente COP, incluye comisiones</p>
        </div>
        <div className="p-4" style={S.card}>
          <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Ganancia realizada</p>
          <p className={`text-xl font-bold ${Number(portfolio?.ganancia_realizada) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{money(portfolio?.ganancia_realizada)}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Ventas, convertidas a COP</p>
        </div>
        <div className="p-4" style={S.card}>
          <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Ganancia no realizada</p>
          <p className={`text-xl font-bold ${Number(portfolio?.ganancia_no_realizada) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{money(portfolio?.ganancia_no_realizada)}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Valor de mercado menos costo base</p>
        </div>
        <div className="p-4" style={S.card}>
          <p className="text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>Dividendos netos</p>
          <p className="text-xl font-bold text-emerald-400">{money(dividendTotals.reduce((sum, item) => sum + Number(item.neto_cop || 0), 0))}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>Bruto equivalente {money(grossDividendsCop)} · Retención {money(withholdingCop)}</p>
        </div>
      </div>

      <form onSubmit={addTrade} className="p-4 mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" style={S.card}>
        <div>
          <label style={S.label}>Operación</label>
          <select value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })} style={S.input}>
            <option value="compra">Compra</option><option value="venta">Venta</option>
          </select>
        </div>
        <div>
          <label style={S.label}>Cuenta {currency}</label>
          <select required value={form.account_id} onChange={e => setForm({ ...form, account_id: e.target.value })} style={S.input}>
            <option value="">Selecciona cuenta</option>
            {accounts.map(account => <option key={account.id} value={account.id}>{account.nombre} · {account.tipo === 'broker' ? 'Broker' : 'Banco'}</option>)}
          </select>
        </div>
        <div>
          <label style={S.label}>Ticker Yahoo Finance</label>
          <input required maxLength={12} value={form.simbolo} onChange={e => setForm({ ...form, simbolo: e.target.value.toUpperCase() })} placeholder={MARKET_INFO[market].ticker} style={S.input} />
        </div>
        <div>
          <label style={S.label}>Empresa</label>
          <input required maxLength={120} value={form.empresa} onChange={e => setForm({ ...form, empresa: e.target.value })} placeholder="Nombre de la empresa" style={S.input} />
        </div>
        <div>
          <label style={S.label}>Cantidad (fracciones permitidas)</label>
          <input required type="number" min="0.00000001" step="0.00000001" value={form.cantidad} onChange={e => setForm({ ...form, cantidad: e.target.value })} style={S.input} />
        </div>
        <div>
          <label style={S.label}>Precio ejecutado por acción ({currency})</label>
          <input required type="number" min="0.00000001" step="0.00000001" value={form.precio} onChange={e => setForm({ ...form, precio: e.target.value })} style={S.input} />
        </div>
        <div>
          <label style={S.label}>Comisión ({currency})</label>
          <input type="number" min="0" step="0.01" value={form.comision} onChange={e => setForm({ ...form, comision: e.target.value })} style={S.input} />
        </div>
        <div>
          <label style={S.label}>Fecha</label>
          <input required type="date" value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} style={S.input} />
        </div>
        <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || !accounts.length} className="bw-btn-primary text-sm px-4 py-2 disabled:opacity-40">
            {saving ? 'Guardando...' : form.tipo === 'compra' ? <><ArrowDownCircle size={14} className="inline mr-1" /> Registrar compra</> : <><ArrowUpCircle size={14} className="inline mr-1" /> Registrar venta</>}
          </button>
          {!accounts.length && <span className="text-xs text-yellow-300">Crea primero una cuenta bancaria o broker en {currency} desde «Cuentas y balances».</span>}
        </div>
      </form>

      <div className="mb-4 p-3 text-xs" style={{ ...S.card, color: 'var(--color-bw-muted)' }}>
        Las operaciones se anotan después de ejecutarlas; no se envían órdenes al broker. Usa el ticker de Yahoo Finance (por ejemplo, {MARKET_INFO[market].ticker}). Las cotizaciones pueden tener retraso.
      </div>

      {legacyPositions.length > 0 && (
        <div className="overflow-x-auto mb-4" style={S.card}>
          <div className="p-3 text-sm font-medium" style={{ color: 'var(--color-bw-white)', borderBottom: '1px solid var(--color-bw-border)' }}>Acciones heredadas del Portafolio General</div>
          <div className="p-3 text-xs" style={{ color: 'var(--color-bw-muted)' }}>Convierte cada registro indicando su ticker y cuenta. El costo COP original y los dividendos se conservan; no se crean movimientos de efectivo.</div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs" style={{ color: 'var(--color-bw-muted)', borderBottom: '1px solid var(--color-bw-border)' }}>
              <th className="p-3">Empresa</th><th className="p-3 text-right">Unidades</th><th className="p-3 text-right">Costo base</th><th className="p-3 text-right">Valor actual / venta</th><th className="p-3 text-right">Dividendos previos</th><th className="p-3 text-right">Estado</th><th className="p-3 text-right">Acción</th>
            </tr></thead>
            <tbody>{legacyPositions.map(item => {
              const costBaseCop = Number(item.monto || 0) + Number(item.costo_operativo || 0) + Number(item.total_gastos_detallados || 0);
              return (
                <React.Fragment key={item.id}>
                  <tr style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                    <td className="p-3"><strong style={{ color: 'var(--color-bw-white)' }}>{item.nombre}</strong><div className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>Registro {item.fecha} · COP</div></td>
                    <td className="p-3 text-right">{item.cantidad ? quantity(item.cantidad) : '—'}</td>
                    <td className="p-3 text-right">{money(costBaseCop, 'COP')}</td>
                    <td className="p-3 text-right">{money(item.estado === 'vendido' ? item.precio_venta : (item.valor_actual ?? item.monto), 'COP')}</td>
                    <td className="p-3 text-right">{money(item.total_dividendos, 'COP')}</td>
                    <td className="p-3 text-right">{item.estado === 'vendido' ? 'Liquidada' : 'Activa'}</td>
                    <td className="p-3 text-right">
                      {item.migracion_id ? (
                        <span className="text-xs text-emerald-300">Migrada: {item.migracion_simbolo} · {item.migracion_mercado}</span>
                      ) : (
                        <button type="button" onClick={() => startMigration(item)} className="bw-btn-ghost px-2 py-1 text-xs">
                          {migrationId === item.id ? 'Editando' : 'Convertir'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {migrationId === item.id && (
                    <tr style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                      <td colSpan="7" className="p-4">
                        <form onSubmit={event => migrateLegacy(event, item)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label style={S.label}>Ticker de Yahoo Finance</label>
                            <input required maxLength={12} value={migrationForm.simbolo} onChange={event => setMigrationForm({ ...migrationForm, simbolo: event.target.value.toUpperCase() })} placeholder={MARKET_INFO[market].ticker} style={S.input} />
                          </div>
                          <div>
                            <label style={S.label}>Empresa</label>
                            <input required maxLength={120} value={migrationForm.empresa} onChange={event => setMigrationForm({ ...migrationForm, empresa: event.target.value })} style={S.input} />
                          </div>
                          <div>
                            <label style={S.label}>Cantidad / fracciones</label>
                            <input required type="number" min="0.00000001" step="0.00000001" value={migrationForm.cantidad} onChange={event => setMigrationForm({ ...migrationForm, cantidad: event.target.value })} style={S.input} />
                          </div>
                          <div>
                            <label style={S.label}>Cuenta {currency}</label>
                            <select required value={migrationForm.account_id} onChange={event => setMigrationForm({ ...migrationForm, account_id: event.target.value })} style={S.input}>
                              <option value="">Selecciona cuenta</option>
                              {accounts.map(account => <option key={account.id} value={account.id}>{account.nombre} · {account.tipo === 'broker' ? 'Broker' : 'Banco'}</option>)}
                            </select>
                          </div>
                          {item.estado === 'vendido' && (
                            <>
                              <div>
                                <label style={S.label}>Precio bruto de venta (COP)</label>
                                <input required type="number" min="0.01" step="0.01" value={migrationForm.precio_venta} onChange={event => setMigrationForm({ ...migrationForm, precio_venta: event.target.value })} style={S.input} />
                              </div>
                              <div>
                                <label style={S.label}>Costos de venta (COP)</label>
                                <input required type="number" min="0" step="0.01" value={migrationForm.costo_operativo_venta} onChange={event => setMigrationForm({ ...migrationForm, costo_operativo_venta: event.target.value })} style={S.input} />
                              </div>
                              <div>
                                <label style={S.label}>Fecha de venta</label>
                                <input required type="date" value={migrationForm.fecha_venta} onChange={event => setMigrationForm({ ...migrationForm, fecha_venta: event.target.value })} style={S.input} />
                              </div>
                            </>
                          )}
                          <p className="sm:col-span-2 lg:col-span-4 text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                            El costo de compra COP se convertirá a {currency} con el tipo de cambio actual; el costo COP original y el registro anterior permanecen guardados. {item.estado === 'vendido' ? 'Se importará como compra y venta histórica.' : 'El valor manual actual será sustituido por la cotización del ticker.'} Los dividendos anteriores se copian sin retención, ya que el registro antiguo no guardaba ese dato. No se modifica el saldo de la cuenta.
                          </p>
                          {!accounts.length && <p className="sm:col-span-2 lg:col-span-4 text-xs text-yellow-300">Crea primero una cuenta en {currency} desde «Cuentas y balances».</p>}
                          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                            <button type="button" onClick={() => setMigrationId(null)} className="bw-btn-ghost px-3 py-2 text-xs">Cancelar</button>
                            <button type="submit" disabled={savingMigration || !accounts.length} className="bw-btn-primary px-3 py-2 text-xs disabled:opacity-40">{savingMigration ? 'Migrando...' : 'Migrar registro'}</button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}</tbody>
          </table>
        </div>
      )}

      {(portfolio?.dividendos || []).length > 0 && (
        <div className="max-h-64 overflow-auto mb-4" style={S.card}>
          <div className="p-3 text-sm font-medium" style={{ color: 'var(--color-bw-white)', borderBottom: '1px solid var(--color-bw-border)' }}>Dividendos y retenciones</div>
          {portfolio.dividendos.map(dividend => (
            <div key={dividend.id} className="grid grid-cols-2 md:grid-cols-5 gap-2 p-3 text-xs" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
              <span style={{ color: 'var(--color-bw-white)' }}>{dividend.simbolo} · {dividend.fecha}</span>
              <span>Bruto {money(dividend.bruto, dividend.moneda)}</span>
              <span className="text-yellow-400">Retención {money(dividend.retencion, dividend.moneda)}</span>
              <span className="text-emerald-400">Neto {money(dividend.neto, dividend.moneda)}</span>
              <span className="text-right" style={{ color: 'var(--color-bw-muted)' }}>{dividend.cuenta_nombre}{dividend.notas ? ` · ${dividend.notas}` : ''}</span>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto mb-4" style={S.card}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs" style={{ color: 'var(--color-bw-muted)', borderBottom: '1px solid var(--color-bw-border)' }}>
            <th className="p-3">Activo</th><th className="p-3 text-right">Cantidad</th><th className="p-3 text-right">Costo base</th><th className="p-3 text-right">Precio actual</th><th className="p-3 text-right">Valor mercado</th><th className="p-3 text-right">Gan./pérd. no realizada</th>
          </tr></thead>
          <tbody>
            {positions.map(position => (
              <tr key={`${position.simbolo}-${position.account_id}-${position.moneda}`} style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                <td className="p-3"><strong style={{ color: 'var(--color-bw-white)' }}>{position.simbolo}</strong><div className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>{position.empresa} · {position.cuenta_nombre} · {position.moneda}</div></td>
                <td className="p-3 text-right">{quantity(position.cantidad)}</td>
                <td className="p-3 text-right">{money(position.costo_base, position.moneda)}</td>
                <td className="p-3 text-right">{money(position.precio_actual, position.moneda)}</td>
                <td className="p-3 text-right">{money(position.valor_mercado, position.moneda)}<div className="text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>{money(position.valor_mercado_cop)}</div></td>
                <td className={`p-3 text-right ${Number(position.ganancia_no_realizada) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{money(position.ganancia_no_realizada, position.moneda)}<div className="text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>{money(position.ganancia_no_realizada_cop)}</div></td>
              </tr>
            ))}
            {!loading && positions.length === 0 && <tr><td className="p-5 text-center" colSpan="6" style={{ color: 'var(--color-bw-muted)' }}>Aún no hay posiciones abiertas en {MARKET_INFO[market].label}.</td></tr>}
          </tbody>
        </table>
      </div>

      {(portfolio?.operaciones || []).length > 0 && (
        <div className="max-h-64 overflow-auto" style={S.card}>
          <div className="p-3 text-sm font-medium" style={{ color: 'var(--color-bw-white)', borderBottom: '1px solid var(--color-bw-border)' }}>Operaciones recientes</div>
          {portfolio.operaciones.map(operation => (
            <div key={operation.id} className="flex justify-between gap-4 p-3 text-xs" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
              <span className={operation.tipo === 'compra' ? 'text-orange-300' : 'text-emerald-300'}>{operation.tipo.toUpperCase()} {quantity(operation.cantidad)} {operation.simbolo} · {operation.fecha}</span>
              <span className="text-right" style={{ color: 'var(--color-bw-white)' }}>{money(Number(operation.cantidad) * Number(operation.precio), operation.moneda)} · {operation.cuenta_nombre}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
