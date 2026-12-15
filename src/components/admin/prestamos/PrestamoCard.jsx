import React, { useState, useEffect } from 'react';
import { getLocalDateInput } from '../../../utils/localDate';
import {
  HandCoins, ChevronDown, ChevronUp, Trash2, Check, Landmark,
  AlertCircle, AlertTriangle, Pencil, Copy, ShieldCheck, ArrowRightLeft, Ban, Receipt, FileText,
} from 'lucide-react';
import {
  API_URL, S, fmt, fmtPct, calcEA, calcNA, getPeriodicidadMeta, GARANTIAS,
} from './prestamosUtils';

export default function PrestamoCard({ prestamo, onPagoAdded, onDeleted, onEdit, onRefinanciar, onCastigar, onPagare }) {
  const [expanded, setExpanded] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState('tabla'); // 'tabla' | 'pagos'
  const [showPagoForm, setShowPagoForm] = useState(false);
  const [pagoForm, setPagoForm] = useState({
    monto: '',
    fecha: getLocalDateInput(),
    notas: '',
    estrategia_abono: 'reducir_plazo',
    registrar_en_cuenta: true,
  });
  const [previewPago, setPreviewPago] = useState(null);
  const [previewPagoError, setPreviewPagoError] = useState('');
  const [loadingPreviewPago, setLoadingPreviewPago] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const [liquidacion, setLiquidacion] = useState({
    saldo_capital: prestamo.saldo_capital,
    interes_liquidacion: prestamo.interes_liquidacion,
    monto_liquidacion: prestamo.monto_liquidacion,
    interes_mora: prestamo.interes_mora || 0,
    monto_liquidacion_con_mora: prestamo.monto_liquidacion_con_mora || prestamo.monto_liquidacion,
    dias_desde_inicio: prestamo.dias_desde_inicio,
  });

  const [tablaDetalle, setTablaDetalle] = useState(null);
  const [cargandoTabla, setCargandoTabla] = useState(false);
  const [pagosList, setPagosList] = useState(null);
  const [cargandoPagos, setCargandoPagos] = useState(false);

  const monto = parseFloat(prestamo.monto_original);
  const totalPagado = parseFloat(prestamo.total_pagado || 0);
  const comision = parseFloat(prestamo.comision || 0);
  const cuota = parseFloat(prestamo.cuota || 0);
  const abonoCuotaActual = parseFloat(prestamo.abono_cuota_actual || 0);
  const modalidad = prestamo.modalidad || 'amortizacion';
  const periodicidad = prestamo.periodicidad || 'mensual';
  const perMeta = getPeriodicidadMeta(periodicidad);

  const esSoloInteres = modalidad === 'solo_interes';
  const estaPagado = prestamo.estado === 'pagado';
  const estaCerrado = ['pagado', 'refinanciado', 'castigado'].includes(prestamo.estado);
  const estaActivo = !estaCerrado;

  const totalEsperado = estaPagado
    ? totalPagado
    : (prestamo.total_programado !== null && prestamo.total_programado !== undefined
      ? parseFloat(prestamo.total_programado)
      : monto);
  const totalIntereses = estaPagado
    ? Math.max(0, totalEsperado - monto)
    : (prestamo.total_intereses_programados !== null && prestamo.total_intereses_programados !== undefined
      ? parseFloat(prestamo.total_intereses_programados)
      : parseFloat(prestamo.interes_pagado || 0));

  const pctPagado = estaPagado
    ? 100
    : (esSoloInteres
      ? (monto > 0 ? Math.min(100, (parseFloat(prestamo.capital_pagado || 0) / monto) * 100) : 0)
      : (totalEsperado > 0 ? Math.min(100, (totalPagado / totalEsperado) * 100) : 0));

  const saldoProgramado = estaPagado ? 0 : parseFloat(prestamo.saldo_programado || 0);
  const tasaEA = prestamo.tasa_ea || calcEA(parseFloat(prestamo.tasa_mensual));
  const tasaNA = calcNA(parseFloat(prestamo.tasa_mensual));
  const proximaCuota = prestamo.proxima_cuota;
  const pendienteCuota = parseFloat(prestamo.pendiente_cuota ?? (cuota - abonoCuotaActual));
  const interesMora = parseFloat(prestamo.interes_mora || 0);
  const cuotaConMora = parseFloat(prestamo.cuota_con_mora || (pendienteCuota + interesMora));
  const montoLiqConMora = parseFloat(prestamo.monto_liquidacion_con_mora || prestamo.monto_liquidacion || 0);
  const enMora = !!prestamo.en_mora;
  const enGracia = !!prestamo.en_gracia;
  const diasSinInteres = parseInt(prestamo.dias_sin_interes ?? 10);
  const isCompraCartera = prestamo.tipo_origen === 'compra_cartera';
  const garantiaObj = GARANTIAS.find((g) => g.value === prestamo.garantia_tipo);
  const previewCorresponde = previewPago
    && Number(previewPago.monto_solicitado) === parseFloat(pagoForm.monto)
    && previewPago.fecha === pagoForm.fecha;

  useEffect(() => {
    if (!showPagoForm) return;
    const fecha = pagoForm.fecha || getLocalDateInput();
    const hoy = getLocalDateInput();
    if (fecha === hoy) {
      setLiquidacion({
        saldo_capital: prestamo.saldo_capital,
        interes_liquidacion: prestamo.interes_liquidacion,
        monto_liquidacion: prestamo.monto_liquidacion,
        interes_mora: prestamo.interes_mora || 0,
        monto_liquidacion_con_mora: prestamo.monto_liquidacion_con_mora || prestamo.monto_liquidacion,
        dias_desde_inicio: prestamo.dias_desde_inicio,
      });
      return;
    }
    let cancelado = false;
    fetch(`${API_URL}?action=liquidacion&id=${prestamo.id}&fecha=${fecha}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data && !cancelado) setLiquidacion(data); })
      .catch(() => {});
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagoForm.fecha, showPagoForm, prestamo.id]);

  useEffect(() => {
    const montoPago = parseFloat(pagoForm.monto);
    setPreviewPago(null);
    setPreviewPagoError('');
    if (!showPagoForm || !Number.isFinite(montoPago) || montoPago <= 0) {
      setLoadingPreviewPago(false);
      return;
    }

    let cancelado = false;
    const timer = setTimeout(async () => {
      setLoadingPreviewPago(true);
      try {
        const params = new URLSearchParams({
          action: 'previsualizar_pago',
          id: String(prestamo.id),
          monto: String(montoPago),
          fecha: pagoForm.fecha,
        });
        const res = await fetch(`${API_URL}?${params}`, { credentials: 'include' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo calcular el desglose');
        if (!cancelado) setPreviewPago(data);
      } catch (error) {
        if (!cancelado) setPreviewPagoError(error.message);
      } finally {
        if (!cancelado) setLoadingPreviewPago(false);
      }
    }, 250);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [pagoForm.monto, pagoForm.fecha, showPagoForm, prestamo.id]);

  useEffect(() => {
    if (!expanded || activeSubTab !== 'tabla' || tablaDetalle) return;
    let cancelado = false;
    setCargandoTabla(true);
    fetch(`${API_URL}?action=tabla&id=${prestamo.id}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data && !cancelado) setTablaDetalle(data); })
      .catch(() => {})
      .finally(() => { if (!cancelado) setCargandoTabla(false); });
    return () => { cancelado = true; };
  }, [expanded, activeSubTab, tablaDetalle, prestamo.id]);

  useEffect(() => {
    if (!expanded || activeSubTab !== 'pagos' || pagosList) return;
    let cancelado = false;
    setCargandoPagos(true);
    fetch(`${API_URL}?action=pagos&id=${prestamo.id}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (Array.isArray(data) && !cancelado) setPagosList(data); })
      .catch(() => {})
      .finally(() => { if (!cancelado) setCargandoPagos(false); });
    return () => { cancelado = true; };
  }, [expanded, activeSubTab, pagosList, prestamo.id]);

  async function handlePago(e) {
    e.preventDefault();
    if (!pagoForm.monto || parseFloat(pagoForm.monto) <= 0) return alert('Monto obligatorio mayor a 0');
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}?action=pago`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prestamo_id: prestamo.id,
          monto: parseFloat(pagoForm.monto),
          fecha: pagoForm.fecha,
          notas: pagoForm.notas,
          estrategia_abono: pagoForm.estrategia_abono,
          registrar_en_cuenta: pagoForm.registrar_en_cuenta,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error registrando pago');
      setShowPagoForm(false);
      setTablaDetalle(null);
      setPagosList(null);
      setPagoForm({
        monto: '',
        fecha: getLocalDateInput(),
        notas: '',
        estrategia_abono: 'reducir_plazo',
        registrar_en_cuenta: true,
      });
      onPagoAdded();
    } catch (error) {
      alert(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePago(pagoId) {
    if (!confirm('¿Anular este pago? Si fue registrado en cuenta bancaria, también se revertirá el movimiento.')) return;
    try {
      const res = await fetch(`${API_URL}?action=pago`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pagoId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo anular el pago');
      setTablaDetalle(null);
      setPagosList(null);
      onPagoAdded();
    } catch (err) {
      alert(err.message);
    }
  }

  function handleCopyCobranza() {
    const fechaTxt = proximaCuota?.fecha_vencimiento || 'a convenir';
    const valorExigible = enMora ? cuotaConMora : (esSoloInteres ? cuota : pendienteCuota);
    const lineas = [
      `Hola ${prestamo.prestatario}, te comparto el resumen de tu crédito #${prestamo.id} con Boxwill:`,
      `- Saldo de capital pendiente: ${fmt(prestamo.saldo_capital)}`,
      proximaCuota ? `- Cuota #${proximaCuota.cuota_num} (vence ${fechaTxt}): ${fmt(pendienteCuota)}` : `- Cuota de interés (${perMeta.label}): ${fmt(cuota)}`,
    ];
    if (enMora && interesMora > 0) {
      lineas.push(`- Interés moratorio (${prestamo.dias_atraso} días de atraso): ${fmt(interesMora)}`);
    }
    lineas.push(`- Total exigible a hoy: ${fmt(valorExigible)}`);
    lineas.push(`- Valor liquidación total hoy: ${fmt(montoLiqConMora)}`);
    navigator.clipboard?.writeText(lineas.join('\n'));
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2000);
  }

  const cardBorder = estaPagado
    ? '1px solid rgba(34,197,94,0.2)'
    : prestamo.estado === 'castigado'
      ? '1px solid rgba(239,68,68,0.25)'
      : prestamo.estado === 'refinanciado'
        ? '1px solid rgba(107,114,128,0.25)'
        : enMora
          ? '1px solid rgba(239,68,68,0.45)'
          : enGracia
            ? '1px solid rgba(245,158,11,0.4)'
            : '1px solid var(--color-bw-border)';

  const badgeEstado = (() => {
    if (estaPagado) return { txt: 'Pagado', cls: 'text-green-400', bg: 'rgba(34,197,94,0.08)', br: 'rgba(34,197,94,0.2)' };
    if (prestamo.estado === 'refinanciado') return { txt: 'Refinanciado', cls: 'text-gray-400', bg: 'rgba(156,163,175,0.08)', br: 'rgba(156,163,175,0.25)' };
    if (prestamo.estado === 'castigado') return { txt: 'Castigado', cls: 'text-red-400', bg: 'rgba(239,68,68,0.08)', br: 'rgba(239,68,68,0.25)' };
    if (enMora) return { txt: `Mora +${prestamo.dias_atraso}d`, cls: 'text-red-400', bg: 'rgba(239,68,68,0.1)', br: 'rgba(239,68,68,0.35)' };
    if (enGracia) return { txt: `Gracia (${prestamo.dias_gracia_restantes}d)`, cls: 'text-amber-400', bg: 'rgba(245,158,11,0.1)', br: 'rgba(245,158,11,0.3)' };
    return { txt: 'Activo', cls: 'text-violet-400', bg: 'rgba(139,92,246,0.1)', br: 'rgba(139,92,246,0.25)' };
  })();

  const isLiquidacionAnticipada = estaActivo && parseFloat(liquidacion.monto_liquidacion || 0) > 0 && parseFloat(liquidacion.monto_liquidacion || 0) < saldoProgramado - 1;

  return (
    <div style={{ background: 'var(--color-bw-surface)', border: cardBorder, overflow: 'hidden' }}>
      <div className="p-4">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-semibold truncate" style={{ color: 'var(--color-bw-white)' }}>{prestamo.prestatario}</h4>

              <span className={`px-2 py-0.5 text-[10px] font-medium flex items-center gap-1 ${badgeEstado.cls}`}
                style={{ background: badgeEstado.bg, border: `1px solid ${badgeEstado.br}` }}>
                {enMora && <AlertTriangle size={9} />}
                {estaPagado && <Check size={9} />}
                {badgeEstado.txt}
              </span>

              {isCompraCartera && (
                <span className="px-2 py-0.5 text-[10px] font-medium flex items-center gap-1 text-amber-300"
                  style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)' }}>
                  <ArrowRightLeft size={9} /> Cesión: {prestamo.cedente || 'Externa'}
                </span>
              )}

              {prestamo.garantia_tipo && prestamo.garantia_tipo !== 'ninguna' && (
                <span className="px-2 py-0.5 text-[10px] flex items-center gap-1 text-cyan-300"
                  style={{ background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.2)' }}>
                  <ShieldCheck size={9} /> {garantiaObj?.label || prestamo.garantia_tipo}
                </span>
              )}
            </div>

            <p className="text-xs mt-1" style={{ color: 'var(--color-bw-muted)' }}>
              {fmt(monto)} · {parseFloat(prestamo.tasa_mensual) > 0 ? `${fmtPct(prestamo.tasa_mensual)}/mes (${tasaEA}% E.A. · ${tasaNA}% N.A.)` : 'Sin interés'}
              {comision > 0 ? ` + ${fmt(comision)} com. (${prestamo.comision_tipo === 'descontada' ? 'desc.' : 'dif.'})` : ''}
              {' · '}
              {esSoloInteres ? `Solo interés (${perMeta.label})` : `${prestamo.num_cuotas} cuotas ${perMeta.label.toLowerCase()}`}
              {' · '}desde {prestamo.fecha_inicio}
            </p>

            {isCompraCartera && parseFloat(prestamo.valor_compra_cartera || 0) > 0 && (
              <p className="text-[11px] mt-0.5 text-amber-400/90">
                Costo adquisición holding: {fmt(prestamo.valor_compra_cartera)} · Cobrado Boxwill: {fmt(prestamo.total_pagado_holding || 0)}
              </p>
            )}

            {(prestamo.notas || prestamo.garantia_detalle) && (
              <p className="text-[11px] mt-1 italic truncate" style={{ color: 'var(--color-bw-secondary)' }} title={prestamo.notas || prestamo.garantia_detalle}>
                {prestamo.garantia_detalle ? `Respaldo: ${prestamo.garantia_detalle}` : prestamo.notas}
              </p>
            )}
          </div>

          <div className="text-right flex-shrink-0">
            <p className="text-lg font-bold" style={{ color: 'var(--color-bw-white)' }}>
              {estaActivo ? fmt(esSoloInteres ? cuota : pendienteCuota) : fmt(cuota)}
              <span className="text-xs font-normal ml-1" style={{ color: 'var(--color-bw-muted)' }}>{perMeta.sufijo}</span>
            </p>
            {abonoCuotaActual > 0 && estaActivo && (
              <p className="text-[10px] text-emerald-500 font-medium -mt-0.5">{fmt(abonoCuotaActual)} abonados a cuota</p>
            )}
            {estaActivo && proximaCuota && (
              <p className={`text-xs font-medium flex items-center gap-1 justify-end ${enMora ? 'text-red-400' : enGracia ? 'text-amber-400' : 'text-gray-500'}`}>
                {enMora ? <><AlertCircle size={10} /> Vencida:</> : 'Vence:'} {proximaCuota.fecha_vencimiento}
              </p>
            )}
            {enMora && interesMora > 0 && (
              <p className="text-[11px] text-red-400 font-semibold">
                + {fmt(interesMora)} mora ({prestamo.tasa_mora_mensual}%)
              </p>
            )}
          </div>
        </div>

        {/* Resumen numérico rápido */}
        {estaActivo && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 p-2.5 text-xs" style={S.raised}>
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--color-bw-muted)' }}>Capital pendiente</span>
              <span className="font-bold text-white">{fmt(prestamo.saldo_capital)}</span>
            </div>
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--color-bw-muted)' }}>Interés cobrado</span>
              <span className="font-bold text-emerald-400">{fmt(prestamo.interes_pagado_holding ?? prestamo.interes_pagado)}</span>
            </div>
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--color-bw-muted)' }}>{enMora ? 'Exigible con mora' : 'Próxima cuota'}</span>
              <span className={`font-bold ${enMora ? 'text-red-400' : 'text-cyan-400'}`}>
                {fmt(enMora ? cuotaConMora : (esSoloInteres ? cuota : pendienteCuota))}
              </span>
            </div>
            <div>
              <span className="text-[10px] block" style={{ color: 'var(--color-bw-muted)' }}>Liquidar hoy</span>
              <span className="font-bold text-violet-300">{fmt(montoLiqConMora)}</span>
            </div>
          </div>
        )}

        {/* Progreso */}
        <div className="mt-3">
          <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--color-bw-muted)' }}>
            <span className="text-emerald-400">{fmt(totalPagado)} recibido (total)</span>
            <span>{estaActivo ? `${fmt(montoLiqConMora)} p/ liquidar` : prestamo.estado.toUpperCase()}</span>
          </div>
          <div className="h-1.5 overflow-hidden" style={{ background: 'var(--color-bw-raised)' }}>
            <div className="h-full transition-all" style={{ width: `${pctPagado}%`, background: 'linear-gradient(to right, #7c3aed, #10b981)' }} />
          </div>
          <div className="flex justify-between text-[11px] mt-1" style={{ color: 'var(--color-bw-muted)' }}>
            <span>{pctPagado.toFixed(1)}% {esSoloInteres ? 'capital cubierto' : 'cobrado'}</span>
            <span>{esSoloInteres ? `Capital base: ${fmt(monto)}` : `Total prog.: ${fmt(totalEsperado)} (Int: ${fmt(totalIntereses)})`}</span>
          </div>
        </div>

        {/* Acciones */}
        <div className="flex gap-2 mt-3 flex-wrap">
          {estaActivo && (
            <>
              <button
                onClick={() => {
                  setPagoForm((prev) => ({
                    ...prev,
                    monto: (enMora ? cuotaConMora : (esSoloInteres ? cuota : pendienteCuota)).toFixed(2),
                    notas: '',
                  }));
                  setShowPagoForm(!showPagoForm);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-emerald-400 text-xs transition-colors"
                style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)', borderRadius: 0 }}
              >
                <Check size={11} /> Registrar Pago
              </button>

              <button
                onClick={() => {
                  setPagoForm((prev) => ({
                    ...prev,
                    monto: montoLiqConMora.toFixed(2),
                    notas: 'Liquidación total del préstamo',
                  }));
                  setShowPagoForm(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-violet-400 text-xs transition-colors"
                style={{ background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.25)', borderRadius: 0 }}
              >
                Liquidar Hoy
              </button>

              <button
                onClick={() => typeof onRefinanciar === 'function' && onRefinanciar(prestamo)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-amber-400 text-xs transition-colors"
                style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 0 }}
              >
                <HandCoins size={11} /> Refinanciar
              </button>

              <button
                type="button"
                onClick={handleCopyCobranza}
                className="flex items-center gap-1.5 px-3 py-1.5 text-cyan-400 text-xs transition-colors"
                style={{ background: 'rgba(34,211,238,0.06)', border: '1px solid rgba(34,211,238,0.25)', borderRadius: 0 }}
                title="Copiar recordatorio de cobro para WhatsApp"
              >
                <Copy size={11} /> {copiedMsg ? '¡Copiado!' : 'Cobranza'}
              </button>
            </>
          )}

          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors"
            style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', borderRadius: 0, color: 'var(--color-bw-secondary)' }}
          >
            {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            Detalle y Pagos ({prestamo.num_pagos || 0})
          </button>

          <div className="flex gap-1.5 ml-auto">
            {onPagare && (
              <button
                onClick={() => onPagare(prestamo)}
                title="Generar Pagaré / Carta de Instrucciones"
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs transition-colors text-violet-300 hover:text-white"
                style={{ background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.25)', borderRadius: 0 }}
              >
                <FileText size={11} /> Pagaré
              </button>
            )}
            {estaActivo && onCastigar && (
              <button
                onClick={() => onCastigar(prestamo)}
                title="Castigar como incobrable"
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs transition-colors hover:text-orange-400"
                style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', borderRadius: 0, color: 'var(--color-bw-muted)' }}
              >
                <Ban size={11} />
              </button>
            )}
            <button
              onClick={() => onEdit(prestamo)}
              title="Editar"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors hover:text-white"
              style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', borderRadius: 0, color: 'var(--color-bw-muted)' }}
            >
              <Pencil size={11} />
            </button>
            <button
              onClick={() => { if (confirm('¿Eliminar préstamo y revertir todos sus movimientos asociados en caja?')) onDeleted(prestamo.id); }}
              title="Eliminar"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors hover:text-red-400"
              style={{ background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)', borderRadius: 0, color: 'var(--color-bw-muted)' }}
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>
      </div>

      {/* Formulario de Pago */}
      {showPagoForm && (
        <div className="px-4 pb-4 pt-4" style={{ borderTop: '1px solid var(--color-bw-border)', background: 'rgba(16,185,129,0.03)' }}>
          <form onSubmit={handlePago}>
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <p className="text-xs font-semibold text-emerald-400">Registrar Pago Recibido</p>
              <div className="flex gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPagoForm((p) => ({ ...p, monto: (esSoloInteres ? cuota : pendienteCuota).toFixed(2) }))}
                  className="text-cyan-400 hover:underline"
                >
                  Cuota ({fmt(esSoloInteres ? cuota : pendienteCuota)})
                </button>
                {enMora && interesMora > 0 && (
                  <button
                    type="button"
                    onClick={() => setPagoForm((p) => ({ ...p, monto: cuotaConMora.toFixed(2) }))}
                    className="text-red-400 hover:underline"
                  >
                    Cuota + Mora ({fmt(cuotaConMora)})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPagoForm((p) => ({ ...p, monto: parseFloat(liquidacion.monto_liquidacion_con_mora || liquidacion.monto_liquidacion || 0).toFixed(2) }))}
                  className="text-violet-400 hover:underline"
                >
                  Liquidar ({fmt(liquidacion.monto_liquidacion_con_mora || liquidacion.monto_liquidacion)})
                </button>
              </div>
            </div>

            {/* Info liquidación a fecha */}
            <div className="mb-3 px-3 py-2 text-xs" style={{ border: '1px solid rgba(139,92,246,0.3)', background: 'rgba(139,92,246,0.05)' }}>
              <div className="flex items-center justify-between gap-3">
                <span style={{ color: 'var(--color-bw-muted)' }}>Liquidación al {pagoForm.fecha}</span>
                <span className="font-semibold text-violet-300">{fmt(liquidacion.monto_liquidacion_con_mora || liquidacion.monto_liquidacion)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 mt-1 text-[11px] flex-wrap" style={{ color: 'var(--color-bw-muted)' }}>
                <span>Capital: {fmt(liquidacion.saldo_capital)}</span>
                <span>Int. corriente + com.: {fmt(liquidacion.interes_liquidacion)}</span>
                {parseFloat(liquidacion.interes_mora || 0) > 0 && (
                  <span className="text-red-400">Mora: {fmt(liquidacion.interes_mora)}</span>
                )}
              </div>
              {isLiquidacionAnticipada && (
                <p className="mt-1 text-[11px] text-emerald-400">Liquidación anticipada calculada con interés prorrateado a la fecha.</p>
              )}
              {liquidacion.dias_desde_inicio < diasSinInteres && (
                <p className="mt-1 text-[11px] text-emerald-400">Devolución antes de {diasSinInteres} días: sin interés prorrateado.</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-3">
              {previewPago?.monto_abono_extra > 0.01 && (
                <div>
                  <label style={S.label}>Estrategia Abono</label>
                  <select
                    value={pagoForm.estrategia_abono}
                    onChange={(e) => setPagoForm({ ...pagoForm, estrategia_abono: e.target.value })}
                    style={S.input}
                  >
                    <option value="reducir_plazo">Reducir Plazo (misma cuota)</option>
                    <option value="reducir_cuota">Reducir Cuota (mismo plazo)</option>
                  </select>
                </div>
              )}

              <div>
                <label style={S.label}>Monto (COP)</label>
                <input
                  type="number"
                  step="0.01"
                  autoFocus
                  value={pagoForm.monto}
                  onChange={(e) => setPagoForm({ ...pagoForm, monto: e.target.value })}
                  placeholder={fmt(cuota)}
                  style={S.input}
                />
              </div>

              <div>
                <label style={S.label}>Fecha</label>
                <input
                  type="date"
                  value={pagoForm.fecha}
                  onChange={(e) => setPagoForm({ ...pagoForm, fecha: e.target.value })}
                  style={S.input}
                />
              </div>

              <div className={previewPago?.monto_abono_extra > 0.01 ? 'sm:col-span-4' : 'sm:col-span-1'}>
                <label style={S.label}>Notas</label>
                <input
                  value={pagoForm.notas}
                  onChange={(e) => setPagoForm({ ...pagoForm, notas: e.target.value })}
                  placeholder="Referencia, transferencia..."
                  style={S.input}
                />
              </div>
            </div>

            <div className="mb-3 px-3 py-2 text-xs" style={{ border: '1px solid rgba(34,197,94,0.25)', background: 'rgba(34,197,94,0.04)' }}>
              <p className="font-semibold text-emerald-400 mb-2">Desglose antes de confirmar</p>
              {loadingPreviewPago ? (
                <p style={{ color: 'var(--color-bw-muted)' }}>Calculando distribución del pago...</p>
              ) : previewPagoError ? (
                <p className="text-red-400" role="alert">{previewPagoError}</p>
              ) : previewPago ? (
                <>
                  <p className="mb-2 text-emerald-300">
                    {previewPago.tipo_pago === 'liquidacion'
                      ? 'Liquidación total'
                      : previewPago.tipo_pago === 'mixto'
                        ? 'Cuota + abono extraordinario a capital'
                        : previewPago.tipo_pago === 'abono_capital'
                          ? 'Abono extraordinario a capital'
                          : 'Pago de cuota'}
                  </p>
                  {previewCorresponde && (
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-x-4 gap-y-2" style={{ color: 'var(--color-bw-muted)' }}>
                      <span>{previewPago.tipo_pago === 'liquidacion' ? 'Capital liquidado' : 'Capital de cuota'}: <b className="text-blue-300">{fmt(previewPago.tipo_pago === 'liquidacion' ? previewPago.monto_capital : previewPago.monto_capital_cuota)}</b></span>
                      {previewPago.tipo_pago !== 'liquidacion' && (
                        <span>Abono extra a capital: <b className="text-blue-300">{fmt(previewPago.monto_abono_extra)}</b></span>
                      )}
                      <span>Capital total cubierto: <b className="text-blue-200">{fmt(previewPago.monto_capital_cuota + previewPago.monto_abono_extra)}</b></span>
                      <span>Interés: <b className="text-emerald-300">{fmt(previewPago.monto_interes)}</b></span>
                      <span>Mora: <b className="text-red-300">{fmt(previewPago.monto_mora)}</b></span>
                      {previewPago.monto_comision > 0.01 && (
                        <span>Comisión: <b className="text-emerald-300">{fmt(previewPago.monto_comision)}</b></span>
                      )}
                      <span>Saldo de capital después: <b className="text-white">{fmt(previewPago.saldo_capital_restante)}</b></span>
                    </div>
                  )}
                </>
              ) : (
                <p style={{ color: 'var(--color-bw-muted)' }}>Ingresa un monto para ver cómo se distribuirá antes de pagar.</p>
              )}
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pagoForm.registrar_en_cuenta}
                  onChange={(e) => setPagoForm({ ...pagoForm, registrar_en_cuenta: e.target.checked })}
                  className="accent-cyan-500 w-3.5 h-3.5"
                />
                <Landmark size={12} className="text-cyan-400" />
                <span className="text-xs text-cyan-400">Separar en Cuenta Bancaria (Capital → Depósito · Interés/Mora → Utilidad)</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={saving || loadingPreviewPago || !previewCorresponde || !!previewPagoError}
                  className="px-4 py-1.5 text-white text-xs disabled:opacity-50"
                  style={{ background: '#059669', borderRadius: 0 }}
                >
                  {saving ? 'Guardando...' : 'Confirmar Pago'}
                </button>
                <button type="button" onClick={() => setShowPagoForm(false)} className="px-3 py-1.5 text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                  Cancelar
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Desplegable: Tabla de Amortización + Historial de Pagos */}
      {expanded && (
        <div style={{ borderTop: '1px solid var(--color-bw-border)' }}>
          <div className="flex items-center gap-2 px-4 py-2" style={{ background: 'var(--color-bw-raised)', borderBottom: '1px solid var(--color-bw-border)' }}>
            <button
              type="button"
              onClick={() => setActiveSubTab('tabla')}
              className={`px-3 py-1 text-xs font-medium ${activeSubTab === 'tabla' ? 'text-white bg-violet-600' : 'text-gray-400 hover:text-white'}`}
              style={{ borderRadius: 0 }}
            >
              Tabla de Amortización
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('pagos')}
              className={`px-3 py-1 text-xs font-medium flex items-center gap-1 ${activeSubTab === 'pagos' ? 'text-white bg-emerald-700' : 'text-gray-400 hover:text-white'}`}
              style={{ borderRadius: 0 }}
            >
              <Receipt size={11} /> Historial de Pagos ({prestamo.num_pagos || 0})
            </button>
          </div>

          {activeSubTab === 'tabla' ? (
            cargandoTabla || !tablaDetalle ? (
              <div className="text-center py-6 text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cargando tabla...</div>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead style={{ background: 'var(--color-bw-raised)', position: 'sticky', top: 0 }}>
                    <tr>
                      {['#', 'Fecha', 'Cuota', 'Capital', 'Interés', 'Pendiente', 'Saldo'].map((h, i) => (
                        <th key={h} className={`py-2 px-3 font-medium ${i >= 2 ? 'text-right' : 'text-left'}`}
                          style={{ color: i === 5 ? '#34d399' : 'var(--color-bw-muted)' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tablaDetalle.tabla.map((c, i) => {
                      const cuotasPagadas = tablaDetalle.cuotas_pagadas;
                      const pagada = estaPagado || i < cuotasPagadas;
                      const parcial = !estaPagado && i === cuotasPagadas;
                      return (
                        <tr key={i} style={{ opacity: pagada ? 0.45 : 1, background: parcial ? 'rgba(139,92,246,0.06)' : 'transparent', borderBottom: '1px solid var(--color-bw-border)' }}>
                          <td className="py-2 px-3" style={{ color: 'var(--color-bw-muted)' }}>
                            {pagada ? <span className="text-green-600"><Check size={11} /></span> : c.cuota_num}
                          </td>
                          <td className="py-2 px-3" style={{ color: 'var(--color-bw-secondary)' }}>{c.fecha_vencimiento}</td>
                          <td className="py-2 px-3 text-right" style={{ color: 'var(--color-bw-white)' }}>{fmt(c.cuota_total)}</td>
                          <td className="py-2 px-3 text-right text-blue-400">{fmt(c.capital)}</td>
                          <td className="py-2 px-3 text-right text-emerald-400">{fmt(c.interes)}</td>
                          <td className="py-2 px-3 text-right font-medium" style={{ color: 'var(--color-bw-white)' }}>
                            {pagada ? fmt(0) : parcial ? fmt(Math.max(0, c.cuota_total - tablaDetalle.abono_cuota_actual)) : fmt(c.cuota_total)}
                          </td>
                          <td className="py-2 px-3 text-right" style={{ color: 'var(--color-bw-secondary)' }}>{fmt(c.saldo_restante)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            cargandoPagos || !pagosList ? (
              <div className="text-center py-6 text-xs" style={{ color: 'var(--color-bw-muted)' }}>Cargando historial de pagos...</div>
            ) : pagosList.length === 0 ? (
              <div className="text-center py-6 text-xs" style={{ color: 'var(--color-bw-muted)' }}>Sin pagos registrados aún.</div>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead style={{ background: 'var(--color-bw-raised)', position: 'sticky', top: 0 }}>
                    <tr>
                      <th className="py-2 px-3 text-left font-medium" style={{ color: 'var(--color-bw-muted)' }}>Fecha</th>
                      <th className="py-2 px-3 text-left font-medium" style={{ color: 'var(--color-bw-muted)' }}>Tipo</th>
                      <th className="py-2 px-3 text-right font-medium" style={{ color: 'var(--color-bw-muted)' }}>Total</th>
                      <th className="py-2 px-3 text-right font-medium text-blue-400">Capital</th>
                      <th className="py-2 px-3 text-right font-medium text-emerald-400">Interés</th>
                      <th className="py-2 px-3 text-right font-medium text-red-400">Mora</th>
                      <th className="py-2 px-3 text-left font-medium" style={{ color: 'var(--color-bw-muted)' }}>Notas</th>
                      <th className="py-2 px-3 text-center font-medium" style={{ color: 'var(--color-bw-muted)' }}>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagosList.map((pg) => (
                      <tr key={pg.id} style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
                        <td className="py-2 px-3" style={{ color: 'var(--color-bw-secondary)' }}>{pg.fecha}</td>
                        <td className="py-2 px-3 uppercase text-[10px]" style={{ color: pg.tipo_pago === 'cesion_previa' ? '#fbbf24' : 'var(--color-bw-primary)' }}>
                          {({
                            cuota: 'Cuota',
                            abono_capital: 'Abono a capital',
                            mixto: 'Cuota + extra',
                            liquidacion: 'Liquidación',
                            cesion_previa: 'Cesión previa',
                          })[pg.tipo_pago] || pg.tipo_pago || 'Cuota'}
                          {pg.desglose_estimado && (
                            <span
                              className="block normal-case text-[9px] text-amber-400"
                              title="El registro antiguo no guardó el desglose; se estimó para reconciliar el historial con el total."
                            >
                              Desglose estimado
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold" style={{ color: 'var(--color-bw-white)' }}>{fmt(pg.monto)}</td>
                        <td className="py-2 px-3 text-right text-blue-400">{fmt(pg.monto_capital)}</td>
                        <td className="py-2 px-3 text-right text-emerald-400">{fmt(pg.monto_interes)}</td>
                        <td className="py-2 px-3 text-right text-red-400">{fmt(pg.monto_mora)}</td>
                        <td className="py-2 px-3 truncate max-w-[160px]" style={{ color: 'var(--color-bw-muted)' }} title={pg.notas || ''}>{pg.notas || '—'}</td>
                        <td className="py-2 px-3 text-center">
                          {pg.tipo_pago !== 'cesion_previa' && (
                            <button
                              type="button"
                              onClick={() => handleDeletePago(pg.id)}
                              className="text-gray-500 hover:text-red-400 p-1"
                              title="Anular pago y revertir caja"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
