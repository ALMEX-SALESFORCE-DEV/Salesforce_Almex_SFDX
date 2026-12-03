import { createElement } from "lwc";
import ControlInterno from "c/controlInterno";
import getDirectorio from "@salesforce/apex/ALMEX_ControlInternoController.getDirectorio";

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

const esperar = () => new Promise((r) => setTimeout(r, 0));
const montar = () => {
  const el = createElement("c-control-interno", { is: ControlInterno });
  document.body.appendChild(el);
  return el;
};

describe("c-control-interno", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    jest.clearAllMocks();
  });

  it("muestra el resumen y las pestañas con datos", async () => {
    getDirectorio.mockResolvedValue({
      users: [{ id: "1", name: "Ana", status: "activo", profile: "P" }],
      roles: []
    });
    const el = montar();
    await esperar();
    expect(el.shadowRoot.textContent).toContain("1 activos");
    expect(el.shadowRoot.querySelector("lightning-tabset")).not.toBeNull();
  });

  it("muestra el error de acceso y no muestra datos", async () => {
    getDirectorio.mockRejectedValue({
      body: { message: "No tienes acceso a Control Interno." }
    });
    const el = montar();
    await esperar();
    expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe(
      "No tienes acceso a Control Interno."
    );
    expect(el.shadowRoot.querySelector("lightning-tabset")).toBeNull();
  });
});
