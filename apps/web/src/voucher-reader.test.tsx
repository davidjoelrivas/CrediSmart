import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoucherReader } from "./components/voucher-reader";

const readImageText = vi.fn<(file: File, onProgress?: (info: { step: "loading" | "reading"; fraction: number }) => void) => Promise<string>>();
vi.mock("./lib/ocr", async (importOriginal) => ({ ...(await importOriginal<typeof import("./lib/ocr")>()), readImageText: (file: File, onProgress?: never) => readImageText(file, onProgress) }));

const photo = new File(["x"], "comprobante.png", { type: "image/png" });
const TEXT = "Comprobante de transferencia\nFecha: 05/12/2026\nMonto: L 1,500.00\nNumero de referencia: 88991234";

beforeEach(() => readImageText.mockReset());

describe("lector de comprobantes", () => {
  it("sin foto no muestra nada, y con un PDF explica que ahí se escribe a mano", () => {
    const { container, rerender } = render(<VoucherReader file={null} today="2026-12-07" onUse={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<VoucherReader file={new File(["%PDF"], "recibo.pdf", { type: "application/pdf" })} today="2026-12-07" onUse={vi.fn()} />);
    expect(screen.getByText(/solo funciona con fotos/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leer el comprobante" })).not.toBeInTheDocument();
  });

  it("no lee nada hasta que la persona lo pide, y le dice que la foto no sale de su equipo", () => {
    render(<VoucherReader file={photo} today="2026-12-07" onUse={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Leer el comprobante" })).toBeInTheDocument();
    expect(screen.getByText(/La foto no sale de tu equipo/)).toBeInTheDocument();
    expect(readImageText).not.toHaveBeenCalled();
  });

  it("sugiere lo que leyó y solo lo entrega cuando la persona toca «Usar estos datos»", async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    readImageText.mockResolvedValue(TEXT);
    render(<VoucherReader file={photo} today="2026-12-07" onUse={onUse} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));

    expect(await screen.findByText(/Revísalo: puede tener errores/)).toBeInTheDocument();
    expect(screen.getByText(/Monto: L 1,500\.00/)).toBeInTheDocument();
    expect(screen.getByText(/Referencia: 88991234/)).toBeInTheDocument();
    expect(onUse).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Usar estos datos" }));
    expect(onUse).toHaveBeenCalledWith({ amountCents: 150_000, paidOn: "2026-12-05", reference: "88991234" });
    expect(screen.queryByText(/Revísalo/)).not.toBeInTheDocument();
  });

  it("descartar no entrega nada", async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    readImageText.mockResolvedValue(TEXT);
    render(<VoucherReader file={photo} today="2026-12-07" onUse={onUse} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));
    await user.click(await screen.findByRole("button", { name: "Descartar" }));
    expect(onUse).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Leer el comprobante" })).toBeInTheDocument();
  });

  it("avisa cuando el monto de la foto no es el de la factura", async () => {
    const user = userEvent.setup();
    readImageText.mockResolvedValue(TEXT);
    render(<VoucherReader file={photo} today="2026-12-07" expectedCents={50_000} onUse={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));
    expect(await screen.findByText(/no es el de la factura/)).toBeInTheDocument();
  });

  it("si no se reconoce nada, lo dice y pide escribir los datos", async () => {
    const user = userEvent.setup();
    readImageText.mockResolvedValue("xj3 ~~ ///");
    render(<VoucherReader file={photo} today="2026-12-07" onUse={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));
    expect(await screen.findByText(/No pude leer datos claros/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar estos datos" })).not.toBeInTheDocument();
  });

  it("si el lector falla, lo dice con calma y deja intentar otra vez", async () => {
    const user = userEvent.setup();
    readImageText.mockRejectedValueOnce(new Error("sin memoria")).mockResolvedValueOnce(TEXT);
    render(<VoucherReader file={photo} today="2026-12-07" onUse={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));
    expect(await screen.findByText(/Escribe los datos tú/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Intentar de nuevo" }));
    expect(await screen.findByRole("button", { name: "Usar estos datos" })).toBeInTheDocument();
  });

  it("al cambiar de foto se olvida lo sugerido para la anterior", async () => {
    const user = userEvent.setup();
    readImageText.mockResolvedValue(TEXT);
    const { rerender } = render(<VoucherReader file={photo} today="2026-12-07" onUse={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Leer el comprobante" }));
    await screen.findByRole("button", { name: "Usar estos datos" });
    rerender(<VoucherReader file={new File(["y"], "otra.jpg", { type: "image/jpeg" })} today="2026-12-07" onUse={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Usar estos datos" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Leer el comprobante" })).toBeInTheDocument();
  });
});
