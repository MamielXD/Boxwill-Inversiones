import React, { useState, useEffect } from 'react';
import { X, Scale, AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';
import { API_URL, CUENTA_API_URL, S, fmt, MODALIDADES, PERIODICIDADES } from './prestamosUtils';

export default function SimuladorDecisionModal({ config, initialValues, onClose, onUseInNewLoan, onConfigUpdated }) {
  const [form, setForm] = useState({
    monto: initialValues?.monto_original || '2000000',
    tasa_mensual: initialValues?.tasa_mensual || '3.0',
    num_cuotas: initialValues?.num_cuotas || '12',
    comision: initialValues?.comision || '0',
    modalidad: initialValues?.modalidad || 'amortizacion',
    periodicidad: initialValues?.periodicidad || 'mensual',
    tasa_banco_ea: String(config?.tasa_rendimiento ?? 8),
    porcentaje_nomina: String(config?.porcentaje_salario ?? 0),
    participacion_utilidades: String(config?.participacion_usuario ?? 50),
  });
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);

  async function calcular(payloadForm) {
    const f = payloadForm || form;
    if (!f.monto || parseFloat(f.monto) <= 0) return;
    setLoading(true);
    try {
      const r = await fetch(`${API_URL}?action=simular_decision`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monto: parseFloat(f.monto),
          tasa_mensual: parseFloat(f.tasa_mensual || 0),
          num_cuotas: parseInt(f.num_cuotas || 1),
          comision: parseFloat(f.comision || 0),
          modalidad: f.modalidad,
          periodicidad: f.periodicidad,
          tasa_banco_ea: parseFloat(f.tasa_banco_ea || 0),
          porcentaje_nomina: parseFloat(f.porcentaje_nomina || 0),
          participacion_utilidades: parseFloat(f.participacion_utilidades || 0),
        }),
      });
      if (r.ok) setRes(await r.json());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    calcular(form);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function guardarParametrosHolding() {
    setSavingCfg(true);
    try {
      const cfgRes = await fetch(`${CUENTA_API_URL}?action=config`, { credentials: 'include' });
      const actual = cfgRes.ok ? await cfgRes.json() : {};
      const saveRes = await fetch(`${CUENTA_API_URL}?action=config`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre_banco: actual.nombre_banco || 'Cuenta Alto Rendimiento',
          tasa_rendimiento: parseFloat(form.tasa_banco_ea || 8),
          porcentaje_salario: parseFloat(form.porcentaje_nomina || 0),
          participacion_usuario: parseFloat(form.participacion_utilidades || 50),
        }),
      });
      if (!saveRes.ok) throw new Error('No se pudo guardar configuración');
      if (onConfigUpdated) await onConfigUpdated();
      alert('Parámetros del holding guardados como predeterminados');
    } catch (e) {
      alert(e.message);
    } finally {
      setSavingCfg(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.9)' }}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5 sticky top-0 z-10" style={{ background: 'var(--color-bw-surface)', borderBottom: '1px solid var(--color-bw-border)' }}>
          <div className="flex items-center gap-2.5">
            <Scale size={18} className="text-cyan-400" />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Decisor: Personal vs. Holding (Boxwill)</h2>
              <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                Evalúa si otorgar este préstamo personalmente (100% intereses) o desde tu empresa (nómina + participación + crecimiento)
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--color-bw-muted)' }} className="p-1">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Parámetros del préstamo */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label style={S.label}>Capital (COP)</label>
              <input type="number" step="0.01" value={form.monto} onChange={(e) => setForm({ ...form, monto: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Tasa Mensual (%)</label>
              <input type="number" step="0.01" min="0" value={form.tasa_mensual} onChange={(e) => setForm({ ...form, tasa_mensual: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Nº Cuotas / Periodos</label>
              <input type="number" min="1" value={form.num_cuotas} onChange={(e) => setForm({ ...form, num_cuotas: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Modalidad</label>
              <select value={form.modalidad} onChange={(e) => setForm({ ...form, modalidad: e.target.value })} style={S.input}>
                {MODALIDADES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Periodicidad</label>
              <select value={form.periodicidad} onChange={(e) => setForm({ ...form, periodicidad: e.target.value })} style={S.input}>
                {PERIODICIDADES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Comisión (COP)</label>
              <input type="number" step="0.01" min="0" value={form.comision} onChange={(e) => setForm({ ...form, comision: e.target.value })} style={S.input} />
            </div>
          </div>

          {/* Parámetros del Holding */}
          <div className="p-3 space-y-2" style={S.raised}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-400">Reglas del Holding Boxwill</span>
              <button type="button" onClick={guardarParametrosHolding} disabled={savingCfg} className="text-[11px] text-cyan-400 hover:underline">
                {savingCfg ? 'Guardando...' : 'Guardar como predeterminados'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label style={S.label}>Nómina Directiva (% util. neta)</label>
                <input type="number" step="0.1" min="0" max="100" value={form.porcentaje_nomina} onChange={(e) => setForm({ ...form, porcentaje_nomina: e.target.value })} style={S.input} />
              </div>
              <div>
                <label style={S.label}>Tu Participación Socios (%)</label>
                <input type="number" step="0.1" min="0" max="100" value={form.participacion_utilidades} onChange={(e) => setForm({ ...form, participacion_utilidades: e.target.value })} style={S.input} />
              </div>
              <div>
                <label style={S.label}>Benchmark Banco (% E.A.)</label>
                <input type="number" step="0.1" min="0" value={form.tasa_banco_ea} onChange={(e) => setForm({ ...form, tasa_banco_ea: e.target.value })} style={S.input} />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => calcular(form)}
            disabled={loading}
            className="w-full py-2.5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
            style={{ background: '#0891b2', borderRadius: 0 }}
          >
            {loading ? 'Calculando...' : 'Simular Comparativa'}
          </button>

          {res && (
            <div className="space-y-4">
              {res.alerta_usura && (
                <div className="p-3 flex items-start gap-2 text-xs text-red-400" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)' }}>
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>
                    La tasa efectiva anual ({res.tasa_ea}% E.A.) supera el umbral configurado de usura ({res.tasa_usura_ea}% E.A.). Evalúa ajustar la tasa o comisión.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Personal */}
                <div className="p-4 space-y-2" style={{ background: 'rgba(16,185,129,0.04)', border: '1px solid rgba(16,185,129,0.25)' }}>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">Escenario A · Cuenta Personal (100%)</p>
                  <p className="text-2xl font-bold text-emerald-400">{fmt(res.escenario_personal.ganancia_tuya)}</p>
                  <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                    Ingreso tuyo promedio: <strong style={{ color: 'var(--color-bw-white)' }}>{fmt(res.escenario_personal.promedio_mensual)}/mes</strong>
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--color-bw-secondary)' }}>
                    Conservas el 100% del interés generado ({res.tasa_ea}% E.A.), asumiendo el 100% del riesgo con tu patrimonio personal.
                  </p>
                </div>

                {/* Holding */}
                <div className="p-4 space-y-2" style={{ background: 'rgba(139,92,246,0.06)', border: '1px solid rgba(139,92,246,0.3)' }}>
                  <p className="text-xs font-bold uppercase tracking-wider text-violet-400">
                    Escenario B · Holding Boxwill ({res.escenario_holding.porcentaje_efectivo_tuyo}% tuyo)
                  </p>
                  <p className="text-2xl font-bold text-violet-300">{fmt(res.escenario_holding.ganancia_tuya_total)}</p>
                  <div className="text-[11px] space-y-0.5" style={{ color: 'var(--color-bw-secondary)' }}>
                    <div className="flex justify-between">
                      <span>Tu nómina ({form.porcentaje_nomina}%):</span>
                      <span className="text-purple-300 font-medium">{fmt(res.escenario_holding.tu_nomina)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tu utilidad ({form.participacion_utilidades}%):</span>
                      <span className="text-violet-300 font-medium">{fmt(res.escenario_holding.tu_participacion_utilidad)}</span>
                    </div>
                    <div className="flex justify-between pt-1" style={S.divider}>
                      <span>Retenido p/ socios y crecimiento:</span>
                      <span className="text-cyan-400 font-medium">{fmt(res.escenario_holding.capital_para_socios_y_crecimiento)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Costo de oportunidad */}
              <div className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs" style={S.raised}>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={14} className={res.costo_oportunidad.supera_banco ? 'text-emerald-400' : 'text-amber-400'} />
                  <span style={{ color: 'var(--color-bw-secondary)' }}>
                    Vs. dejar el capital en banco al {res.costo_oportunidad.tasa_banco_ea}% E.A. ({fmt(res.costo_oportunidad.rendimiento_si_queda_en_banco)}):
                  </span>
                </div>
                <span className={`font-bold ${res.costo_oportunidad.supera_banco ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {res.costo_oportunidad.ganancia_extra_vs_banco >= 0 ? '+' : ''}{fmt(res.costo_oportunidad.ganancia_extra_vs_banco)} para Boxwill
                </span>
              </div>

              <div className="flex items-center justify-between pt-2" style={S.divider}>
                <span className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                  Costo de oportunidad personal por hacerlo en Holding: <strong className="text-amber-400">{fmt(res.diferencia_personal_vs_holding)}</strong>
                </span>
                {onUseInNewLoan && (
                  <button
                    type="button"
                    onClick={() => {
                      onUseInNewLoan({
                        monto_original: form.monto,
                        tasa_mensual: form.tasa_mensual,
                        num_cuotas: form.num_cuotas,
                        comision: form.comision,
                        modalidad: form.modalidad,
                        periodicidad: form.periodicidad,
                      });
                      onClose();
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white"
                    style={{ background: '#7c3aed', borderRadius: 0 }}
                  >
                    Otorgar desde Boxwill <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
