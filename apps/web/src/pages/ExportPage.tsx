import { Card, PageHead } from "../components/ui";

const EXPORTS = [
  { kind: "clientes", title: "Clientes", text: "Nombre, documento (enmascarado), teléfono, dirección, estado y consentimiento de privacidad." },
  { kind: "prestamos", title: "Préstamos", text: "Código, cliente, estado, capital, tasa efectiva, cuotas, saldo pendiente, próximo vencimiento y atraso." },
  { kind: "pagos", title: "Pagos", text: "Cada pago y cada reverso con su fecha, préstamo, cliente, monto, forma y referencia." },
];

/** El prestamista siempre puede llevarse su información: archivos CSV que abren en Excel o Google Sheets. */
export function ExportPage() {
  return (
    <div className="stack">
      <PageHead title="Exportar datos" subtitle="Descarga tu información en archivos que abren en Excel. Es tuya: llévatela cuando quieras." />
      <div className="grid cols-3">
        {EXPORTS.map((item) => (
          <Card key={item.kind} title={item.title}>
            <div className="stack">
              <p className="muted">{item.text}</p>
              <a className="btn secondary" href={`/api/v1/export/${item.kind}`} download>
                Descargar {item.title.toLowerCase()} (CSV)
              </a>
            </div>
          </Card>
        ))}
      </div>
      <Card title="Copia completa de tus datos (JSON)">
        <div className="stack">
          <p className="muted">
            Un solo archivo con tus clientes, préstamos con su plan de cuotas, pagos con su recibo, contabilidad, contactos de cobranza y cuentas de cobro. Guárdalo de vez en cuando
            (por ejemplo, cada semana) en tu computadora o en tu correo. Lleva una huella para comprobar después que nadie lo cambió.
          </p>
          <a className="btn accent" href="/api/v1/backup" download>
            Descargar copia completa (JSON)
          </a>
          <p className="muted small">
            Los documentos de identidad salen enmascarados y los archivos adjuntos (fotos y PDF) solo como lista. Para restaurar toda la base de datos hace falta además el respaldo de la propia base,
            que se hace con la herramienta <code>db:backup</code>.
          </p>
        </div>
      </Card>
      <div className="notice">
        Estos archivos contienen datos personales de tus clientes. Guárdalos en un lugar seguro y no los compartas. El documento de identidad sale enmascarado (solo se ven los últimos 5 dígitos).
      </div>
    </div>
  );
}
