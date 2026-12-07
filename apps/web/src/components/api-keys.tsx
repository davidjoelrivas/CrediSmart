import type { ApiKeyView, CreatedApiKeyView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

const MAX_ACTIVE = 5;

/** La clave recién creada: se ve completa una sola vez; con un ejemplo listo para probarla. */
function SecretReveal({ created, onDone }: { created: CreatedApiKeyView; onDone: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const example = `curl -H "Authorization: Bearer ${created.secret}" ${window.location.origin}/api/v1/integration/summary`;
  const copy = (text: string, done: string) => navigator.clipboard.writeText(text).then(() => toast(done), () => toast("No se pudo copiar.", "danger"));
  return (
    <div className="stack">
      <div className="notice warn">
        <strong>Guarda esta clave ahora.</strong> Es la única vez que se muestra completa: no la guardamos y nadie, ni nosotros, puede volver a verla. Si la pierdes, revócala y crea otra.
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Clave para «{created.apiKey.name}»
      </p>
      <code className="secret-box" data-testid="api-key-secret">
        {created.secret}
      </code>
      <div className="row">
        <Button variant="secondary" onClick={() => void copy(created.secret, "Clave copiada.")}>
          Copiar la clave
        </Button>
        <Button variant="secondary" onClick={() => void copy(example, "Ejemplo copiado.")}>
          Copiar un ejemplo para probarla
        </Button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> Ya guardé la clave en un lugar seguro
      </label>
      <div className="modal-actions">
        <Button disabled={!saved} onClick={onDone}>
          Listo
        </Button>
      </div>
    </div>
  );
}

function CreateKeyModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api<CreatedApiKeyView>("/api-keys", { method: "POST", body: { name } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["api-keys"] }),
  });
  return (
    <Modal title={create.data ? "Tu clave de API" : "Nueva clave de API"} onClose={create.data ? () => undefined : onClose}>
      {create.data ? (
        <SecretReveal created={create.data} onDone={onClose} />
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          {create.isError ? <ErrorNotice error={create.error} /> : null}
          <p className="muted small" style={{ margin: 0 }}>
            La clave solo permite <strong>leer</strong> los datos de tu negocio (préstamos, clientes sin teléfono ni dirección, resumen y contabilidad). No puede cambiar nada.
          </p>
          <Field label="¿Para qué sistema es?" hint="Por ejemplo: Contabilidad, Hoja de cobros.">
            {(props) => <input {...props} value={name} maxLength={60} required minLength={2} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <div className="modal-actions">
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={create.isPending}>
              Crear clave
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function RevokeKeyModal({ apiKey, onClose }: { apiKey: ApiKeyView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const revoke = useMutation({
    mutationFn: () => api<{ apiKey: ApiKeyView }>(`/api-keys/${apiKey.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast("Clave revocada: ya no sirve.");
      onClose();
    },
  });
  return (
    <Modal title="Revocar clave" onClose={onClose}>
      <div className="stack">
        {revoke.isError ? <ErrorNotice error={revoke.error} /> : null}
        <p style={{ margin: 0 }}>
          El sistema que use «{apiKey.name}» dejará de poder leer tus datos <strong>al instante</strong>. No se puede deshacer: para volver a conectarlo tendrás que crear otra clave.
        </p>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate()}>
            Revocar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** El dueño conecta otros sistemas (contabilidad, hojas de cálculo) con claves de solo lectura. */
export function ApiKeysCard() {
  const keys = useQuery({ queryKey: ["api-keys"], queryFn: () => api<{ apiKeys: ApiKeyView[] }>("/api-keys"), select: (data) => data.apiKeys });
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyView | null>(null);
  const active = (keys.data ?? []).filter((key) => !key.revokedOn).length;

  return (
    <Card
      title="Conexión con otros sistemas"
      action={
        <Button variant="secondary" small disabled={!keys.data || active >= MAX_ACTIVE} onClick={() => setCreating(true)}>
          Crear clave
        </Button>
      }
    >
      <p className="muted small">
        Una clave de API deja que otro programa (tu contabilidad, una hoja de cálculo) <strong>lea</strong> los datos de tu negocio. Es de solo lectura, no muestra teléfonos ni direcciones de tus clientes y el DNI sale enmascarado. Las instrucciones y las rutas están en la{" "}
        <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
          documentación de la API
        </a>{" "}
        (sección «Integración»). Puedes tener hasta {MAX_ACTIVE} claves activas.
      </p>
      {keys.isPending ? (
        <Loading />
      ) : keys.isError ? (
        <ErrorNotice error={keys.error} />
      ) : keys.data.length === 0 ? (
        <EmptyState title="Todavía no hay claves">Crea una cuando quieras conectar otro sistema.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sistema</th>
                <th>Clave</th>
                <th>Creada</th>
                <th>Último uso</th>
                <th>Estado</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.data.map((key) => (
                <tr key={key.id}>
                  <td>{key.name}</td>
                  <td>
                    <code>{key.prefix}…</code>
                  </td>
                  <td>{formatDate(key.createdOn)}</td>
                  <td>{key.lastUsedOn ? formatDate(key.lastUsedOn) : "Nunca"}</td>
                  <td>{key.revokedOn ? <Badge tone="warn">Revocada el {formatDate(key.revokedOn)}</Badge> : <Badge tone="ok">Activa</Badge>}</td>
                  <td>
                    {key.revokedOn ? null : (
                      <Button variant="secondary" small onClick={() => setRevoking(key)}>
                        Revocar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating ? <CreateKeyModal onClose={() => setCreating(false)} /> : null}
      {revoking ? <RevokeKeyModal apiKey={revoking} onClose={() => setRevoking(null)} /> : null}
    </Card>
  );
}
