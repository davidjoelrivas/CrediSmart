import type { BrandingView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { prepareFile } from "../lib/file-upload";
import { Button, Card, ErrorNotice, Field, Loading, useToast } from "./ui";

const DEFAULT_COLOR = "#12355b";

/** El dueño sube el logo de su negocio y elige su color: salen en su entrada para clientes y en lo que imprime. */
export function BrandingCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const brand = useQuery({ queryKey: ["branding"], queryFn: () => api<{ branding: BrandingView }>("/branding"), select: (data) => data.branding });
  const [color, setColor] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const saved = (data: { branding: BrandingView }) => {
    queryClient.setQueryData(["branding"], data);
    setColor(null);
    setVersion((value) => value + 1);
  };
  const saveColor = useMutation({
    mutationFn: (value: string | null) => api<{ branding: BrandingView }>("/branding/color", { method: "PUT", body: { color: value } }),
    onSuccess: (data) => {
      saved(data);
      toast(data.branding.color ? "Color guardado." : "Vuelves a los colores de CrediSmart.");
    },
  });
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const prepared = await prepareFile(file);
      return api<{ branding: BrandingView }>("/branding/logo", { method: "PUT", body: prepared, timeoutMs: 30_000 });
    },
    onSuccess: (data) => {
      saved(data);
      toast("Logo guardado.");
    },
  });
  const removeLogo = useMutation({
    mutationFn: () => api<{ branding: BrandingView }>("/branding/logo", { method: "DELETE" }),
    onSuccess: (data) => {
      saved(data);
      toast("Logo quitado.");
    },
  });

  if (brand.isPending) return <Loading />;
  if (brand.isError) return <ErrorNotice error={brand.error} />;
  const current = brand.data;
  const shown = color ?? current.color ?? DEFAULT_COLOR;
  const problem = saveColor.error ?? uploadLogo.error ?? removeLogo.error;

  return (
    <Card title="Marca de tu negocio">
      <p className="muted small">
        Tu logo y tu color salen en la página que ven tus clientes (<code>/l/tu-direccion</code>), en su inicio de sesión y en los recibos, el contrato y la constancia que imprimes. Sin ellos, se ven los colores de CrediSmart.
      </p>
      {problem ? <ErrorNotice error={problem} /> : null}
      <div className="form-grid">
        <Field label="Color de tu negocio" hint="Elige uno oscuro: sobre él va texto blanco.">
          {(props) => (
            <span className="row" style={{ alignItems: "center" }}>
              <input {...props} type="color" value={shown} onChange={(event) => setColor(event.target.value)} style={{ width: 56, height: 40, padding: 2 }} />
              <code>{shown}</code>
            </span>
          )}
        </Field>
        <div className="row" style={{ alignItems: "end" }}>
          <Button type="button" variant="secondary" loading={saveColor.isPending} disabled={color === null} onClick={() => saveColor.mutate(color)}>
            Guardar color
          </Button>
          {current.color ? (
            <Button type="button" variant="secondary" loading={saveColor.isPending} onClick={() => saveColor.mutate(null)}>
              Usar el de CrediSmart
            </Button>
          ) : null}
        </div>
        <Field label="Logo (PNG o JPG, hasta 256 KB)" hint="Con 400 píxeles de ancho se ve bien en todo.">
          {(props) => (
            <input
              {...props}
              type="file"
              accept="image/png,image/jpeg"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) uploadLogo.mutate(file);
                event.target.value = "";
              }}
            />
          )}
        </Field>
        {current.hasLogo ? (
          <div className="row" style={{ alignItems: "center" }}>
            <img src={`/api/v1/branding/logo?v=${version}`} alt="El logo de tu negocio" style={{ maxHeight: 56, maxWidth: 200, objectFit: "contain" }} />
            <Button type="button" variant="secondary" small loading={removeLogo.isPending} onClick={() => removeLogo.mutate()}>
              Quitar el logo
            </Button>
          </div>
        ) : null}
      </div>
      <div style={{ marginTop: 12, padding: "0.75rem 1rem", borderRadius: 8, background: shown, color: "#fff" }} aria-label="Así se verá tu color con texto blanco">
        <strong>Así se verá</strong> · texto blanco sobre el color de tu negocio
      </div>
    </Card>
  );
}
