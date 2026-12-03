export const ICONOS = { activo: "✅", congelado: "🧊", inactivo: "⛔" };
export const ETIQUETAS = {
  activo: "Activo",
  congelado: "Congelado",
  inactivo: "Inactivo"
};

const porNombre = (a, b) => a.name.localeCompare(b.name, "es");
const visibles = (usuarios, todos) =>
  todos ? usuarios : usuarios.filter((u) => u.status === "activo");

export function decorar(u) {
  return {
    ...u,
    icono: ICONOS[u.status],
    estado: ETIQUETAS[u.status],
    clase: u.status === "activo" ? "persona" : "persona oculta"
  };
}

// Relaciona a cada usuario visible con su primer jefe visible
function relacionar(usuarios, todos) {
  const porId = new Map(usuarios.map((u) => [u.id, u]));
  const lista = visibles(usuarios, todos);
  const ids = new Set(lista.map((u) => u.id));
  const hijos = new Map();
  const raices = [];
  const notas = new Map();
  lista.forEach((u) => {
    let jefe = u.managerId;
    const vistos = new Set([u.id]);
    while (porId.has(jefe) && !ids.has(jefe) && !vistos.has(jefe)) {
      vistos.add(jefe);
      jefe = porId.get(jefe).managerId;
    }
    const directo = porId.get(u.managerId);
    if (directo && !ids.has(directo.id)) {
      notas.set(u.id, `Reporta a ${ICONOS[directo.status]} ${directo.name}`);
    }
    if (ids.has(jefe) && jefe !== u.id) {
      hijos.set(jefe, [...(hijos.get(jefe) || []), u]);
    } else {
      raices.push(u);
    }
  });
  return { hijos, raices, notas };
}

export function arbolManager(usuarios, todos) {
  const { hijos, raices, notas } = relacionar(usuarios, todos);
  return raices
    .filter((r) => hijos.has(r.id))
    .map((raiz) => {
      const filas = [];
      const vistos = new Set();
      const recorrer = (u, nivel) => {
        if (vistos.has(u.id)) {
          return;
        }
        vistos.add(u.id);
        filas.push({
          ...decorar(u),
          nivel,
          nota: notas.get(u.id) || ""
        });
        [...(hijos.get(u.id) || [])]
          .sort(porNombre)
          .forEach((h) => recorrer(h, nivel + 1));
      };
      recorrer(raiz, 0);
      return {
        id: raiz.id,
        titulo: `Equipo de ${raiz.name}`,
        aCargo: filas.length - 1,
        filas
      };
    })
    .sort((a, b) => b.aCargo - a.aCargo);
}

export function sinManager(usuarios, todos) {
  const { hijos, raices, notas } = relacionar(usuarios, todos);
  return raices
    .filter((r) => !hijos.has(r.id))
    .sort(porNombre)
    .map((u) => ({ ...decorar(u), nota: notas.get(u.id) || "" }));
}

export function arbolRoles(roles, usuarios, todos) {
  const ids = new Set(roles.map((r) => r.id));
  const lista = visibles(usuarios, todos);
  const filas = [];
  const recorrer = (padre, nivel) => {
    roles
      .filter((r) => (padre ? r.parentId === padre : !ids.has(r.parentId)))
      .sort(porNombre)
      .forEach((r) => {
        filas.push({
          ...r,
          nivel,
          usuarios: lista
            .filter((u) => u.roleId === r.id)
            .sort(porNombre)
            .map(decorar)
        });
        recorrer(r.id, nivel + 1);
      });
  };
  recorrer(null, 0);
  return filas;
}

export function agruparPorPerfil(usuarios, todos) {
  const grupos = new Map();
  visibles(usuarios, todos).forEach((u) => {
    grupos.set(u.profile, [...(grupos.get(u.profile) || []), u]);
  });
  return [...grupos.entries()]
    .map(([perfil, lista]) => {
      const activos = lista.filter((u) => u.status === "activo");
      const comunes =
        activos.length > 1
          ? (activos[0].permissionSets || []).filter((p) =>
              activos.every((u) => (u.permissionSets || []).includes(p))
            )
          : [];
      return {
        perfil,
        comunes,
        usuarios: [...lista].sort(porNombre).map(decorar)
      };
    })
    .sort(
      (a, b) =>
        b.usuarios.length - a.usuarios.length ||
        a.perfil.localeCompare(b.perfil, "es")
    );
}
