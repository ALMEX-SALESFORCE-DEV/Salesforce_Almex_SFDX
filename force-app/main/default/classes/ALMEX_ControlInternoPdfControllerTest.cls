/** No crea usuarios: la org puede no tener licencias libres. */
@IsTest
private class ALMEX_ControlInternoPdfControllerTest {
  private static Id permisoId() {
    return [
      SELECT Id
      FROM PermissionSet
      WHERE Name = 'ALMEX_Control_Interno'
    ]
    .Id;
  }

  private static ALMEX_ControlInternoPdfController abrir(String seccion) {
    PageReference pagina = Page.ALMEX_ControlInternoPdf;
    pagina.getParameters().put('seccion', seccion);
    Test.setCurrentPage(pagina);
    return new ALMEX_ControlInternoPdfController();
  }

  private static User conAcceso() {
    User yo = new User(Id = UserInfo.getUserId());
    System.runAs(yo) {
      Id permiso = permisoId();
      if (
        [
          SELECT COUNT()
          FROM PermissionSetAssignment
          WHERE PermissionSetId = :permiso AND AssigneeId = :yo.Id
        ] == 0
      ) {
        insert new PermissionSetAssignment(
          AssigneeId = yo.Id,
          PermissionSetId = permiso
        );
      }
    }
    return yo;
  }

  @IsTest
  static void armaPersonasConJerarquia() {
    User yo = conAcceso();
    Test.startTest();
    System.runAs(yo) {
      ALMEX_ControlInternoPdfController c = abrir('personas');
      Assert.isNull(c.error);
      Assert.isFalse(c.usuarios.isEmpty());
      Assert.areEqual(c.usuarios.size(), c.jerarquia.size());
    }
    Test.stopTest();
  }

  @IsTest
  static void armaPermisosPorObjeto() {
    User yo = conAcceso();
    Test.startTest();
    System.runAs(yo) {
      ALMEX_ControlInternoPdfController c = abrir('objetos');
      Assert.isNull(c.error);
      Assert.isTrue(c.esObjetos);
      Assert.isFalse(c.bloques.isEmpty());
    }
    Test.stopTest();
  }

  @IsTest
  static void noEntregaDatosSinPermiso() {
    Id permiso = permisoId();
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
          WHERE PermissionSetId = :permiso
        )
      LIMIT 1
    ];
    System.runAs(sinAcceso) {
      for (String seccion : new List<String>{ 'personas', 'objetos' }) {
        ALMEX_ControlInternoPdfController c = abrir(seccion);
        Assert.isNotNull(c.error);
        Assert.isTrue(c.usuarios.isEmpty());
        Assert.isTrue(c.bloques.isEmpty());
      }
    }
  }
}
