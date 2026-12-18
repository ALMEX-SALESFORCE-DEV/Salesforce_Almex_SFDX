/* eslint-disable @lwc/lwc/no-async-operation -- Sincronizar render y promesas de LWC. */
import { createElement } from "lwc";
import AgendaCalendar from "c/agendaCalendar";
jest.mock("@salesforce/user/Id", () => ({ default: "005test" }), { virtual: true });
import getCurrentUser from "@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser";
import { getAgendaActivities, createAgendaActivity, searchAssignedProspects } from "c/agendaServices";
import { loadAgendaLocationCatalog } from "../agendaLocations";

jest.mock(
  "@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser",
  () => ({ default: jest.fn() }),
  { virtual: true }
);
jest.mock("c/agendaServices", () => ({
  getAgendaActivities: jest.fn(),
  createAgendaActivity: jest.fn(),
  searchAssignedProspects: jest.fn().mockResolvedValue([])
}));
jest.mock("../agendaLocations", () => ({
  loadAgendaLocationCatalog: jest.fn()
}));
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const catalog = [
  {
    value: "Jalisco",
    label: "Jalisco · México",
    searchText: "jalisco mexico",
    cities: [
      { value: "Guadalajara", label: "Guadalajara", searchText: "guadalajara" }
    ]
  },
  {
    value: "Texas",
    label: "Texas · EE. UU.",
    searchText: "texas tx estados unidos",
    cities: [
      { value: "Dallas", label: "Dallas", searchText: "dallas" },
      { value: "Houston", label: "Houston", searchText: "houston" }
    ]
  }
];

async function open() {
  const el = createElement("c-agenda-calendar", { is: AgendaCalendar });
  document.body.appendChild(el);
  await flush();
  el.shadowRoot.querySelector('[data-section="activities"]').click();
  await flush();
  el.shadowRoot.querySelector(".new-activity-button").click();
  await flush();
  const allDay = el.shadowRoot.querySelector('[name="allDay"]');
  allDay.checked = true;
  allDay.dispatchEvent(new CustomEvent('change'));
  el.shadowRoot.querySelector('[data-type="prospect"]').click();
  await flush();
  return el;
}
function input(el, field, value) {
  const control = el.shadowRoot.querySelector(`[data-location="${field}"]`);
  control.value = value;
  control.dispatchEvent(new CustomEvent("input"));
  return control;
}
async function select(el, field, value) {
  const control = el.shadowRoot.querySelector(`[data-location="${field}"]`);
  control.dispatchEvent(new FocusEvent("focus"));
  await flush();
  const option = [...el.shadowRoot.querySelectorAll(".location-option")].find(
    (item) => item.dataset.value === value
  );
  option.click();
  await flush();
}
async function submit(el) {
  for (const [selector, value] of [
    ['[name="title"]', "Visita comercial"],
    ['[data-element="activity-type"]', "Visita"]
  ]) {
    const control = el.shadowRoot.querySelector(selector);
    control.value = value;
    control.dispatchEvent(new CustomEvent("change"));
  }
  const name = el.shadowRoot.querySelector(".prospect-picker input");
  name.value = "Prospecto de prueba";
  name.dispatchEvent(new CustomEvent("input"));
  await flush();
  el.shadowRoot
    .querySelector(".activity-form")
    .dispatchEvent(new CustomEvent("submit", { cancelable: true }));
  await flush();
}

describe("Ubicación obligatoria del prospecto", () => {
  beforeEach(() => {
    getCurrentUser.mockResolvedValue({
      Id: "005test",
      Name: "Ejecutivo Prueba"
    });
    getAgendaActivities.mockResolvedValue([]);
    createAgendaActivity.mockResolvedValue("nueva");
    searchAssignedProspects.mockResolvedValue([]);
    loadAgendaLocationCatalog.mockResolvedValue(catalog);
    global.FullCalendar = {
      Calendar: jest.fn().mockImplementation(() => ({
        render: jest.fn(),
        destroy: jest.fn(),
        getDate: () => new Date(),
        removeAllEvents: jest.fn(),
        addEventSource: jest.fn(),
        updateSize: jest.fn()
      }))
    };
  });
  afterEach(() => {
    document.body.replaceChildren();
    jest.resetAllMocks();
    delete global.FullCalendar;
  });

  const historicalProspect = {
    key: 'manual-history-texas', leadId: null, name: 'CELULOSA Y CORRUGADOS DE SONORA',
    isHistorical: true, state: 'Texas', city: 'Houston'
  };

  async function searchHistorical(el, suggestion = historicalProspect) {
    searchAssignedProspects.mockResolvedValue([suggestion]);
    const search = el.shadowRoot.querySelector('.prospect-picker input');
    search.value = 'CELULOSA';
    search.dispatchEvent(new CustomEvent('input'));
    await new Promise(resolve => setTimeout(resolve, 310));
    await flush();
    el.shadowRoot.querySelector(`[data-prospect-id="${suggestion.key}"]`).click();
    await flush();
  }

  async function saveWithoutChangingProspect(el) {
    for (const [name, value] of [['title', 'Nueva visita al mismo prospecto'], ['activity', 'Visita']]) {
      const field = el.shadowRoot.querySelector(`.activity-form [name="${name}"]`);
      field.value = value;
      field.dispatchEvent(new CustomEvent('change'));
    }
    await flush();
    el.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
  }

  it('reutiliza la captura histórica y su ubicación sin enviar una clave manual como Id de Lead', async () => {
    const el = await open();
    await searchHistorical(el);
    expect(el.shadowRoot.querySelector('.prospect-picker input').value).toBe(historicalProspect.name);
    expect(el.shadowRoot.querySelector('[data-location="state"]').value).toBe('Texas');
    expect(el.shadowRoot.querySelector('[data-location="city"]').value).toBe('Houston');
    await saveWithoutChangingProspect(el);
    expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
      manualProspectName: historicalProspect.name, prospectId: '', state: 'Texas', city: 'Houston'
    }));
  });

  it('sigue utilizando el Id real al seleccionar un Lead de Salesforce', async () => {
    const el = await open();
    await select(el, 'state', 'Texas');
    await select(el, 'city', 'Dallas');
    await searchHistorical(el, {
      key: '00Qlead', leadId: '00Qlead', name: 'Prospecto registrado', company: 'Empresa registrada', isHistorical: false
    });
    await saveWithoutChangingProspect(el);
    expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
      prospectId: '00Qlead', manualProspectName: null, state: 'Texas', city: 'Dallas'
    }));
  });

  it('espera el catálogo en vuelo antes de recuperar la ubicación del historial', async () => {
    let resolveCatalog;
    loadAgendaLocationCatalog.mockReturnValueOnce(new Promise(resolve => { resolveCatalog = resolve; }));
    const el = await open();
    await searchHistorical(el);
    expect(el.shadowRoot.querySelector('[data-location="state"]').disabled).toBe(true);
    resolveCatalog(catalog);
    await flush();
    expect(el.shadowRoot.querySelector('[data-location="state"]').value).toBe('Texas');
    expect(el.shadowRoot.querySelector('[data-location="city"]').value).toBe('Houston');
    expect(loadAgendaLocationCatalog).toHaveBeenCalledTimes(1);
  });

  it('no recupera la ubicación anterior si se cambió el nombre mientras cargaba el catálogo', async () => {
    let resolveCatalog;
    loadAgendaLocationCatalog.mockReturnValueOnce(new Promise(resolve => { resolveCatalog = resolve; }));
    const el = await open();
    await searchHistorical(el);
    const search = el.shadowRoot.querySelector('.prospect-picker input');
    search.value = 'Otro prospecto';
    search.dispatchEvent(new CustomEvent('input'));
    resolveCatalog(catalog);
    await flush();
    expect(el.shadowRoot.querySelector('[data-location="state"]').value).toBe('');
    expect(el.shadowRoot.querySelector('[data-location="city"]').value).toBe('');
    expect(search.value).toBe('Otro prospecto');
  });

  it("exige estado y ciudad, deshabilita la ciudad sin estado y desactiva el autocomplete del navegador", async () => {
    const el = await open();
    const state = el.shadowRoot.querySelector('[data-location="state"]');
    const city = el.shadowRoot.querySelector('[data-location="city"]');
    expect(state.required).toBe(true);
    expect(city.required).toBe(true);
    expect(city.disabled).toBe(true);
    expect(state.autocomplete).toBe("off");
    expect(city.autocomplete).toBe("off");
    await submit(el);
    expect(createAgendaActivity).not.toHaveBeenCalled();
  });

  it("filtra por TX, permite elegir Houston y guarda los nombres del catálogo", async () => {
    const el = await open();
    input(el, "state", "TX");
    await flush();
    expect(el.shadowRoot.querySelectorAll(".location-option")).toHaveLength(1);
    await select(el, "state", "Texas");
    input(el, "city", "hou");
    await flush();
    expect(el.shadowRoot.querySelector(".location-option").textContent).toBe(
      "Houston"
    );
    await select(el, "city", "Houston");
    await submit(el);
    expect(createAgendaActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        state: "Texas",
        city: "Houston",
        manualProspectName: "Prospecto de prueba"
      })
    );
  });

  it("cambiar el estado borra la ciudad anterior y no admite texto fuera del catálogo", async () => {
    const el = await open();
    await select(el, "state", "Texas");
    await select(el, "city", "Dallas");
    input(el, "state", "Jalisco");
    await flush();
    expect(el.shadowRoot.querySelector('[data-location="city"]').value).toBe(
      ""
    );
    expect(el.shadowRoot.querySelector('[data-location="city"]').disabled).toBe(
      true
    );
    await select(el, "state", "Jalisco");
    input(el, "city", "Ciudad inventada");
    await flush();
    await submit(el);
    expect(createAgendaActivity).not.toHaveBeenCalled();
  });

  it("permite seleccionar con teclado y Escape solo cierra el listado", async () => {
    const el = await open();
    const state = input(el, "state", "Texas");
    await flush();
    state.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true })
    );
    await flush();
    state.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", cancelable: true })
    );
    await flush();
    expect(state.value).toBe("Texas");
    const city = el.shadowRoot.querySelector('[data-location="city"]');
    city.dispatchEvent(new FocusEvent("focus"));
    await flush();
    city.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await flush();
    expect(el.shadowRoot.querySelector(".location-results")).toBeNull();
    expect(el.shadowRoot.querySelector(".activity-form")).not.toBeNull();
    city.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", cancelable: true })
    );
    await flush();
    city.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", cancelable: true })
    );
    await flush();
    expect(city.value).toBe("Houston");
  });

  it("muestra un fallo de carga y permite reintentar sin habilitar captura libre", async () => {
    loadAgendaLocationCatalog.mockRejectedValueOnce(new Error("No disponible"));
    const el = await open();
    expect(el.shadowRoot.querySelector(".location-error")).not.toBeNull();
    el.shadowRoot.querySelector(".location-error button").click();
    await flush();
    expect(el.shadowRoot.querySelector(".location-error")).toBeNull();
    expect(loadAgendaLocationCatalog).toHaveBeenCalledTimes(2);
  });
});
