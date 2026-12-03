import { LightningElement } from "lwc";
import { NavigationMixin } from "lightning/navigation";
import getDirectorio from "@salesforce/apex/ALMEX_ControlInternoController.getDirectorio";
import getConjuntos from "@salesforce/apex/ALMEX_ControlInternoController.getConjuntos";
import getPermisosObjeto from "@salesforce/apex/ALMEX_ControlInternoController.getPermisosObjeto";
import {
  arbolManager,
  sinManager,
  arbolRoles,
  agruparPorPerfil,
  decorar
} from "./jerarquia";

const lista = (valores) => (valores || []).join(", ") || "Ninguno";
const marca = (valor) => (valor ? "✔" : "·");
const sangria = (nivel) => `margin-left: ${nivel * 1.5}rem`;
const normalizar = (texto) =>
  (texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const preparar = (u) => ({
  ...u,
  role: u.role || "Sin rol",
  managerName: u.managerName || "—",
  listaPermisos: lista(u.permissionSets),
  listaGrupos: lista(u.groups)
});

export default class ControlInterno extends NavigationMixin(LightningElement) {
  cargando = true;
  error;
  personas = [];
  rolesOrg = [];
  todos = false;
  busqueda = "";
  conjuntos;
  conjuntoId;
  objetos = [];

  connectedCallback() {
    this.cargar();
  }

  async cargar() {
    this.cargando = true;
    this.error = undefined;
    this.conjuntos = undefined;
    this.conjuntoId = undefined;
    this.objetos = [];
    try {
      const datos = await getDirectorio();
      this.personas = datos.users.map(preparar);
      this.rolesOrg = datos.roles;
    } catch (e) {
      this.personas = [];
      this.error = e?.body?.message || "No se pudo cargar la información.";
    } finally {
      this.cargando = false;
    }
  }

  async cargarConjuntos() {
    if (this.conjuntos) {
      return;
    }
    try {
      this.conjuntos = await getConjuntos();
    } catch (e) {
      this.error = e?.body?.message || "No se pudieron cargar permisos.";
    }
  }

  async elegirConjunto(event) {
    const id = event.detail.value;
    this.conjuntoId = id;
    this.objetos = [];
    try {
      const filas = await getPermisosObjeto({ conjuntoId: id });
      // Ignora respuestas de una selección anterior
      if (this.conjuntoId !== id) {
        return;
      }
      this.objetos = filas.map((o) => ({
        objectName: o.objectName,
        ver: marca(o.canRead),
        crear: marca(o.canCreate),
        editar: marca(o.canEdit),
        borrar: marca(o.canDelete),
        verTodo: marca(o.viewAll),
        modificarTodo: marca(o.modifyAll)
      }));
    } catch (e) {
      this.error = e?.body?.message || "No se pudieron cargar permisos.";
    }
  }

  exportarPdf(event) {
    this[NavigationMixin.Navigate]({
      type: "standard__webPage",
      attributes: {
        url: `/apex/ALMEX_ControlInternoPdf?seccion=${event.detail.value}`
      }
    });
  }

  cambiarTodos(event) {
    this.todos = event.target.checked;
  }

  buscarUsuario(event) {
    this.busqueda = event.target.value;
  }

  get listo() {
    return !this.cargando && this.personas.length > 0;
  }

  get resumen() {
    const total = (estado) =>
      this.personas.filter((u) => u.status === estado).length;
    return `${total("activo")} activos, ${total("congelado")} congelados, ${total("inactivo")} inactivos.`;
  }

  get equipos() {
    return arbolManager(this.personas, this.todos).map((eq) => ({
      ...eq,
      filas: eq.filas.map((f) => ({ ...f, sangria: sangria(f.nivel) }))
    }));
  }

  get sueltos() {
    return sinManager(this.personas, this.todos);
  }

  get roles() {
    return arbolRoles(this.rolesOrg, this.personas, this.todos).map((r) => ({
      ...r,
      sangria: sangria(r.nivel)
    }));
  }

  get perfiles() {
    return agruparPorPerfil(this.personas, this.todos).map((g) => ({
      ...g,
      listaComunes: lista(g.comunes)
    }));
  }

  get usuarios() {
    const texto = normalizar(this.busqueda);
    return this.personas
      .map(decorar)
      .filter((u) =>
        normalizar(
          [
            u.name,
            u.estado,
            u.role,
            u.profile,
            u.listaPermisos,
            u.listaGrupos
          ].join(" ")
        ).includes(texto)
      );
  }

  get opciones() {
    return (this.conjuntos || []).map((c) => ({
      value: c.id,
      label: `${c.kind}: ${c.name} (${c.userCount})`
    }));
  }

  get conjunto() {
    const c = (this.conjuntos || []).find((x) => x.id === this.conjuntoId);
    return c && { ...c, globales: lista(c.globalPermissions) };
  }
}
