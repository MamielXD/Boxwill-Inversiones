import React, { useState } from 'react';
import { X, FileText, Printer, Copy } from 'lucide-react';
import { S, fmt, fmtPct, calcEA, getPeriodicidadMeta } from './prestamosUtils';

export default function PagareModal({ prestamo, cliente, config, onClose }) {
  const usuraEA = parseFloat(config?.tasa_usura_ea ?? 29.27);
  const usuraMensual = parseFloat(config?.tasa_usura_mensual ?? (((Math.pow(1 + usuraEA / 100, 1 / 12) - 1) * 100).toFixed(2)));

  const [docData, setDocData] = useState({
    acreedor: 'Boxwill Inversiones',
    acreedor_nit: '',
    ciudad: 'Medellín',
    deudor_nombre: prestamo.prestatario || cliente?.nombre || '',
    deudor_doc: cliente?.documento || prestamo.cliente_documento || '',
    deudor_tel: cliente?.telefono || prestamo.cliente_telefono || '',
    deudor_dir: cliente?.direccion || '',
    codeudor_nombre: '',
    codeudor_doc: '',
    incluir_carta_instrucciones: true,
    numero_pagare: `BW-${String(prestamo.id).padStart(4, '0')}`,
  });
  const [copied, setCopied] = useState(false);

  const tasaMensual = parseFloat(prestamo.tasa_mensual || 0);
  const tasaEA = parseFloat(prestamo.tasa_ea || calcEA(tasaMensual));
  const tasaMoraMensual = Math.min(parseFloat(prestamo.tasa_mora_mensual || usuraMensual), usuraMensual);
  const tasaMoraEA = Math.min(parseFloat(calcEA(tasaMoraMensual)), usuraEA);
  const perMeta = getPeriodicidadMeta(prestamo.periodicidad || 'mensual');

  const formaPagoTexto =
    prestamo.modalidad === 'solo_interes'
      ? `mediante pagos periódicos (${perMeta.label.toLowerCase()}) de solo intereses por valor de ${fmt(prestamo.cuota)}, obligándose a restituir el capital total a requerimiento o en la fecha acordada`
      : prestamo.modalidad === 'pago_unico'
        ? `en un pago único al vencimiento del plazo de ${prestamo.num_cuotas} periodo(s) (${perMeta.label.toLowerCase()}) contados desde el ${prestamo.fecha_inicio}`
        : `mediante ${prestamo.num_cuotas} cuotas ${perMeta.label.toLowerCase()}es sucesivas de ${fmt(prestamo.cuota)} cada una, iniciando el ${prestamo.fecha_inicio}`;

  function buildPlainText() {
    const lines = [
      `PAGARÉ No. ${docData.numero_pagare}`,
      `VALOR DEL CAPITAL: ${fmt(prestamo.monto_original)}`,
      `LUGAR Y FECHA DE OTORGAMIENTO: ${docData.ciudad}, ${prestamo.fecha_inicio}`,
      '',
      `Yo, ${docData.deudor_nombre || '____________________'}, mayor de edad, identificado(a) con documento No. ${docData.deudor_doc || '____________________'}, domiciliado(a) en ${docData.deudor_dir || '____________________'} (teléfono ${docData.deudor_tel || '____________________'})${docData.codeudor_nombre ? `, junto con ${docData.codeudor_nombre}, identificado(a) con documento No. ${docData.codeudor_doc || '____________________'}, en calidad de codeudor(a) solidario(a)` : ''}, declaro(amos) que por virtud del presente título valor PAGARÉ(MOS) incondicionalmente a la orden de ${docData.acreedor}${docData.acreedor_nit ? ` (NIT/ID ${docData.acreedor_nit})` : ''}, o a quien represente sus derechos, en ${docData.ciudad}, la suma de ${fmt(prestamo.monto_original)} por concepto de capital recibido en mutuo comercial.`,
      '',
      `PRIMERA - FORMA DE PAGO: El capital aquí reconocido será pagado ${formaPagoTexto}.`,
      '',
      `SEGUNDA - INTERESES REMUNERATORIOS: Sobre el saldo de capital pendiente se causarán intereses corrientes a la tasa del ${fmtPct(tasaMensual)} mensual (equivalente al ${tasaEA.toFixed(2)}% E.A.). En ningún caso los intereses corrientes o moratorios excederán el límite máximo legal permitido (Tasa de Usura vigente certificada por la Superintendencia Financiera de Colombia, hoy ${usuraEA.toFixed(2)}% E.A.).`,
      '',
      `TERCERA - INTERESES DE MORA Y CLÁUSULA ACELERATORIA: En caso de retardo superior a ${prestamo.dias_gracia ?? 5} días calendario respecto de cualquier cuota o del capital, se causarán intereses moratorios sobre el valor vencido a la tasa del ${fmtPct(tasaMoraMensual)} mensual (${tasaMoraEA.toFixed(2)}% E.A.), siempre limitada automáticamente al tope legal de usura vigente al momento del cobro (Art. 884 del Código de Comercio). El incumplimiento de una o más cuotas faculta al tenedor para declarar extinguido el plazo y exigir el pago inmediato de la totalidad de la obligación.`,
    ];

    if (docData.incluir_carta_instrucciones) {
      lines.push(
        '',
        '----------------------------------------------------------------',
        `CARTA DE INSTRUCCIONES (Art. 622 del Código de Comercio) - PAGARÉ No. ${docData.numero_pagare}`,
        '',
        `Autorizo(amos) expresa e irrevocablemente a ${docData.acreedor}, o a cualquier tenedor legítimo del Pagaré No. ${docData.numero_pagare}, para llenar los espacios en blanco relativos a la fecha de vencimiento y el valor total exigible (capital insoluto más intereses corrientes causados, intereses moratorios dentro del límite legal y gastos de cobranza debidamente soportados), en el evento de presentarse mora en el pago de cualquiera de las obligaciones pactadas o de incumplimiento de las condiciones del crédito.`,
        'La cuantía exigible será la que resulte de la liquidación contable a la fecha en que el tenedor haga exigible el título valor, sin que en ningún caso la tasa aplicada supere la tasa de usura vigente certificada por la Superintendencia Financiera de Colombia.'
      );
    }

    lines.push(
      '',
      'Para constancia se firma en ' + docData.ciudad + ', el ' + prestamo.fecha_inicio + '.',
      '',
      '______________________________          ______________________________',
      `EL DEUDOR: ${docData.deudor_nombre || 'Firma'}               EL ACREEDOR: ${docData.acreedor}`,
      `C.C./NIT: ${docData.deudor_doc || '________________'}`,
      ...(docData.codeudor_nombre ? ['', '______________________________', `CODEUDOR SOLIDARIO: ${docData.codeudor_nombre}`, `C.C./NIT: ${docData.codeudor_doc || '________________'}`] : [])
    );

    return lines.join('\n');
  }

  function handlePrintPDF() {
    const text = buildPlainText();
    const win = window.open('', '_blank', 'width=850,height=950');
    if (!win) return alert('Permite las ventanas emergentes para imprimir o guardar como PDF.');
    win.document.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Pagaré ${docData.numero_pagare} - ${docData.deudor_nombre}</title>
  <style>
    @page { size: letter; margin: 22mm; }
    body { font-family: 'Georgia', 'Times New Roman', serif; color: #111; line-height: 1.55; font-size: 12.5px; max-width: 740px; margin: 0 auto; padding: 20px; }
    h1 { text-align: center; font-size: 16px; letter-spacing: 1px; margin-bottom: 4px; text-transform: uppercase; }
    .meta { text-align: center; font-size: 11px; color: #444; margin-bottom: 18px; border-bottom: 1px solid #222; padding-bottom: 10px; }
    pre { white-space: pre-wrap; font-family: inherit; margin: 0; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>Título Valor — Pagaré a la Orden</h1>
  <div class="meta">Generado por ${docData.acreedor} · Techo Usura Ref: ${usuraEA.toFixed(2)}% E.A.</div>
  <pre>${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  function handleCopy() {
    navigator.clipboard?.writeText(buildPlainText());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.9)' }}>
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col" style={{ background: 'var(--color-bw-surface)', border: '1px solid var(--color-bw-border-strong)' }}>
        <div className="flex items-center justify-between p-5" style={{ borderBottom: '1px solid var(--color-bw-border)' }}>
          <div className="flex items-center gap-2.5">
            <FileText size={18} className="text-violet-400" />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--color-bw-white)' }}>Generador de Pagaré y Carta de Instrucciones</h2>
              <p className="text-xs" style={{ color: 'var(--color-bw-muted)' }}>
                Crédito #{prestamo.id} · {fmt(prestamo.monto_original)} · Techo legal vigente: {usuraEA.toFixed(2)}% E.A.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ color: 'var(--color-bw-muted)' }} className="p-1">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label style={S.label}>No. Pagaré</label>
              <input value={docData.numero_pagare} onChange={(e) => setDocData({ ...docData, numero_pagare: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Acreedor (Tenedor)</label>
              <input value={docData.acreedor} onChange={(e) => setDocData({ ...docData, acreedor: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>NIT / ID Acreedor</label>
              <input value={docData.acreedor_nit} onChange={(e) => setDocData({ ...docData, acreedor_nit: e.target.value })} placeholder="Opcional" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Deudor</label>
              <input value={docData.deudor_nombre} onChange={(e) => setDocData({ ...docData, deudor_nombre: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Documento Deudor (CC/NIT)</label>
              <input value={docData.deudor_doc} onChange={(e) => setDocData({ ...docData, deudor_doc: e.target.value })} placeholder="Ej: 1020304050" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Ciudad de Firma / Pago</label>
              <input value={docData.ciudad} onChange={(e) => setDocData({ ...docData, ciudad: e.target.value })} style={S.input} />
            </div>
            <div>
              <label style={S.label}>Dirección Deudor</label>
              <input value={docData.deudor_dir} onChange={(e) => setDocData({ ...docData, deudor_dir: e.target.value })} placeholder="Opcional" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Codeudor (Opcional)</label>
              <input value={docData.codeudor_nombre} onChange={(e) => setDocData({ ...docData, codeudor_nombre: e.target.value })} placeholder="Nombre codeudor" style={S.input} />
            </div>
            <div>
              <label style={S.label}>Documento Codeudor</label>
              <input value={docData.codeudor_doc} onChange={(e) => setDocData({ ...docData, codeudor_doc: e.target.value })} placeholder="CC/NIT codeudor" style={S.input} />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--color-bw-secondary)' }}>
            <input
              type="checkbox"
              checked={docData.incluir_carta_instrucciones}
              onChange={(e) => setDocData({ ...docData, incluir_carta_instrucciones: e.target.checked })}
              className="accent-violet-500 w-4 h-4"
            />
            <span>Incluir Carta de Instrucciones (Art. 622 Código de Comercio)</span>
          </label>

          <div className="p-4 text-xs leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto font-mono" style={{ ...S.raised, color: 'var(--color-bw-primary)' }}>
            {buildPlainText()}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 p-5" style={{ borderTop: '1px solid var(--color-bw-border)' }}>
          <button type="button" onClick={handleCopy} className="flex items-center gap-1.5 px-4 py-2 text-xs" style={S.raised}>
            <Copy size={13} /> {copied ? '¡Texto Copiado!' : 'Copiar Texto'}
          </button>
          <button type="button" onClick={handlePrintPDF} className="flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white" style={{ background: '#7c3aed', borderRadius: 0 }}>
            <Printer size={13} /> Imprimir / Guardar PDF
          </button>
        </div>
      </div>
    </div>
  );
}
