import React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Edit2, Trash2 } from 'lucide-react';

const money = value => Number(value || 0).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const number = value => Number(value || 0);

function getInvestmentMetrics(row) {
  const cost = number(row.monto) + number(row.costo_operativo) + number(row.costo_operativo_venta)
    + number(row.total_gastos_detallados) - number(row.valor_transferido);
  const dividends = number(row.total_dividendos);
  const sold = row.estado === 'vendido';
  const value = sold ? number(row.precio_venta) + dividends : number(row.valor_actual ?? (number(row.monto) + number(row.costo_operativo))) + number(row.total_gastos_detallados);
  const result = value - cost;
  return { cost, value, result, roi: cost > 0 ? result / cost * 100 : 0 };
}

function SummaryCard({ label, value, detail, positive }) {
  return <div className="p-4" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)' }}>
    <p className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--color-bw-muted)' }}>{label}</p>
    <p className="text-lg font-bold mt-1" style={{ color: positive == null ? 'var(--color-bw-white)' : positive ? 'var(--color-bw-accent)' : 'var(--color-bw-secondary)' }}>{value}</p>
    {detail && <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>{detail}</p>}
  </div>;
}

function getStockAnalysis(markets = []) {
  const sales = [];
  const positions = [];
  markets.forEach(market => {
    const holdings = new Map();
    const trades = [...(market.operaciones || [])].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || number(a.id) - number(b.id));
    trades.forEach(trade => {
      const key = `${trade.account_id}:${trade.simbolo}:${trade.moneda}`;
      const holding = holdings.get(key) || { quantity: 0, costCop: 0, purchaseDate: null };
      const quantity = number(trade.cantidad);
      const amount = number(trade.monto_cop);
      if (trade.tipo === 'compra') {
        if (holding.quantity <= 0) holding.purchaseDate = trade.fecha;
        holding.quantity += quantity;
        holding.costCop += amount;
      } else if (holding.quantity > 0 && quantity > 0) {
        const cost = holding.costCop * Math.min(1, quantity / holding.quantity);
        const result = amount - cost;
        sales.push({ id: `stock-${trade.id}`, nombre: `${trade.empresa || trade.simbolo} (${trade.simbolo})`, fecha: holding.purchaseDate || '', fecha_venta: trade.fecha, cost, value: amount, result, roi: cost ? result / cost * 100 : 0, stock: true, source: 'market' });
        holding.quantity -= quantity;
        holding.costCop -= cost;
        if (holding.quantity <= 0.00000001) holding.purchaseDate = null;
      }
      holdings.set(key, holding);
    });
    (market.posiciones || []).forEach(position => {
      if (position.costo_base_cop == null || position.valor_mercado_cop == null) return;
      const cost = number(position.costo_base_cop);
      const value = number(position.valor_mercado_cop);
      const result = value - cost;
      positions.push({ id: `stock-${market.mercado}-${position.simbolo}-${position.account_id}`, nombre: `${position.empresa || position.simbolo} (${position.simbolo})`, cost, value, result, roi: cost ? result / cost * 100 : 0, stock: true });
    });
  });
  return { sales, positions };
}

export default function PortfolioAnalysis({ rows = [], metrics, mode = 'activo', onEdit, onDelete, onGoStocks }) {
  const isHistorical = mode === 'historico' || mode === 'liquidaciones';
  const stock = getStockAnalysis(metrics?.acciones_mercados);
  const investments = rows.filter(row => row.estado === (isHistorical ? 'vendido' : 'activo'))
    .map(row => ({ ...row, ...getInvestmentMetrics(row), source: 'investment' }));
  const legacyStocks = (metrics?.acciones_legacy || []).filter(row => row.estado === (isHistorical ? 'vendido' : 'activo'))
    .map(row => ({ ...row, ...getInvestmentMetrics(row), stock: true, source: 'legacy' }));
  const combined = [...investments, ...legacyStocks, ...(isHistorical ? stock.sales : stock.positions)];
  const totalCost = combined.reduce((sum, row) => sum + row.cost, 0);
  const totalResult = combined.reduce((sum, row) => sum + row.result, 0);
  const winners = combined.filter(row => row.result > 0).length;
  const chartData = (isHistorical
    ? [...combined].sort((a, b) => String(a.fecha_venta || '').localeCompare(String(b.fecha_venta || '')))
    : [...combined].sort((a, b) => b.cost - a.cost).slice(0, 12))
    .map(row => ({ nombre: row.nombre, costo: row.cost, resultado: row.result, valor: row.value }));

  if (isHistorical && mode === 'liquidaciones') {
    if (!combined.length) return <div className="p-6 text-center text-sm" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)', color: 'var(--color-bw-muted)' }}>Aún no hay inversiones cerradas para mostrar.</div>;
    return <div className="overflow-x-auto" style={{ border: '1px solid var(--color-bw-border)' }}>
      <table className="min-w-full text-sm">
        <thead style={{ background: 'var(--color-bw-raised)' }}><tr>{['Inversión', 'Compra', 'Venta', 'Costo', 'Valor de salida', 'Resultado', 'ROI', 'Acciones'].map((label, index) => <th key={label} className={`px-3 py-3 text-[10px] uppercase ${index === 0 ? 'text-left' : index === 7 ? 'text-center' : 'text-right'}`} style={{ color: 'var(--color-bw-muted)', letterSpacing: 'var(--tracking-bw-wide)' }}>{label}</th>)}</tr></thead>
        <tbody>{[...combined].sort((a, b) => String(b.fecha_venta || '').localeCompare(String(a.fecha_venta || ''))).map(row => <tr key={row.id} className="transition-colors" style={{ borderTop: '1px solid var(--color-bw-border)' }} onMouseEnter={event => { event.currentTarget.style.background = 'var(--color-bw-raised)'; }} onMouseLeave={event => { event.currentTarget.style.background = 'transparent'; }}>
          <td className="px-3 py-3 font-medium" style={{ color: 'var(--color-bw-white)' }}>{row.nombre}{row.stock && <span className="ml-2 text-[10px]" style={{ color: 'var(--color-bw-muted)' }}>BOLSA</span>}</td>
          <td className="px-3 py-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{row.fecha || '—'}</td>
          <td className="px-3 py-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{row.fecha_venta || '—'}</td>
          <td className="px-3 py-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{money(row.cost)}</td>
          <td className="px-3 py-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{money(row.value)}</td>
          <td className={`px-3 py-3 text-right font-semibold ${row.result >= 0 ? 'text-green-400' : 'text-red-400'}`}>{row.result >= 0 ? '+' : ''}{money(row.result)}</td>
          <td className={`px-3 py-3 text-right font-medium ${row.roi >= 0 ? 'text-green-400' : 'text-red-400'}`}>{row.roi >= 0 ? '+' : ''}{row.roi.toFixed(1)}%</td>
          <td className="px-3 py-3"><div className="flex items-center justify-center gap-2">
            {row.source !== 'market' ? <><button onClick={() => onEdit?.(row)} title="Editar inversión" aria-label={`Editar ${row.nombre}`} className="text-blue-400 hover:text-blue-300"><Edit2 size={15} /></button><button onClick={() => onDelete?.(row.id)} title="Eliminar inversión" aria-label={`Eliminar ${row.nombre}`} className="text-red-400 hover:text-red-300"><Trash2 size={15} /></button></> : <button onClick={onGoStocks} className="text-xs underline" style={{ color: 'var(--color-bw-secondary)' }}>Operaciones</button>}
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>;
  }

  return <div className="mt-6 space-y-6">
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      <SummaryCard label={isHistorical ? 'Inversiones cerradas' : 'Posiciones activas'} value={combined.length} detail={combined.length ? `${winners} con resultado positivo` : 'Sin registros'} />
      <SummaryCard label="Capital invertido" value={money(totalCost)} detail={isHistorical ? 'Costo total de las posiciones vendidas' : 'Costo de compra más gastos registrados'} />
      <SummaryCard label={isHistorical ? 'Resultado realizado' : 'Resultado estimado'} value={`${totalResult >= 0 ? '+' : ''}${money(totalResult)}`} positive={totalResult >= 0} detail={isHistorical ? 'Incluye dividendos registrados' : 'Valor actual registrado más dividendos, menos costos'} />
      <SummaryCard label="Retorno sobre costo" value={`${totalCost ? (totalResult / totalCost * 100).toFixed(1) : '0.0'}%`} positive={totalResult >= 0} detail="Resultado ÷ capital invertido" />
    </div>

    {combined.length === 0 ? <div className="p-6 text-sm" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)', color: 'var(--color-bw-muted)' }}>
      {isHistorical ? 'Aún no hay inversiones vendidas para analizar.' : 'No hay inversiones activas para comparar.'}
    </div> : <>
      <div className="p-5" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)' }}>
        <div className="mb-4">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--color-bw-white)' }}>{isHistorical ? 'Resultado por inversión vendida' : 'Costo frente al valor actual por posición'}</h3>
          <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>{isHistorical ? 'Ordenado por fecha de venta. En inversiones tradicionales suma dividendos; en bolsa compara cada venta con su costo promedio.' : 'Comparación por activo, ordenada por capital invertido. El valor usa el último valor actual registrado y las cotizaciones disponibles.'}</p>
        </div>
        <ResponsiveContainer width="100%" height={Math.max(280, chartData.length * 42)}>
          <BarChart data={chartData} layout="vertical" margin={{ left: 12, right: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-bw-border)" />
            <XAxis type="number" tick={{ fill: 'var(--color-bw-muted)', fontSize: 10 }} tickFormatter={value => `$${(value / 1000000).toFixed(1)}M`} />
            <YAxis type="category" dataKey="nombre" width={125} tick={{ fill: 'var(--color-bw-secondary)', fontSize: 10 }} />
            <Tooltip formatter={value => money(value)} contentStyle={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)', color: 'var(--color-bw-white)' }} />
            <Legend />
            <Bar dataKey={isHistorical ? 'valor' : 'costo'} name={isHistorical ? 'Venta / valor de salida' : 'Costo'} fill="var(--color-bw-accent)" />
            <Bar dataKey={isHistorical ? 'costo' : 'valor'} name={isHistorical ? 'Costo total' : 'Valor actual'} fill="var(--color-bw-muted)" />
          </BarChart>
        </ResponsiveContainer>
      </div>

    </>}
  </div>;
}
