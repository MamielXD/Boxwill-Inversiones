# Boxwill Inversiones

Sistema integral de gestión de inversiones, préstamos y patrimonio con panel de administración y control de flujos de caja.

## Demo

[Ver proyecto](https://inversiones.boxwill.com/)

## Tecnologías

- Astro
- React
- Tailwind CSS
- PHP (Backend / API)
- MySQL

## Funcionalidades

- Panel de control de inversiones con cálculo automático de ROI y rentabilidad anual/mensual.
- Gestión de préstamos, cuotas y cálculo de intereses.
- Control de inventario de herramientas, repuestos y consumibles, incluyendo modo de "despiece".
- Gestión de caja, rendimientos y cuentas bancarias integradas.
- Varias cuentas y balances en COP, USD, EUR, GBP, CHF, DKK, NOK, SEK, PLN, CAD o MXN, con transferencias y conversión de referencia a COP.
- Seguimiento de acciones y ETFs de USA, Colombia y Europa, con compras/ventas fraccionarias, comisiones, dividendos y valoración en COP.
- Conversión asistida de registros bursátiles antiguos al módulo de acciones, conservando el historial y sin duplicar movimientos de efectivo.
- Registro de dividendos de acciones USA con importes brutos, retenciones efectivamente aplicadas y netos acreditados.
- Gráficos interactivos de distribución y evolución del portafolio.

Las operaciones de acciones se registran después de ejecutarlas en un broker; la app no envía órdenes. Los tipos de cambio y precios de mercado se consultan desde el backend y requieren acceso HTTPS saliente y `allow_url_fopen` habilitado en PHP. Las cotizaciones pueden tener retraso y no sustituyen el precio de ejecución del broker.

## Instalación

```bash
git clone https://github.com/MamielXD/Boxwill-Inversiones.git
cd Boxwill-Inversiones
npm install
npm run dev
```