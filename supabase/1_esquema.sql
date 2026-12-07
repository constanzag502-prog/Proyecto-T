-- =====================================================================
-- PORTAL TRAUMATOLOGÍA · ARCHIVO 1 DE 2 · ESTRUCTURA DE LA BASE DE DATOS
-- Pegar completo en Supabase > SQL Editor > New query > Run
-- Crea las tablas, la seguridad y las funciones que usa la página web.
-- =====================================================================

-- ---------- 1. TABLAS ----------

-- Pacientes (datos ficticios)
create table if not exists public.pacientes (
  id               bigint generated always as identity primary key,
  rut              text not null unique,        -- formato: 12345678-5 (sin puntos, con guion)
  nombre           text not null,
  fecha_nacimiento date not null,
  correo           text,
  telefono         text,                        -- formato: +56912345678
  creado_en        timestamptz not null default now()
);

-- Citas (horas médicas)
create table if not exists public.citas (
  id                    bigint generated always as identity primary key,
  paciente_id           bigint not null references public.pacientes(id) on delete cascade,
  fecha                 date not null,
  hora                  time not null,
  medico                text not null,
  box                   text not null,
  tipo_atencion         text not null default 'Control',
  estado                text not null default 'Pendiente'
                        check (estado in ('Pendiente','Confirmada','Cancelada')),
  token                 uuid not null default gen_random_uuid() unique,  -- código del link único
  recordatorio_enviado  boolean not null default false,
  respondido_en         timestamptz,
  creado_en             timestamptz not null default now()
);

-- Historial: queda registro de cada confirmación o cancelación
create table if not exists public.historial (
  id         bigint generated always as identity primary key,
  cita_id    bigint not null references public.citas(id) on delete cascade,
  accion     text not null,
  momento    timestamptz not null default now()
);

-- Intentos fallidos de verificación (para bloquear a quien prueba fechas al azar)
create table if not exists public.intentos_fallidos (
  id       bigint generated always as identity primary key,
  rut      text not null,
  momento  timestamptz not null default now()
);

create index if not exists idx_citas_fecha on public.citas (fecha);
create index if not exists idx_intentos_rut on public.intentos_fallidos (rut, momento);

-- ---------- 2. SEGURIDAD ----------
-- Se activa la seguridad por filas (RLS) y NO se crea ninguna política.
-- Resultado: desde la página web nadie puede leer ni modificar las tablas directamente.
-- La página solo puede usar las 3 funciones de abajo, que revisan RUT y fecha de nacimiento.
alter table public.pacientes          enable row level security;
alter table public.citas              enable row level security;
alter table public.historial          enable row level security;
alter table public.intentos_fallidos  enable row level security;

-- ---------- 3. FUNCIONES AUXILIARES ----------

-- Deja el RUT siempre igual: "12.345.678-k" -> "12345678-K"
create or replace function public.normalizar_rut(p_rut text)
returns text
language sql
immutable
as $$
  select case
    when length(regexp_replace(upper(coalesce(p_rut,'')), '[^0-9K]', '', 'g')) < 2 then ''
    else left(regexp_replace(upper(p_rut), '[^0-9K]', '', 'g'),
              length(regexp_replace(upper(p_rut), '[^0-9K]', '', 'g')) - 1)
         || '-' ||
         right(regexp_replace(upper(p_rut), '[^0-9K]', '', 'g'), 1)
  end;
$$;

-- Fecha de hoy en Chile
create or replace function public.hoy_chile()
returns date
language sql
stable
as $$
  select (now() at time zone 'America/Santiago')::date;
$$;

-- Arma la respuesta con el nombre y las horas futuras del paciente
create or replace function public.respuesta_paciente(p_paciente_id bigint)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'ok', true,
    'nombre', (select split_part(nombre, ' ', 1) from pacientes where id = p_paciente_id),
    'citas', coalesce((
      select json_agg(json_build_object(
               'token', c.token,
               'fecha', c.fecha,
               'hora', to_char(c.hora, 'HH24:MI'),
               'medico', c.medico,
               'box', c.box,
               'tipo_atencion', c.tipo_atencion,
               'estado', c.estado
             ) order by c.fecha, c.hora)
      from citas c
      where c.paciente_id = p_paciente_id
        and c.fecha >= hoy_chile()
    ), '[]'::json)
  );
$$;

-- Registra un intento fallido y dice cuántos quedan (máximo 5 cada 15 minutos)
create or replace function public.registrar_fallo(p_rut text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fallos int;
begin
  insert into intentos_fallidos (rut) values (p_rut);
  select count(*) into v_fallos
  from intentos_fallidos
  where rut = p_rut and momento > now() - interval '15 minutes';
  if v_fallos >= 5 then
    return json_build_object('ok', false, 'bloqueado', true);
  end if;
  return json_build_object('ok', false, 'restantes', 5 - v_fallos);
end;
$$;

create or replace function public.esta_bloqueado(p_rut text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select count(*) >= 5
  from intentos_fallidos
  where rut = p_rut and momento > now() - interval '15 minutes';
$$;

-- ---------- 4. FUNCIONES QUE USA LA PÁGINA WEB ----------

-- A) Ingreso con RUT + fecha de nacimiento
create or replace function public.verificar_paciente(p_rut text, p_fecha_nac date)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rut text := normalizar_rut(p_rut);
  v_id  bigint;
begin
  if esta_bloqueado(v_rut) then
    return json_build_object('ok', false, 'bloqueado', true);
  end if;

  select id into v_id
  from pacientes
  where rut = v_rut and fecha_nacimiento = p_fecha_nac;

  if v_id is null then
    return registrar_fallo(v_rut);
  end if;

  return respuesta_paciente(v_id);
end;
$$;

-- B) Ingreso desde el link del recordatorio (token) + fecha de nacimiento
create or replace function public.verificar_por_token(p_token uuid, p_fecha_nac date)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rut text;
  v_id  bigint;
  v_nac date;
begin
  select p.rut, p.id, p.fecha_nacimiento into v_rut, v_id, v_nac
  from citas c join pacientes p on p.id = c.paciente_id
  where c.token = p_token;

  if v_rut is null then
    return json_build_object('ok', false, 'link_invalido', true);
  end if;

  if esta_bloqueado(v_rut) then
    return json_build_object('ok', false, 'bloqueado', true);
  end if;

  if v_nac <> p_fecha_nac then
    return registrar_fallo(v_rut);
  end if;

  return respuesta_paciente(v_id);
end;
$$;

-- C) Confirmar o cancelar una hora (vuelve a revisar la fecha de nacimiento)
create or replace function public.actualizar_cita(p_token uuid, p_fecha_nac date, p_accion text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cita    citas%rowtype;
  v_nac     date;
  v_rut     text;
  v_estado  text;
begin
  if p_accion not in ('confirmar', 'cancelar') then
    return json_build_object('ok', false, 'error', 'Acción no válida');
  end if;

  select c.* into v_cita from citas c where c.token = p_token;
  if v_cita.id is null then
    return json_build_object('ok', false, 'error', 'La hora no existe');
  end if;

  select fecha_nacimiento, rut into v_nac, v_rut from pacientes where id = v_cita.paciente_id;

  if esta_bloqueado(v_rut) then
    return json_build_object('ok', false, 'bloqueado', true);
  end if;
  if v_nac <> p_fecha_nac then
    return registrar_fallo(v_rut);
  end if;
  if v_cita.fecha < hoy_chile() then
    return json_build_object('ok', false, 'error', 'Esta hora ya pasó');
  end if;
  if v_cita.estado = 'Cancelada' then
    return json_build_object('ok', false, 'error', 'Esta hora ya estaba anulada');
  end if;

  v_estado := case p_accion when 'confirmar' then 'Confirmada' else 'Cancelada' end;

  update citas
     set estado = v_estado,
         respondido_en = now()
   where id = v_cita.id;

  insert into historial (cita_id, accion) values (v_cita.id, v_estado);

  return json_build_object('ok', true, 'estado', v_estado);
end;
$$;

-- ---------- 5. PERMISOS ----------
-- La página web (usuario "anon") solo puede ejecutar estas 3 funciones.
revoke execute on all functions in schema public from anon, authenticated, public;
grant execute on function public.verificar_paciente(text, date)          to anon, authenticated;
grant execute on function public.verificar_por_token(uuid, date)         to anon, authenticated;
grant execute on function public.actualizar_cita(uuid, date, text)       to anon, authenticated;
