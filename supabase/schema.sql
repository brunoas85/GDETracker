-- GDE Tracker — esquema multiusuario para Supabase.
-- Correr una sola vez, completo, en el SQL Editor de Supabase (proyecto nuevo).
--
-- Resumen del modelo:
--   - expedientes.usuario_id = NULL  -> fila del buzón GRUPAL, compartida por todo el equipo.
--   - expedientes.usuario_id = <uuid> -> fila del buzón INDIVIDUAL de esa persona, privada.
--   - Las credenciales de GDE de cada persona se guardan cifradas y NUNCA son legibles
--     desde el cliente (ni siquiera por su propio dueño) — solo el backend en Render,
--     usando la service_role key + una clave de cifrado que vive solo ahí, puede leerlas.

create extension if not exists pgcrypto;

-- ============================================================================
-- perfiles: datos de despliegue de cada usuario (nombre para mostrar en
-- observaciones). La identidad real vive en auth.users, esto es solo el
-- complemento visible.
-- ============================================================================

create table public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text,
  email text,
  creado_en timestamptz not null default now()
);

alter table public.perfiles enable row level security;

create policy perfiles_select_authenticated on public.perfiles
  for select to authenticated
  using (true);

create policy perfiles_update_own on public.perfiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create or replace function public.manejar_nuevo_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, nombre, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)),
    new.email
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.manejar_nuevo_usuario();

-- ============================================================================
-- gde_credenciales: usuario/contraseña de GDE de cada persona, cifrados.
-- RLS sin ninguna policy (deny-by-default) + revoke explícito de privilegios
-- de tabla: defensa en profundidad, no depende solo de RLS. Solo el backend
-- (service_role) puede tocar esto, y únicamente a través de las funciones
-- de abajo, pasándoles la clave de cifrado como parámetro (nunca guardada
-- en Postgres).
-- ============================================================================

create table public.gde_credenciales (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  gde_usuario text not null,
  gde_pass_enc bytea not null,
  activo boolean not null default true,
  actualizado_en timestamptz not null default now()
);

alter table public.gde_credenciales enable row level security;
-- Sin policies a propósito: con RLS activado y cero policies, nadie del rol
-- authenticated/anon puede ver ni tocar ninguna fila.

revoke all on public.gde_credenciales from anon, authenticated;

create or replace function public.guardar_credencial_gde(
  p_usuario_id uuid,
  p_gde_usuario text,
  p_gde_pass text,
  p_clave text
) returns void
language sql
security definer
set search_path = public, extensions
as $$
  insert into public.gde_credenciales (usuario_id, gde_usuario, gde_pass_enc, activo, actualizado_en)
  values (p_usuario_id, p_gde_usuario, pgp_sym_encrypt(p_gde_pass, p_clave), true, now())
  on conflict (usuario_id) do update set
    gde_usuario = excluded.gde_usuario,
    gde_pass_enc = excluded.gde_pass_enc,
    activo = true,
    actualizado_en = now();
$$;

create or replace function public.leer_credencial_gde(
  p_usuario_id uuid,
  p_clave text
) returns table(gde_usuario text, gde_pass text)
language sql
security definer
set search_path = public, extensions
as $$
  select gde_usuario, pgp_sym_decrypt(gde_pass_enc, p_clave)
  from public.gde_credenciales
  where usuario_id = p_usuario_id and activo;
$$;

-- Solo devuelve un booleano (nunca la contraseña ni su versión cifrada) —
-- por eso es seguro dejarlo ejecutable por cualquier usuario autenticado.
-- El frontend lo usa para saber si mostrar la pantalla de "configurá tu
-- usuario de GDE".
create or replace function public.tengo_credenciales_gde()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists(select 1 from public.gde_credenciales where usuario_id = auth.uid());
$$;

revoke execute on function public.guardar_credencial_gde(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.leer_credencial_gde(uuid, text) from public, anon, authenticated;
grant execute on function public.guardar_credencial_gde(uuid, text, text, text) to service_role;
grant execute on function public.leer_credencial_gde(uuid, text) to service_role;
grant execute on function public.tengo_credenciales_gde() to authenticated;

-- ============================================================================
-- expedientes
-- ============================================================================

create table public.expedientes (
  id bigint generated always as identity primary key,
  usuario_id uuid references auth.users(id) on delete cascade, -- NULL = grupal (compartido)
  numero text not null,
  caratula text,
  fecha text,
  estado text,
  buzon text check (buzon in ('individual', 'grupal')), -- NULL = ya no está en ningún buzón
  codigo_tramite text,
  motivo text,
  usuario_anterior text,
  visto boolean not null default false,
  revisado boolean not null default false,
  tramitado_por text,
  actualizado_en timestamptz,
  creado_en timestamptz not null default now()
);

-- Índices únicos PARCIALES (no un UNIQUE compuesto normal: Postgres trata
-- NULL <> NULL, así que un UNIQUE(numero, usuario_id) común NO evitaría
-- duplicar filas grupales entre sí).
create unique index expedientes_numero_grupal_uidx
  on public.expedientes (numero) where usuario_id is null;

create unique index expedientes_numero_individual_uidx
  on public.expedientes (numero, usuario_id) where usuario_id is not null;

create index expedientes_usuario_idx on public.expedientes (usuario_id);
create index expedientes_buzon_idx on public.expedientes (buzon);

alter table public.expedientes enable row level security;

create policy exp_select on public.expedientes
  for select to authenticated
  using (usuario_id is null or usuario_id = auth.uid());

create policy exp_update on public.expedientes
  for update to authenticated
  using (usuario_id is null or usuario_id = auth.uid())
  with check (usuario_id is null or usuario_id = auth.uid());

-- Alta manual desde la app (equivalente al viejo POST /expedientes): solo
-- puede crear una fila propia, y nunca marcada como grupal.
create policy exp_insert_manual on public.expedientes
  for insert to authenticated
  with check (
    usuario_id = auth.uid()
    and (buzon is null or buzon = 'individual')
  );

-- Lockdown a nivel de columna: RLS es por fila, no alcanza para impedir que
-- alguien pise columnas que "son del backend" (numero, estado, buzon, etc.)
-- en una fila que sí puede ver/actualizar. Solo revisado/tramitado_por/visto
-- son editables desde el cliente; el resto lo escribe únicamente el backend
-- (service_role, que no está sujeto a estos grants).
revoke update on public.expedientes from authenticated;
grant update (revisado, tramitado_por, visto) on public.expedientes to authenticated;

-- ============================================================================
-- revisiones: log automático de la sincronización (solo lectura desde la app)
-- ============================================================================

create table public.revisiones (
  id bigint generated always as identity primary key,
  expediente_id bigint not null references public.expedientes(id) on delete cascade,
  observacion text,
  fecha timestamptz not null default now()
);

alter table public.revisiones enable row level security;

create policy revisiones_select on public.revisiones
  for select to authenticated
  using (
    exists (
      select 1 from public.expedientes e
      where e.id = revisiones.expediente_id
        and (e.usuario_id is null or e.usuario_id = auth.uid())
    )
  );
-- Sin policy de insert/update/delete para authenticated: solo service_role escribe.

-- ============================================================================
-- observaciones: notas manuales del usuario (edición/borrado permitidos,
-- colaborativas en el grupal, privadas en el individual)
-- ============================================================================

create table public.observaciones (
  id bigint generated always as identity primary key,
  expediente_id bigint not null references public.expedientes(id) on delete cascade,
  texto text not null,
  usuario_id uuid not null default auth.uid() references auth.users(id),
  fecha timestamptz not null default now(),
  editado_en timestamptz
);

alter table public.observaciones enable row level security;

create policy obs_select on public.observaciones
  for select to authenticated
  using (
    exists (
      select 1 from public.expedientes e
      where e.id = observaciones.expediente_id
        and (e.usuario_id is null or e.usuario_id = auth.uid())
    )
  );

create policy obs_insert on public.observaciones
  for insert to authenticated
  with check (
    usuario_id = auth.uid()
    and exists (
      select 1 from public.expedientes e
      where e.id = observaciones.expediente_id
        and (e.usuario_id is null or e.usuario_id = auth.uid())
    )
  );

-- Igual que el comportamiento actual de la app (cualquiera podía editar o
-- borrar cualquier observación, sin chequeo de dueño): en individual esto no
-- importa porque solo el dueño ve la fila; en grupal queda colaborativo,
-- como se pidió.
create policy obs_update on public.observaciones
  for update to authenticated
  using (
    exists (
      select 1 from public.expedientes e
      where e.id = observaciones.expediente_id
        and (e.usuario_id is null or e.usuario_id = auth.uid())
    )
  );

create policy obs_delete on public.observaciones
  for delete to authenticated
  using (
    exists (
      select 1 from public.expedientes e
      where e.id = observaciones.expediente_id
        and (e.usuario_id is null or e.usuario_id = auth.uid())
    )
  );

-- ============================================================================
-- sync_log: una fila por corrida de sincronización de cada persona
-- ============================================================================

create table public.sync_log (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  fecha timestamptz not null default now(),
  ok boolean not null,
  mensaje text
);

alter table public.sync_log enable row level security;

create policy sync_log_select on public.sync_log
  for select to authenticated
  using (usuario_id = auth.uid());
-- Sin insert/update/delete para authenticated: solo service_role escribe.
