import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Modal } from "./components/ui";

describe("ventanas (modal)", () => {
  it("se dibujan en <body>, fuera de la barra desde donde se abren, para quedar siempre centradas en la pantalla", () => {
    // La barra superior tiene desenfoque de fondo (backdrop-filter): cualquier elemento «fixed» dentro de ella queda encerrado en esa barra.
    const { container } = render(
      <header className="topbar">
        <Modal title="Mi correo" onClose={vi.fn()}>
          <p>contenido</p>
        </Modal>
      </header>,
    );

    const dialog = screen.getByRole("dialog", { name: "Mi correo" });
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.closest(".modal-backdrop")?.parentElement).toBe(document.body);
  });
});
