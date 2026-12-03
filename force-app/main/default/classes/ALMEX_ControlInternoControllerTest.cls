/** No crea usuarios: la org puede no tener licencias libres. */
@IsTest
private class ALMEX_ControlInternoControllerTest {
  private static PermissionSet permisoDeAcceso() {
    return [
      SELECT Id
      FROM PermissionSet
      WHERE Name = 'ALMEX_Control_Interno'
    ];
  }

  private static void darAcceso() {
    Id permisoId = permisoDeAcceso().Id;
    if (
      [
        SELECT COUNT()
        FROM PermissionSetAssignment
        WHERE
          PermissionSetId = :permisoId
          AND AssigneeId = :UserInfo.getUserId()
      ] == 0
    ) {
      insert new PermissionSetAssignment(
        AssigneeId = UserInfo.getUserId(),
        PermissionSetId = permisoId
      );
    }
  }

  @IsTest
  static void entregaDirectorioYPermisosConAcceso() {
    User yo = new User(Id = UserInfo.getUserId());
    System.runAs(yo) {
      darAcceso();
    }
    Id perfil = [
      SELECT Id
      FROM PermissionSet
      WHERE ProfileId = :UserInfo.getProfileId()
    ]
    .Id;
    ALMEX_ControlInternoController.Directorio directorio;
    List<ALMEX_ControlInternoController.Conjunto> conjuntos;
    List<ALMEX_ControlInternoController.PermisoObjeto> objetos;
    Test.startTest();
    // Contexto nuevo para que el permiso recién asignado se evalúe
    System.runAs(yo) {
      directorio = ALMEX_ControlInternoController.getDirectorio();
      conjuntos = ALMEX_ControlInternoController.getConjuntos();
      objetos = ALMEX_ControlInternoController.getPermisosObjeto(perfil);
    }
    Test.stopTest();

    Boolean estoy = false;
    for (ALMEX_ControlInternoController.Persona p : directorio.users) {
      if (p.id == UserInfo.getUserId()) {
        estoy = true;
        Assert.areEqual('activo', p.status);
      }
    }
    Assert.isTrue(estoy, 'El usuario actual debe aparecer');
    Assert.isFalse(conjuntos.isEmpty(), 'Debe haber perfiles en uso');
    Assert.isFalse(objetos.isEmpty(), 'El perfil debe tener objetos');
  }

  @IsTest
  static void niegaAccesoSinElPermiso() {
    Id permisoId = permisoDeAcceso().Id;
    User sinAcceso = [
      SELECT Id
      FROM User
      WHERE
        IsActive = TRUE
        AND UserType = 'Standard'
        AND Id != :UserInfo.getUserId()
        AND Id NOT IN (
          SELECT AssigneeId
          FROM PermissionSetAssignment
          WHERE PermissionSetId = :permisoId
        )
      LIMIT 1
    ];
    System.runAs(sinAcceso) {
      List<String> errores = new List<String>();
      try {
        ALMEX_ControlInternoController.getDirectorio();
      } catch (AuraHandledException e) {
        errores.add(e.getMessage());
      }
      try {
        ALMEX_ControlInternoController.getConjuntos();
      } catch (AuraHandledException e) {
        errores.add(e.getMessage());
      }
      try {
        ALMEX_ControlInternoController.getPermisosObjeto(null);
      } catch (AuraHandledException e) {
        errores.add(e.getMessage());
      }
      Assert.areEqual(3, errores.size(), 'Los tres métodos deben negar');
    }
  }

  /** Un usuario que no es administrador debe poder consultar. */
  @IsTest
  static void permiteConsultarADatosMaestros() {
    List<User> candidatos = [
      SELECT Id
      FROM User
      WHERE IsActive = TRUE AND Profile.Name = 'Datos maestros'
      LIMIT 1
    ];
    if (candidatos.isEmpty()) {
      return; // La org no tiene usuarios con ese perfil
    }
    User datosMaestros = candidatos[0];
    Id permisoId = permisoDeAcceso().Id;
    System.runAs(new User(Id = UserInfo.getUserId())) {
      if (
        [
          SELECT COUNT()
          FROM PermissionSetAssignment
          WHERE PermissionSetId = :permisoId AND AssigneeId = :datosMaestros.Id
        ] == 0
      ) {
        insert new PermissionSetAssignment(
          AssigneeId = datosMaestros.Id,
          PermissionSetId = permisoId
        );
      }
    }
    Test.startTest();
    System.runAs(datosMaestros) {
      Assert.isFalse(
        ALMEX_ControlInternoController.getDirectorio().users.isEmpty()
      );
      List<ALMEX_ControlInternoController.Conjunto> conjuntos = ALMEX_ControlInternoController.getConjuntos();
      Assert.isFalse(conjuntos.isEmpty());
      ALMEX_ControlInternoController.getPermisosObjeto(conjuntos[0].id);
    }
    Test.stopTest();
  }
}
