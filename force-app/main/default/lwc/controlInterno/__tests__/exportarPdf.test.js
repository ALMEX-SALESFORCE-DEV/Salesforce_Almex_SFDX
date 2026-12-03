import { createElement } from "lwc";
import ControlInterno from "c/controlInterno";
import getDirectorio from "@salesforce/apex/ALMEX_ControlInternoController.getDirectorio";

const mockNavegar = jest.fn();
jest.mock(
  "lightning/navigation",
  () => {
    const Navigate = Symbol("Navigate");
    const NavigationMixin = (Base) =>
      class extends Base {
        [Navigate](referencia) {
          mockNavegar(referencia);
        }
      };
    NavigationMixin.Navigate = Navigate;
    return { NavigationMixin };
  },
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ALMEX_ControlInternoController.getDirectorio",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ALMEX_ControlInternoController.getConjuntos",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock(
  "@salesforce/apex/ALMEX_ControlInternoController.getPermisosObjeto",
  () => ({ default: jest.fn() }),
  { virtual: true }
);

describe("exportar PDF", () => {
  it("abre la página PDF de la sección elegida", async () => {
    getDirectorio.mockResolvedValue({
      users: [{ id: "1", name: "Ana", status: "activo", profile: "P" }],
      roles: []
    });
    const el = createElement("c-control-interno", { is: ControlInterno });
    document.body.appendChild(el);
    // Espera a que termine la carga y se vuelva a pintar
    await new Promise((r) => setTimeout(r, 0));
    el.shadowRoot
      .querySelector("lightning-button-menu")
      .dispatchEvent(
        new CustomEvent("select", { detail: { value: "objetos" } })
      );
    expect(mockNavegar).toHaveBeenCalledWith({
      type: "standard__webPage",
      attributes: {
        url: "/apex/ALMEX_ControlInternoPdf?seccion=objetos"
      }
    });
  });
});
