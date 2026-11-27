import { buildAgendaLocationCatalog } from "../agendaLocations";

const municipalities = [
  {
    cve_entidad: "14",
    nom_entidad: "Jalisco",
    nom_abr_entidad: "Jal.",
    nom_municipio: "Guadalajara",
    nom_cabecera: "Guadalajara"
  },
  {
    cve_entidad: "15",
    nom_entidad: "México",
    nom_municipio: "Toluca",
    nom_cabecera: "Toluca de Lerdo"
  }
];
const localities = [
  {
    cve_entidad: "14",
    nom_localidad: "Guadalajara",
    nom_municipio: "Guadalajara"
  },
  { cve_entidad: "14", nom_localidad: "San José", nom_municipio: "Guadalajara" }
];
const us = {
  states: [
    {
      name: "Texas",
      code: "TX",
      cities: [
        { name: "Houston", officialName: "Houston city" },
        { name: "Dallas" }
      ]
    }
  ]
};

describe("Catálogos compartidos de México y EE. UU.", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.resetModules();
  });

  it("reutiliza municipios, localidades y ciudades estadounidenses sin duplicar nombres", () => {
    const states = buildAgendaLocationCatalog(municipalities, localities, us);
    expect(states.map((state) => state.value)).toEqual([
      "Estado de México",
      "Jalisco",
      "Texas"
    ]);
    expect(states[1].cities.map((city) => city.value)).toEqual([
      "Guadalajara",
      "San José"
    ]);
    expect(states[2].searchText).toContain("tx");
    expect(states[2].label).toContain("EE. UU.");
    expect(states[2].cities.map((city) => city.value)).toEqual([
      "Dallas",
      "Houston"
    ]);
  });

  it("no acepta un catálogo incompleto", () => {
    expect(() => buildAgendaLocationCatalog([], [], us)).toThrow("incompleto");
    expect(() =>
      buildAgendaLocationCatalog(municipalities, localities, {})
    ).toThrow("incompleto");
  });

  it("comparte una sola descarga entre formularios y permite reintentar un fallo", async () => {
    jest.resetModules();
    const { loadAgendaLocationCatalog } = require("../agendaLocations");
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => localities })
      .mockResolvedValueOnce({ ok: true, json: async () => us });
    await expect(loadAgendaLocationCatalog()).rejects.toThrow("catálogo");
    for (const data of [municipalities, localities, us]) {
      global.fetch.mockResolvedValueOnce({ ok: true, json: async () => data });
    }
    const first = loadAgendaLocationCatalog();
    expect(loadAgendaLocationCatalog()).toBe(first);
    expect(await first).toHaveLength(3);
    expect(global.fetch).toHaveBeenCalledTimes(6);
    expect(await loadAgendaLocationCatalog()).toHaveLength(3);
    expect(global.fetch).toHaveBeenCalledTimes(6);
  });
});
