import type { AttachmentKindName, AttachmentView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { FileProblem, formatBytes, prepareFile } from "../lib/file-upload";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, useToast } from "./ui";

export const KIND_LABELS: Record<string, string> = {
  ID_FRONT: "DNI (frente)",
  ID_BACK: "DNI (reverso)",
  PROOF_OF_ADDRESS: "Comprobante de domicilio",
  OTHER: "Otro documento",
  SIGNED_CONTRACT: "Contrato firmado",
  VOUCHER: "Comprobante de pago",
};

export const fileUrl = (id: string) => `/api/v1/files/${id}`;

interface DocumentsCardProps {
  title: string;
  /** Dónde se listan los archivos y dónde se suben (rutas de la API sin el prefijo). */
  listPath: string;
  uploadPath: string;
  queryKey: readonly unknown[];
  /** Si el dueño admite varios tipos, se pregunta cuál; si no, el servidor sabe cuál es. */
  kinds?: AttachmentKindName[];
  canUpload: boolean;
  canRemove: boolean;
  emptyTitle: string;
  emptyHint: string;
}

/** Archivos adjuntos de un cliente o de un préstamo: ver, subir y quitar. */
export function DocumentsCard({ title, listPath, uploadPath, queryKey, kinds, canUpload, canRemove, emptyTitle, emptyHint }: DocumentsCardProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<AttachmentKindName>(kinds?.[0] ?? "OTHER");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const documents = useQuery({
    queryKey,
    queryFn: () => api<{ documents: AttachmentView[] }>(listPath),
    select: (data) => data.documents,
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const prepared = await prepareFile(file);
      return api(uploadPath, { method: "POST", body: kinds ? { kind, ...prepared } : prepared, timeoutMs: 60_000 });
    },
    onSuccess: () => {
      setProblem(null);
      void queryClient.invalidateQueries({ queryKey });
      toast("Archivo guardado.");
    },
    onError: (error) => setProblem(error instanceof FileProblem ? error.message : null),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/files/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey });
      toast("Archivo quitado.");
    },
  });

  function choose(files: FileList | null) {
    const file = files?.[0];
    if (file) {
      setProblem(null);
      upload.mutate(file);
    }
    if (input.current) {
      input.current.value = "";
    }
  }

  return (
    <Card title={title}>
      {canUpload ? (
        <div className="row" style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 12 }}>
          {kinds && kinds.length > 1 ? (
            <Field label="Tipo de documento">
              {(props) => (
                <select {...props} value={kind} onChange={(event) => setKind(event.target.value as AttachmentKindName)}>
                  {kinds.map((value) => (
                    <option key={value} value={value}>
                      {KIND_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf" hidden aria-label="Elegir archivo" onChange={(event) => choose(event.target.files)} />
          <Button variant="secondary" small loading={upload.isPending} onClick={() => input.current?.click()}>
            Subir archivo
          </Button>
          <span className="muted small">Foto o PDF, hasta 2 MB (las fotos se reducen solas).</span>
        </div>
      ) : null}
      {problem ? <div className="notice danger">{problem}</div> : null}
      {upload.isError && !problem ? <ErrorNotice error={upload.error} /> : null}
      {remove.isError ? <ErrorNotice error={remove.error} /> : null}
      {documents.isPending ? (
        <Loading />
      ) : documents.isError ? (
        <ErrorNotice error={documents.error} />
      ) : documents.data.length === 0 ? (
        <EmptyState title={emptyTitle}>{emptyHint}</EmptyState>
      ) : (
        <div className="table-wrap compact">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>Subido</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {documents.data.map((document) => (
                <tr key={document.id}>
                  <td>
                    <Badge tone="info">{KIND_LABELS[document.kind]}</Badge>{" "}
                    <a href={fileUrl(document.id)} target="_blank" rel="noreferrer">
                      {document.filename}
                    </a>
                    <span className="muted small"> · {formatBytes(document.sizeBytes)}</span>
                  </td>
                  <td>{formatDate(document.uploadedOn)}</td>
                  <td>
                    {canRemove ? (
                      confirming === document.id ? (
                        <span className="row" style={{ gap: 6 }}>
                          <Button variant="secondary" small loading={remove.isPending} onClick={() => remove.mutate(document.id)}>
                            Sí, quitar
                          </Button>
                          <Button variant="secondary" small onClick={() => setConfirming(null)}>
                            No
                          </Button>
                        </span>
                      ) : (
                        <Button variant="secondary" small onClick={() => setConfirming(document.id)}>
                          Quitar
                        </Button>
                      )
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
