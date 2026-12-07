-- =====================================================================
-- PORTAL TRAUMATOLOGÍA · ARCHIVO 2 DE 2 · DATOS DE PRUEBA (FICTICIOS)
-- Pegar completo en Supabase > SQL Editor > New query > Run
-- Se puede volver a ejecutar cuando quieras: borra todo y deja los datos como nuevos.
-- Las fechas de las citas se calculan desde HOY, así la demo siempre tiene horas futuras.
--
-- PARA RECIBIR LOS RECORDATORIOS EN TU CORREO O WHATSAPP:
-- cambia el correo y el teléfono de Rosa Morales y Luis Araya (líneas marcadas con <<<)
-- por los tuyos ANTES de ejecutar. Los demás usan direcciones @example.com que no existen.
-- =====================================================================

truncate table public.historial, public.intentos_fallidos, public.citas, public.pacientes
  restart identity cascade;

insert into public.pacientes (rut, nombre, fecha_nacimiento, correo, telefono) values
  ('6543210-2',  'Rosa Morales Tapia',      '1948-03-14', 'tu.correo@gmail.com',          '+56900000000'),  -- <<< cambia por tus datos
  ('8123456-6',  'Luis Araya Cortés',       '1955-07-02', 'tu.correo@gmail.com',          '+56900000000'),  -- <<< cambia por tus datos
  ('5234567-7',  'Juana Pérez Rojas',       '1945-11-20', 'juana.perez@example.com',      '+56911111103'),
  ('7345678-9',  'Héctor Castillo Vega',    '1952-01-09', 'hector.castillo@example.com',  '+56911111104'),
  ('9567890-4',  'Marta López Alfaro',      '1960-09-12', 'marta.lopez@example.com',      '+56911111105'),
  ('10234567-3', 'Jorge Valdivia Pizarro',  '1963-04-25', 'jorge.valdivia@example.com',   '+56911111106'),
  ('11345678-7', 'Carmen Díaz Olivares',    '1967-12-03', 'carmen.diaz@example.com',      '+56911111107'),
  ('12456789-0', 'Pedro Rivera Muñoz',      '1971-06-18', 'pedro.rivera@example.com',     '+56911111108'),
  ('13567890-2', 'Ana Contreras Saavedra',  '1976-08-30', 'ana.contreras@example.com',    '+56911111109'),
  ('14678901-3', 'Manuel Godoy Fuentes',    '1980-02-11', 'manuel.godoy@example.com',     '+56911111110'),
  ('15789012-3', 'Patricia Soto Araya',     '1983-10-07', 'patricia.soto@example.com',    '+56911111111'),
  ('16890123-2', 'Felipe Ramírez Castro',   '1987-05-22', 'felipe.ramirez@example.com',   '+56911111112'),
  ('4876543-2',  'Elena Fernández Ríos',    '1941-07-29', 'elena.fernandez@example.com',  '+56911111113'),
  ('7012345-2',  'Raúl Herrera Campos',     '1950-03-05', 'raul.herrera@example.com',     '+56911111114'),
  ('9876543-3',  'Gloria Espinoza León',    '1958-11-16', 'gloria.espinoza@example.com',  '+56911111115');

-- dias = cuántos días después de hoy es la cita
insert into public.citas (paciente_id, fecha, hora, medico, box, tipo_atencion, estado)
select p.id, public.hoy_chile() + v.dias, v.hora::time, v.medico, v.box, v.tipo, v.estado
from (values
  ('6543210-2',  2, '08:30', 'Dr. Pablo Rivas',   'Box 3', 'Control de rodilla',      'Pendiente'),
  ('6543210-2',  9, '10:00', 'Dr. Pablo Rivas',   'Box 3', 'Control post operatorio', 'Pendiente'),
  ('8123456-6',  2, '09:00', 'Dra. Carla Muñoz',  'Box 5', 'Consulta de hombro',      'Pendiente'),
  ('5234567-7',  3, '08:00', 'Dra. Ana Soto',     'Box 7', 'Control de cadera',       'Confirmada'),
  ('7345678-9',  2, '09:45', 'Dr. Tomás Vega',    'Box 2', 'Consulta de columna',     'Pendiente'),
  ('9567890-4',  4, '15:00', 'Dr. Pablo Rivas',   'Box 3', 'Control de rodilla',      'Cancelada'),
  ('10234567-3', 3, '11:30', 'Dra. Carla Muñoz',  'Box 5', 'Consulta de tobillo',     'Pendiente'),
  ('11345678-7', 5, '08:15', 'Dra. Ana Soto',     'Box 7', 'Control de fractura',     'Pendiente'),
  ('12456789-0', 2, '12:00', 'Dr. Tomás Vega',    'Box 2', 'Consulta de rodilla',     'Pendiente'),
  ('13567890-2', 6, '14:30', 'Dra. Carla Muñoz',  'Box 5', 'Control de hombro',       'Confirmada'),
  ('14678901-3', 7, '10:45', 'Dr. Pablo Rivas',   'Box 3', 'Consulta de columna',     'Pendiente'),
  ('15789012-3', 4, '09:30', 'Dr. Tomás Vega',    'Box 2', 'Control de muñeca',       'Pendiente'),
  ('16890123-2', 8, '16:00', 'Dra. Ana Soto',     'Box 7', 'Control post operatorio', 'Pendiente'),
  ('4876543-2',  3, '08:45', 'Dra. Ana Soto',     'Box 7', 'Control de cadera',       'Pendiente'),
  ('7012345-2',  5, '11:00', 'Dr. Tomás Vega',    'Box 2', 'Consulta de rodilla',     'Pendiente'),
  ('9876543-3',  6, '15:30', 'Dra. Carla Muñoz',  'Box 5', 'Control de tobillo',      'Pendiente')
) as v(rut, dias, hora, medico, box, tipo, estado)
join public.pacientes p on p.rut = v.rut;

-- Revisión rápida: muestra todas las citas con su link único (token)
select c.id, p.nombre, p.rut, c.fecha, c.hora, c.medico, c.box, c.estado, c.token
from public.citas c join public.pacientes p on p.id = c.paciente_id
order by c.fecha, c.hora;
