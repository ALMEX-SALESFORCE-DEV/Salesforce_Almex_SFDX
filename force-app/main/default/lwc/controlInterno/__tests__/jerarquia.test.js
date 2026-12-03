import {
  arbolManager,
  sinManager,
  arbolRoles,
  agruparPorPerfil
} from "../jerarquia";

const u = (id, extra = {}) => ({
  id,
  name: id,
  status: "activo",
  profile: "P",
  managerId: null,
  roleId: null,
  ...extra
});

describe("jerarquia", () => {
  const jefe = u("Jefe");
  const medio = u("Medio", { managerId: "Jefe", status: "congelado" });
  const hoja = u("Hoja", { managerId: "Medio" });
  const solo = u("Solo");
  const todos = [jefe, medio, hoja, solo];

  it("sube a los activos al siguiente jefe visible y lo indica", () => {
    const [equipo] = arbolManager(todos, false);
    expect(equipo.filas.map((f) => [f.id, f.nivel])).toEqual([
      ["Jefe", 0],
      ["Hoja", 1]
    ]);
    expect(equipo.filas[1].nota).toBe("Reporta a 🧊 Medio");
    expect(equipo.aCargo).toBe(1);
  });

  it("muestra a los ocultos en su lugar cuando se piden", () => {
    const [equipo] = arbolManager(todos, true);
    expect(equipo.filas.map((f) => f.nivel)).toEqual([0, 1, 2]);
    expect(equipo.filas[2].nota).toBe("");
  });

  it("separa a quien no tiene manager ni reportes", () => {
    expect(sinManager(todos, false).map((f) => f.id)).toEqual(["Solo"]);
  });

  it("no se cicla con managers circulares", () => {
    const a = u("A", { managerId: "B" });
    const b = u("B", { managerId: "A" });
    expect(() => arbolManager([a, b], false)).not.toThrow();
  });

  it("arma el arbol de roles con sus usuarios", () => {
    const roles = [
      { id: "r2", name: "Hijo", parentId: "r1" },
      { id: "r1", name: "Padre", parentId: null }
    ];
    const filas = arbolRoles(roles, [u("X", { roleId: "r2" })], false);
    expect(filas.map((f) => [f.name, f.nivel, f.usuarios.length])).toEqual([
      ["Padre", 0, 0],
      ["Hijo", 1, 1]
    ]);
  });

  it("agrupa por perfil y calcula permisos comunes de los activos", () => {
    const [grupo] = agruparPorPerfil(
      [
        u("A", { permissionSets: ["x", "y"] }),
        u("B", { permissionSets: ["x"] }),
        u("C", { permissionSets: [], status: "inactivo" })
      ],
      true
    );
    expect(grupo.usuarios).toHaveLength(3);
    expect(grupo.comunes).toEqual(["x"]);
  });
});
