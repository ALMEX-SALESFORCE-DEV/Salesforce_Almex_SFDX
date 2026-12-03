/**
 * Datos de la versión PDF de Control Interno. El permiso se valida en
 * ALMEX_ControlInternoController, de donde salen todos los datos.
 */
public with sharing class ALMEX_ControlInternoPdfController {
  private static final Map<String, String> ESTADOS = new Map<String, String>{
    'activo' => 'Activo',
    'congelado' => 'Congelado',
    'inactivo' => 'Inactivo'
  };

  public String error { get; private set; }
  public Boolean esObjetos { get; private set; }
  public String generado { get; private set; }
  public List<Fila> jerarquia { get; private set; }
  public List<Fila> usuarios { get; private set; }
  public List<Bloque> bloques { get; private set; }

  public ALMEX_ControlInternoPdfController() {
    Map<String, String> parametros = ApexPages.currentPage().getParameters();
    esObjetos = parametros.get('seccion') == 'objetos';
    generado = System.now().format('dd/MM/yyyy HH:mm');
    jerarquia = new List<Fila>();
    usuarios = new List<Fila>();
    bloques = new List<Bloque>();
    try {
      if (esObjetos) {
        cargarObjetos();
      } else {
        cargarPersonas();
      }
    } catch (AuraHandledException e) {
      error = e.getMessage();
    }
  }

  private void cargarPersonas() {
    List<ALMEX_ControlInternoController.Persona> personas = ALMEX_ControlInternoController.getDirectorio()
      .users;
    Set<Id> ids = new Set<Id>();
    for (ALMEX_ControlInternoController.Persona p : personas) {
      ids.add(p.id);
      usuarios.add(new Fila(p, 0));
    }
    Map<Id, List<ALMEX_ControlInternoController.Persona>> hijos = new Map<Id, List<ALMEX_ControlInternoController.Persona>>();
    List<ALMEX_ControlInternoController.Persona> raices = new List<ALMEX_ControlInternoController.Persona>();
    for (ALMEX_ControlInternoController.Persona p : personas) {
      if (ids.contains(p.managerId) && p.managerId != p.id) {
        if (!hijos.containsKey(p.managerId)) {
          hijos.put(
            p.managerId,
            new List<ALMEX_ControlInternoController.Persona>()
          );
        }
        hijos.get(p.managerId).add(p);
      } else {
        raices.add(p);
      }
    }
    Set<Id> vistos = new Set<Id>();
    // Primero quienes encabezan un equipo, después los que no tienen
    for (Boolean conEquipo : new List<Boolean>{ true, false }) {
      for (ALMEX_ControlInternoController.Persona p : raices) {
        if (hijos.containsKey(p.id) == conEquipo) {
          recorrer(p, 0, hijos, vistos);
        }
      }
    }
    // Managers circulares no cuelgan de ninguna raíz
    for (ALMEX_ControlInternoController.Persona p : personas) {
      recorrer(p, 0, hijos, vistos);
    }
  }

  private void recorrer(
    ALMEX_ControlInternoController.Persona p,
    Integer nivel,
    Map<Id, List<ALMEX_ControlInternoController.Persona>> hijos,
    Set<Id> vistos
  ) {
    if (vistos.contains(p.id)) {
      return;
    }
    vistos.add(p.id);
    jerarquia.add(new Fila(p, nivel));
    if (hijos.containsKey(p.id)) {
      for (ALMEX_ControlInternoController.Persona h : hijos.get(p.id)) {
        recorrer(h, nivel + 1, hijos, vistos);
      }
    }
  }

  private void cargarObjetos() {
    List<ALMEX_ControlInternoController.Conjunto> conjuntos = ALMEX_ControlInternoController.getConjuntos();
    Set<Id> ids = new Set<Id>();
    for (ALMEX_ControlInternoController.Conjunto c : conjuntos) {
      ids.add(c.id);
    }
    Map<Id, List<ALMEX_ControlInternoController.PermisoObjeto>> permisos = ALMEX_ControlInternoController.getPermisosPorConjunto(
      ids
    );
    for (ALMEX_ControlInternoController.Conjunto c : conjuntos) {
      Bloque b = new Bloque();
      b.titulo = c.kind + ': ' + c.name;
      b.usuarios = c.userCount;
      b.globales = c.globalPermissions.isEmpty()
        ? 'Ninguno'
        : String.join(c.globalPermissions, ', ');
      for (
        ALMEX_ControlInternoController.PermisoObjeto o : permisos.get(c.id)
      ) {
        b.objetos.add(new Objeto(o));
      }
      bloques.add(b);
    }
  }

  private static String lista(List<String> valores) {
    return valores.isEmpty() ? 'Ninguno' : String.join(valores, ', ');
  }

  private static String marca(Boolean valor) {
    return valor ? 'Sí' : '-';
  }

  public class Fila {
    public String nombre { get; private set; }
    public String estado { get; private set; }
    public String manager { get; private set; }
    public String rol { get; private set; }
    public String perfil { get; private set; }
    public String permisos { get; private set; }
    public String grupos { get; private set; }
    public Integer sangria { get; private set; }

    private Fila(ALMEX_ControlInternoController.Persona p, Integer nivel) {
      nombre = p.name;
      estado = ESTADOS.get(p.status);
      manager = p.managerName;
      rol = p.role == null ? 'Sin rol' : p.role;
      perfil = p.profile;
      permisos = lista(p.permissionSets);
      grupos = lista(p.groups);
      sangria = 6 + nivel * 18;
    }
  }

  public class Bloque {
    public String titulo { get; private set; }
    public Integer usuarios { get; private set; }
    public String globales { get; private set; }
    public List<Objeto> objetos { get; private set; }

    private Bloque() {
      objetos = new List<Objeto>();
    }
  }

  public class Objeto {
    public String nombre { get; private set; }
    public String ver { get; private set; }
    public String crear { get; private set; }
    public String editar { get; private set; }
    public String borrar { get; private set; }
    public String verTodo { get; private set; }
    public String modificarTodo { get; private set; }

    private Objeto(ALMEX_ControlInternoController.PermisoObjeto o) {
      nombre = o.objectName;
      ver = marca(o.canRead);
      crear = marca(o.canCreate);
      editar = marca(o.canEdit);
      borrar = marca(o.canDelete);
      verTodo = marca(o.viewAll);
      modificarTodo = marca(o.modifyAll);
    }
  }
}
