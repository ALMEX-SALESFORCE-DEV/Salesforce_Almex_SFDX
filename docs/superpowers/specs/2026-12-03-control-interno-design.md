# Control Interno (LWC) — etapa 1

## Para qué
Consultar en vivo, solo lectura, la jerarquía y los permisos de la org (auditoría).

## Alcance
- Etapa 1: Personas (Manager, sin Manager, Rol) y Permisos (usuario, perfil, objeto).
- Etapa 2 (pendiente): aprobaciones, correos y reglas de flujos. Requiere que la org consulte su propia metadata por API con una credencial.
- Fuera: permisos por campo, edición de cualquier dato.

## Acceso
Permiso personalizado `ALMEX_Control_Interno` en el permission set del mismo nombre, validado en cada método Apex. Las consultas usan SYSTEM_MODE porque Datos maestros no es administrador.

Asignación (manual, es dato y no metadata): Datos maestros (Rogelio Paredes) y administradores Getsemani Avila, Carlos Omar Romo y Santiago Rodriguez. Sin cuentas genéricas.

## Enfoques considerados
1. Por etapas (elegido): entrega Personas y Permisos sin credenciales.
2. Todo de una vez: más lento y con credencial desde el inicio.
