/**
 * Consultas de solo lectura para la pestaña Control Interno.
 * El acceso lo da el permiso personalizado ALMEX_Control_Interno y se valida
 * en cada método. Las consultas usan SYSTEM_MODE porque los usuarios
 * autorizados (por ejemplo Datos maestros) no son administradores.
 */
public with sharing class ALMEX_ControlInternoController {
  private static final String PERMISO = 'ALMEX_Control_Interno';

  @AuraEnabled
  public static Directorio getDirectorio() {
    validarAcceso();
    Set<Id> congelados = new Set<Id>();
    for (UserLogin login : [
      SELECT UserId
      FROM UserLogin
      WHERE IsFrozen = TRUE
      WITH SYSTEM_MODE
    ]) {
      congelados.add(login.UserId);
    }

    Map<Id, List<String>> permisos = new Map<Id, List<String>>();
    Map<Id, List<String>> grupos = new Map<Id, List<String>>();
    for (PermissionSetAssignment a : [
      SELECT
        AssigneeId,
        PermissionSet.Label,
        PermissionSetGroupId,
        PermissionSetGroup.MasterLabel
      FROM PermissionSetAssignment
      WHERE
        PermissionSet.IsOwnedByProfile = FALSE
        AND Assignee.UserType = 'Standard'
      WITH SYSTEM_MODE
    ]) {
      Boolean esGrupo = a.PermissionSetGroupId != null;
      agregar(
        esGrupo ? grupos : permisos,
        a.AssigneeId,
        esGrupo ? a.PermissionSetGroup.MasterLabel : a.PermissionSet.Label
      );
    }

    Directorio resultado = new Directorio();
    for (User u : [
      SELECT
        Id,
        Name,
        IsActive,
        ManagerId,
        Manager.Name,
        UserRoleId,
        UserRole.Name,
        Profile.Name
      FROM User
      WHERE
        UserType = 'Standard'
        AND Profile.UserLicense.LicenseDefinitionKey = 'SFDC'
      WITH SYSTEM_MODE
      ORDER BY Name
    ]) {
      Persona p = new Persona();
      p.id = u.Id;
      p.name = u.Name;
      p.status = !u.IsActive
        ? 'inactivo'
        : congelados.contains(u.Id) ? 'congelado' : 'activo';
      p.managerId = u.ManagerId;
      p.managerName = u.Manager?.Name;
      p.roleId = u.UserRoleId;
      p.role = u.UserRole?.Name;
      p.profile = u.Profile.Name;
      p.permissionSets = ordenada(permisos.get(u.Id));
      p.groups = ordenada(grupos.get(u.Id));
      resultado.users.add(p);
    }
    for (UserRole r : [
      SELECT Id, Name, ParentRoleId
      FROM UserRole
      WHERE PortalType = 'None'
      WITH SYSTEM_MODE
    ]) {
      Rol rol = new Rol();
      rol.id = r.Id;
      rol.name = r.Name;
      rol.parentId = r.ParentRoleId;
      resultado.roles.add(rol);
    }
    return resultado;
  }

  /** Perfiles, permission sets y grupos asignados a usuarios activos. */
  @AuraEnabled
  public static List<Conjunto> getConjuntos() {
    validarAcceso();
    Map<Id, Integer> usuarios = new Map<Id, Integer>();
    for (AggregateResult fila : [
      SELECT PermissionSetId conjunto, COUNT(Id) total
      FROM PermissionSetAssignment
      WHERE Assignee.IsActive = TRUE AND Assignee.UserType = 'Standard'
      WITH SYSTEM_MODE
      GROUP BY PermissionSetId
    ]) {
      usuarios.put((Id) fila.get('conjunto'), (Integer) fila.get('total'));
    }
    List<Conjunto> resultado = new List<Conjunto>();
    for (PermissionSet ps : [
      SELECT
        Id,
        Label,
        Type,
        IsOwnedByProfile,
        Profile.Name,
        PermissionsViewAllData,
        PermissionsModifyAllData,
        PermissionsManageUsers,
        PermissionsAuthorApex,
        PermissionsCustomizeApplication,
        PermissionsExportReport,
        PermissionsApiEnabled
      FROM PermissionSet
      WHERE Id IN :usuarios.keySet()
      WITH SYSTEM_MODE
      ORDER BY Label
    ]) {
      Conjunto c = new Conjunto();
      c.id = ps.Id;
      c.name = ps.IsOwnedByProfile ? ps.Profile.Name : ps.Label;
      c.kind = ps.IsOwnedByProfile
        ? 'Perfil'
        : ps.Type == 'Group' ? 'Grupo' : 'Permission set';
      c.userCount = usuarios.get(ps.Id);
      marcar(c, ps.PermissionsViewAllData, 'Ver todos los datos');
      marcar(c, ps.PermissionsModifyAllData, 'Modificar todos los datos');
      marcar(c, ps.PermissionsManageUsers, 'Administrar usuarios');
      marcar(c, ps.PermissionsAuthorApex, 'Escribir Apex');
      marcar(
        c,
        ps.PermissionsCustomizeApplication,
        'Personalizar la aplicación'
      );
      marcar(c, ps.PermissionsExportReport, 'Exportar reportes');
      marcar(c, ps.PermissionsApiEnabled, 'Usar API');
      resultado.add(c);
    }
    return resultado;
  }

  @AuraEnabled
  public static List<PermisoObjeto> getPermisosObjeto(Id conjuntoId) {
    validarAcceso();
    List<PermisoObjeto> resultado = new List<PermisoObjeto>();
    for (ObjectPermissions op : [
      SELECT
        SobjectType,
        PermissionsRead,
        PermissionsCreate,
        PermissionsEdit,
        PermissionsDelete,
        PermissionsViewAllRecords,
        PermissionsModifyAllRecords
      FROM ObjectPermissions
      WHERE ParentId = :conjuntoId
      WITH SYSTEM_MODE
      ORDER BY SobjectType
    ]) {
      resultado.add(convertir(op));
    }
    return resultado;
  }

  /** Permisos por objeto de varios conjuntos con una sola consulta. */
  public static Map<Id, List<PermisoObjeto>> getPermisosPorConjunto(
    Set<Id> conjuntoIds
  ) {
    validarAcceso();
    Map<Id, List<PermisoObjeto>> resultado = new Map<Id, List<PermisoObjeto>>();
    for (Id conjuntoId : conjuntoIds) {
      resultado.put(conjuntoId, new List<PermisoObjeto>());
    }
    for (ObjectPermissions op : [
      SELECT
        ParentId,
        SobjectType,
        PermissionsRead,
        PermissionsCreate,
        PermissionsEdit,
        PermissionsDelete,
        PermissionsViewAllRecords,
        PermissionsModifyAllRecords
      FROM ObjectPermissions
      WHERE ParentId IN :conjuntoIds
      WITH SYSTEM_MODE
      ORDER BY SobjectType
    ]) {
      resultado.get(op.ParentId).add(convertir(op));
    }
    return resultado;
  }

  private static PermisoObjeto convertir(ObjectPermissions op) {
    PermisoObjeto p = new PermisoObjeto();
    p.objectName = op.SobjectType;
    p.canRead = op.PermissionsRead;
    p.canCreate = op.PermissionsCreate;
    p.canEdit = op.PermissionsEdit;
    p.canDelete = op.PermissionsDelete;
    p.viewAll = op.PermissionsViewAllRecords;
    p.modifyAll = op.PermissionsModifyAllRecords;
    return p;
  }

  private static void validarAcceso() {
    if (!FeatureManagement.checkPermission(PERMISO)) {
      AuraHandledException error = new AuraHandledException(
        'No tienes acceso a Control Interno.'
      );
      error.setMessage('No tienes acceso a Control Interno.');
      throw error;
    }
  }

  private static void agregar(
    Map<Id, List<String>> mapa,
    Id llave,
    String valor
  ) {
    if (!mapa.containsKey(llave)) {
      mapa.put(llave, new List<String>());
    }
    mapa.get(llave).add(valor);
  }

  private static List<String> ordenada(List<String> valores) {
    List<String> resultado = valores == null ? new List<String>() : valores;
    resultado.sort();
    return resultado;
  }

  private static void marcar(Conjunto c, Boolean activo, String etiqueta) {
    if (activo) {
      c.globalPermissions.add(etiqueta);
    }
  }

  public class Directorio {
    @AuraEnabled
    public List<Persona> users = new List<Persona>();
    @AuraEnabled
    public List<Rol> roles = new List<Rol>();
  }

  public class Persona {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public String status;
    @AuraEnabled
    public Id managerId;
    @AuraEnabled
    public String managerName;
    @AuraEnabled
    public Id roleId;
    @AuraEnabled
    public String role;
    @AuraEnabled
    public String profile;
    @AuraEnabled
    public List<String> permissionSets;
    @AuraEnabled
    public List<String> groups;
  }

  public class Rol {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public Id parentId;
  }

  public class Conjunto {
    @AuraEnabled
    public Id id;
    @AuraEnabled
    public String name;
    @AuraEnabled
    public String kind;
    @AuraEnabled
    public Integer userCount;
    @AuraEnabled
    public List<String> globalPermissions = new List<String>();
  }

  public class PermisoObjeto {
    @AuraEnabled
    public String objectName;
    @AuraEnabled
    public Boolean canRead;
    @AuraEnabled
    public Boolean canCreate;
    @AuraEnabled
    public Boolean canEdit;
    @AuraEnabled
    public Boolean canDelete;
    @AuraEnabled
    public Boolean viewAll;
    @AuraEnabled
    public Boolean modifyAll;
  }
}
