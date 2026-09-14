-- GDE Tracker — extensiones sobre schema.sql.
-- Correr una sola vez, completo, DESPUÉS de haber corrido schema.sql en el
-- mismo proyecto Supabase.
--
-- Qué agrega y por qué:
--   - expedientes_resumen: vista que reemplaza el JOIN a mano que hacía
--     GET /expedientes en el backend Express viejo (cantidad de
--     observaciones + la última), para que el frontend la consuma directo.
--   - no_vistos(): reemplaza GET /notificaciones/no-vistos.
--   - sync_upsert_expediente() / sync_marcar_fuera_de_buzon(): la lógica de
--     aplicarSincronizacion() de gdeSync.js movida a Postgres, porque un
--     upsert plano de PostgREST no puede apuntar a un índice único PARCIAL
--     (expedientes_numero_grupal_uidx / expedientes_numero_individual_uidx),
--     así que la resolución de conflicto hay que hacerla acá adentro.
--   - FK observaciones.usuario_id -> perfiles.id: observaciones.usuario_id ya
--     referencia auth.users(id) (ver schema.sql), pero PostgREST solo puede
--     resolver un embed (`select("*, perfiles(nombre)")`) si hay una foreign
--     key DIRECTA entre las dos tablas del embed. Como perfiles.id es 1:1 con
--     auth.users.id (mismo trigger de alta), agregar esta segunda FK sobre la
--     misma columna es válido y habilita el embed que usa el frontend.

-- ============================================================================
-- expedientes_resumen
-- ============================================================================

create view public.expedientes_resumen
with (security_invoker = true)
as
select
  e.*,
  (select count(*) from public.observaciones o where o.expediente_id = e.id)
    as observaciones_cantidad,
  (select o.texto from public.observaciones o where o.expediente_id = e.id
    order by o.fecha desc limit 1) as ultima_observacion_texto,
  (select p.nombre from public.observaciones o
     join public.perfiles p on p.id = o.usuario_id
     where o.expediente_id = e.id
     order by o.fecha desc limit 1) as ultima_observacion_usuario
from public.expedientes e;

grant select on public.expedientes_resumen to authenticated;

-- ============================================================================
-- no_vistos(): cuenta expedientes no vistos agrupados por buzón, ya
-- filtrado por RLS de expedientes (security invoker = corre con los
-- privilegios y policies del que llama).
-- ============================================================================

create or replace function public.no_vistos()
returns jsonb
language sql
security invoker
stable
as $$
  select jsonb_build_object(
    'individual', coalesce(sum(cantidad) filter (where buzon = 'individual'), 0),
    'grupal', coalesce(sum(cantidad) filter (where buzon = 'grupal'), 0),
    'total', coalesce(sum(cantidad), 0)
  )
  from (
    select buzon, count(*) as cantidad
    from public.expedientes
    where visto = false and buzon in ('individual', 'grupal')
    group by buzon
  ) t;
$$;

grant execute on function public.no_vistos() to authenticated;

-- ============================================================================
-- sync_upsert_expediente(): upsert de una fila scrapeada de GDE, resolviendo
-- a mano contra el índice único parcial correcto según sea grupal o
-- individual. Devuelve si insertó o actualizó, y estado/buzón previos, para
-- que el backend decida si generar una fila en "revisiones" (mismo criterio
-- que procesarFila() en gdeSync.js: nuevo en el buzón / cambio de estado).
-- Solo service_role: el backend es el único que escribe expedientes.
-- ============================================================================

create or replace function public.sync_upsert_expediente(
  p_usuario_id uuid,
  p_buzon text,
  p_numero text,
  p_caratula text,
  p_fecha text,
  p_estado text,
  p_codigo_tramite text,
  p_motivo text,
  p_usuario_anterior text,
  out expediente_id bigint,
  out es_nuevo boolean,
  out estado_anterior text,
  out buzon_anterior text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario_id uuid := case when p_buzon = 'grupal' then null else p_usuario_id end;
  v_id bigint;
  v_estado_prev text;
  v_buzon_prev text;
begin
  if v_usuario_id is null then
    select e.id, e.estado, e.buzon into v_id, v_estado_prev, v_buzon_prev
    from public.expedientes e
    where e.numero = p_numero and e.usuario_id is null;
  else
    select e.id, e.estado, e.buzon into v_id, v_estado_prev, v_buzon_prev
    from public.expedientes e
    where e.numero = p_numero and e.usuario_id = v_usuario_id;
  end if;

  if v_id is null then
    insert into public.expedientes (
      usuario_id, numero, caratula, fecha, estado, buzon,
      codigo_tramite, motivo, usuario_anterior, visto, actualizado_en
    ) values (
      v_usuario_id, p_numero, p_caratula, p_fecha, p_estado, p_buzon,
      p_codigo_tramite, p_motivo, p_usuario_anterior, false, now()
    )
    returning public.expedientes.id into v_id;

    expediente_id := v_id;
    es_nuevo := true;
    estado_anterior := null;
    buzon_anterior := null;
  else
    update public.expedientes set
      caratula = p_caratula,
      fecha = p_fecha,
      estado = p_estado,
      buzon = p_buzon,
      codigo_tramite = p_codigo_tramite,
      motivo = p_motivo,
      usuario_anterior = p_usuario_anterior,
      actualizado_en = now()
    where id = v_id;

    expediente_id := v_id;
    es_nuevo := false;
    estado_anterior := v_estado_prev;
    buzon_anterior := v_buzon_prev;
  end if;
end;
$$;

revoke all on function public.sync_upsert_expediente(
  uuid, text, text, text, text, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.sync_upsert_expediente(
  uuid, text, text, text, text, text, text, text, text
) to service_role;

-- ============================================================================
-- sync_marcar_fuera_de_buzon(): réplica de la heurística de
-- gdeSync.js:264-277 — expedientes que ya no aparecieron en este sync se
-- consideran "fuera de buzón" (probablemente tramitado/resuelto/reasignado,
-- sin confirmación 100% confiable desde GDE todavía). Acotado a las filas
-- individuales del usuario que sincronizó + las grupales compartidas, nunca
-- toca filas individuales de otro usuario. Solo service_role.
-- ============================================================================

create or replace function public.sync_marcar_fuera_de_buzon(
  p_usuario_id uuid,
  p_numeros_vistos text[]
)
returns setof bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  for v_id in
    update public.expedientes
    set buzon = null, actualizado_en = now()
    where (usuario_id = p_usuario_id or usuario_id is null)
      and buzon is not null
      and not (numero = any(p_numeros_vistos))
    returning id
  loop
    insert into public.revisiones (expediente_id, observacion, fecha)
    values (
      v_id,
      'Ya no figura en ningún buzón de GDE: probablemente se tramitó, se pasó a otro usuario o se resolvió. Revisar en GDE para confirmar cómo.',
      now()
    );
    return next v_id;
  end loop;
end;
$$;

revoke all on function public.sync_marcar_fuera_de_buzon(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.sync_marcar_fuera_de_buzon(uuid, text[])
  to service_role;

-- ============================================================================
-- FK observaciones.usuario_id -> perfiles.id (ver nota arriba): habilita el
-- embed `observaciones.select("*, perfiles(nombre, email)")` que usa el
-- frontend para mostrar el nombre del autor de cada observación.
-- ============================================================================

alter table public.observaciones
  add constraint observaciones_usuario_id_perfiles_fkey
  foreign key (usuario_id) references public.perfiles(id);
