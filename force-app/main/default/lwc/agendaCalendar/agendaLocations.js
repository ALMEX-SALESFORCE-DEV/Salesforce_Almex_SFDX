import mexicoLocations from "@salesforce/resourceUrl/ALMEX_MexicoLocations";
import usLocations from "@salesforce/resourceUrl/ALMEX_USLocations";
import { normalizeAgendaSearchText } from "c/agendaUtils";

const STATE_ALIASES = {
  México: "Estado de México",
  "Distrito Federal": "Ciudad de México",
  "Coahuila de Zaragoza": "Coahuila",
  "Michoacán de Ocampo": "Michoacán",
  "Querétaro de Arteaga": "Querétaro",
  "Veracruz de Ignacio de la Llave": "Veracruz"
};
let catalogPromise;

// Mismos recursos de Registro de Mapeo; sin llamadas a proveedores externos.
export function loadAgendaLocationCatalog() {
  if (!catalogPromise) {
    catalogPromise = Promise.all([
      readCatalog(
        `${mexicoLocations}/catalogmx/data/inegi/municipios_completo.json`
      ),
      readCatalog(`${mexicoLocations}/catalogmx/data/inegi/localidades.json`),
      readCatalog(usLocations)
    ])
      .then(([municipalities, localities, us]) =>
        buildAgendaLocationCatalog(municipalities, localities, us)
      )
      .catch((error) => {
        catalogPromise = undefined;
        throw error;
      });
  }
  return catalogPromise;
}

async function readCatalog(url) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error("No fue posible cargar el catálogo de ubicaciones.");
  return response.json();
}

export function buildAgendaLocationCatalog(municipalities, localities, us) {
  const states = new Map();
  municipalities.forEach((item) => {
    if (!states.has(item.cve_entidad)) {
      const name = STATE_ALIASES[item.nom_entidad] || item.nom_entidad;
      states.set(item.cve_entidad, {
        value: name,
        label: `${name} · México`,
        searchText: `${name} ${item.nom_abr_entidad || ""} México MX`,
        cities: []
      });
    }
    const state = states.get(item.cve_entidad);
    state.cities.push({ value: item.nom_municipio, label: item.nom_municipio });
    if (item.nom_cabecera) {
      state.cities.push({ value: item.nom_cabecera, label: item.nom_cabecera });
    }
  });
  localities.forEach((item) => {
    states.get(item.cve_entidad)?.cities.push({
      value: item.nom_localidad,
      label: item.nom_localidad,
      searchText: `${item.nom_localidad} ${item.nom_municipio}`
    });
  });
  const entries = [
    ...states.values(),
    ...(us?.states || []).map((state) => ({
      value: state.name,
      label: `${state.name} · EE. UU.`,
      searchText: `${state.name} ${state.code} Estados Unidos USA EE. UU.`,
      cities: state.cities.map((city) => ({
        value: city.name,
        label: city.name,
        searchText: `${city.name} ${city.officialName || ""}`
      }))
    }))
  ];
  if (!states.size || !us?.states?.length) {
    throw new Error("El catálogo de ubicaciones está incompleto.");
  }
  return entries
    .map((state) => ({
      ...state,
      searchText: normalizeAgendaSearchText(state.searchText),
      cities: uniqueCities(state.cities)
    }))
    .sort((a, b) =>
      a.label.localeCompare(b.label, "es", { sensitivity: "base" })
    );
}

function uniqueCities(cities) {
  const unique = new Map();
  cities
    .filter((city) => city.value)
    .forEach((city) => {
      const key = normalizeAgendaSearchText(city.value);
      const previous = unique.get(key);
      unique.set(key, {
        ...city,
        searchText: normalizeAgendaSearchText(
          `${previous?.searchText || ""} ${city.searchText || city.label}`
        )
      });
    });
  return [...unique.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "es", { sensitivity: "base" })
  );
}
