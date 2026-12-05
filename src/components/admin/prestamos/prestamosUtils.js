export const API_URL = import.meta.env.PUBLIC_API_URL + '/prestamos.php';
export const CUENTA_API_URL = import.meta.env.PUBLIC_API_URL + '/cuenta.php';

export const S = {
  card: { background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border)' },
  raised: { background: 'var(--color-bw-raised)', border: '1px solid var(--color-bw-border-strong)' },
  divider: { borderTop: '1px solid var(--color-bw-border)' },
  input: {
    background: 'var(--color-bw-raised)',
    border: '1px solid var(--color-bw-border-strong)',
    color: 'var(--color-bw-white)',
    borderRadius: 0,
    width: '100%',
    padding: '0.5rem 0.625rem',
    fontSize: 'var(--text-bw-sm)',
  },
  label: {
    color: 'var(--color-bw-muted)',
    fontSize: 'var(--text-bw-xs)',
    display: 'block',
    marginBottom: '0.25rem',
  },
};

export const fmt = (n) =>
  parseFloat(n || 0).toLocaleString('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 2,
  });

export const fmtCompact = (n) =>
  parseFloat(n || 0).toLocaleString('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  });

export const fmtPct = (n) => `${parseFloat(n || 0).toFixed(2)}%`;
export const calcEA = (t) => (parseFloat(t || 0) > 0 ? ((Math.pow(1 + parseFloat(t) / 100, 12) - 1) * 100).toFixed(2) : '0.00');
export const calcNA = (t) => (parseFloat(t || 0) * 12).toFixed(2);

export const MODALIDADES = [
  { value: 'amortizacion', label: 'Amortización Francesa (Cuota fija)' },
  { value: 'solo_interes', label: 'Solo Interés (Capital abierto)' },
  { value: 'pago_unico', label: 'Pago Único (Bullet al vencimiento)' },
];

export const PERIODICIDADES = [
  { value: 'mensual', label: 'Mensual', sufijo: '/mes', dias: 30 },
  { value: 'quincenal', label: 'Quincenal', sufijo: '/quinc.', dias: 15 },
  { value: 'semanal', label: 'Semanal', sufijo: '/sem.', dias: 7 },
];

export const LINEAS_CREDITO = [
  { value: 'comercial', label: 'Comercial / Capital de Trabajo' },
  { value: 'consumo', label: 'Consumo / Libre Inversión' },
  { value: 'puente', label: 'Crédito Puente' },
  { value: 'cartera_adquirida', label: 'Cartera Adquirida (Cesión)' },
];

export const GARANTIAS = [
  { value: 'ninguna', label: 'Sin garantía formal' },
  { value: 'pagare', label: 'Pagaré / Letra' },
  { value: 'codeudor', label: 'Codeudor / Fiador' },
  { value: 'prenda', label: 'Prenda (Vehículo / Equipo)' },
  { value: 'hipoteca', label: 'Hipoteca' },
  { value: 'otro', label: 'Otro respaldo' },
];

export const AGING_META = {
  al_dia: { label: 'Al día', color: 'text-emerald-400', border: 'rgba(16,185,129,0.25)', bg: 'rgba(16,185,129,0.06)' },
  en_gracia: { label: 'En gracia', color: 'text-amber-400', border: 'rgba(245,158,11,0.3)', bg: 'rgba(245,158,11,0.08)' },
  mora_1_30: { label: 'Mora 1-30d', color: 'text-orange-400', border: 'rgba(249,115,22,0.3)', bg: 'rgba(249,115,22,0.08)' },
  mora_31_60: { label: 'Mora 31-60d', color: 'text-red-400', border: 'rgba(239,68,68,0.35)', bg: 'rgba(239,68,68,0.08)' },
  mora_61_90: { label: 'Mora 61-90d', color: 'text-red-500', border: 'rgba(220,38,38,0.45)', bg: 'rgba(220,38,38,0.1)' },
  mora_mas_90: { label: 'Mora +90d', color: 'text-rose-500', border: 'rgba(225,29,72,0.5)', bg: 'rgba(225,29,72,0.12)' },
};

export function getPeriodicidadMeta(periodicidad) {
  return PERIODICIDADES.find((p) => p.value === periodicidad) || PERIODICIDADES[0];
}

export function calcularPreviewLocal({
  monto,
  tasaMensual,
  numCuotas,
  comision = 0,
  comisionTipo = 'diferida',
  modalidad = 'amortizacion',
  periodicidad = 'mensual',
}) {
  const m = parseFloat(monto) || 0;
  const t = parseFloat(tasaMensual) || 0;
  const n = Math.max(1, parseInt(numCuotas) || 1);
  const c = parseFloat(comision) || 0;
  if (m <= 0) return null;

  const diasPeriodo = getPeriodicidadMeta(periodicidad).dias;
  const r = (t * (diasPeriodo / 30)) / 100;
  const comDif = comisionTipo === 'descontada' ? 0 : c;

  if (modalidad === 'solo_interes') {
    const cuota = m * r;
    return {
      cuota,
      totalPagar: null,
      totalIntereses: cuota,
      esSoloInteres: true,
    };
  }

  if (modalidad === 'pago_unico') {
    const intTotal = r > 0 ? m * (Math.pow(1 + r, n) - 1) : 0;
    const totalPagar = m + intTotal + comDif;
    return {
      cuota: totalPagar,
      totalPagar,
      totalIntereses: intTotal + c,
      esSoloInteres: false,
    };
  }

  const cuotaBase = r === 0 ? m / n : (m * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);
  const cuota = cuotaBase + comDif / n;
  const totalPagar = cuota * n;
  return {
    cuota,
    totalPagar,
    totalIntereses: totalPagar - m + (comisionTipo === 'descontada' ? c : 0),
    esSoloInteres: false,
  };
}
