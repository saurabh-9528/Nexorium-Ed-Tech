-- Apply after 000005 with the worker paused. No historical rows rewritten.
begin;
revoke all on public.notification_outbox from public, anon, authenticated;
create index if not exists idx_notification_outbox_expiry on public.notification_outbox(locked_until)
  where delivery_status='processing';

create or replace function public.enqueue_notification_deliveries(p_entries jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) not between 1 and 100 then
    raise exception 'invalid batch';
  end if;
  if exists (select from jsonb_array_elements(p_entries) e
    where not exists(select from public.profiles p where p.id=(e->>'recipient_user_id')::uuid and p.is_active)
      or octet_length((e->'payload')::text)>8192
      or coalesce((e->>'max_attempts')::int,5) not between 1 and 5) then
    raise exception 'invalid delivery';
  end if;
  insert into public.notification_outbox(event_type,recipient_user_id,delivery_channel,template_key,payload,
    idempotency_key,max_attempts,next_attempt_at)
  select event_type,recipient_user_id,delivery_channel,template_key,payload,idempotency_key,
    coalesce(max_attempts,5),coalesce(next_attempt_at,now())
  from jsonb_to_recordset(p_entries) as e(event_type text,recipient_user_id uuid,delivery_channel text,
    template_key text,payload jsonb,idempotency_key text,max_attempts integer,next_attempt_at timestamptz)
  order by idempotency_key on conflict (idempotency_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.notification_delivery_status(p_key text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',id,'status',delivery_status,'attempts',attempt_count)
  from public.notification_outbox where idempotency_key=p_key
$$;

-- Expired pre-send work can be recovered. A provider request may already
-- have left the process once DISPATCH_STARTED commits. Quarantine it.
create or replace function public.claim_notification_outbox_batch(
  p_batch_size integer default 20, p_lease_seconds integer default 60)
returns setof public.notification_outbox language plpgsql security definer set search_path='' as $$
begin
  return query
  with due as (
    select id, (attempt_count>=least(max_attempts,5) or
      coalesce(last_error_code='DISPATCH_STARTED',false)) as stop
    from public.notification_outbox
    where (delivery_status in ('pending','retry_scheduled') and next_attempt_at<=now())
       or (delivery_status='processing' and locked_until<=now())
    order by next_attempt_at,created_at,id
    limit greatest(1,least(coalesce(p_batch_size,20),100)) for update skip locked
  ), changed as (
    update public.notification_outbox o set
      delivery_status=case when d.stop then 'failed' else 'processing' end,
      processed_at=case when d.stop then now() end,
      last_error_code=case when o.last_error_code='DISPATCH_STARTED' then 'OUTCOME_UNKNOWN'
        when d.stop then 'RETRY_EXHAUSTED' end,
      attempt_count=o.attempt_count+case when d.stop then 0 else 1 end,
      processing_token=case when not d.stop then gen_random_uuid() end,
      locked_until=case when not d.stop then now()+make_interval(secs=>greatest(5,least(coalesce(p_lease_seconds,60),600))) end
    from due d where o.id=d.id returning o.*
  ) select * from changed where delivery_status='processing';
end $$;

create or replace function public.begin_notification_email(p_id uuid,p_token uuid)
returns text language plpgsql security definer set search_path='' as $$
declare address text;
begin
  update public.notification_outbox o set last_error_code='DISPATCH_STARTED'
  from public.profiles p where p.id=o.recipient_user_id and p.is_active and nullif(trim(p.email),'') is not null
    and o.id=p_id and o.processing_token=p_token and o.delivery_channel='email'
    and o.delivery_status='processing' and o.locked_until>clock_timestamp()
    and o.last_error_code is distinct from 'DISPATCH_STARTED'
  returning p.email into address;
  if not found and exists(select from public.notification_outbox where id=p_id and processing_token=p_token
    and last_error_code='DISPATCH_STARTED') then raise exception 'dispatch already reserved'; end if;
  return address;
end $$;

create or replace function public.finish_notification_delivery(p_id uuid,p_token uuid,p_status text,
  p_code text,p_message_id text,p_next timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare job public.notification_outbox;
begin
  select * into job from public.notification_outbox where id=p_id and processing_token=p_token
    and delivery_status='processing' for update;
  if not found or job.locked_until is null or job.locked_until<=clock_timestamp() then return false; end if;
  if p_status is null or p_status not in ('accepted','failed','skipped','retry_scheduled')
     or (p_status='retry_scheduled' and (job.attempt_count>=least(job.max_attempts,5)
       or p_next is null or p_code is distinct from 'PROVIDER_TEMP_FAILURE'))
     or (p_status='accepted' and job.delivery_channel='email' and job.last_error_code is distinct from 'DISPATCH_STARTED')
     or (p_status='accepted' and p_code is not null)
     or (p_status<>'accepted' and (p_code is null or p_code !~ '^[A-Z_]{1,64}$')) then
    raise exception 'invalid transition';
  end if;
  if job.delivery_channel='in_app' and p_status='accepted' then
    if not exists(select from public.profiles where id=job.recipient_user_id and is_active) then
      raise exception 'inactive recipient';
    end if;
    insert into public.notifications(recipient_id,type,title,message,action_url)
      values(job.recipient_user_id,coalesce(job.payload->>'notificationType','system'),
        job.payload->>'title',job.payload->>'message',job.payload->>'actionUrl');
  end if;
  update public.notification_outbox set delivery_status=p_status,processing_token=null,locked_until=null,
    processed_at=case when p_status<>'retry_scheduled' then now() end,
    provider_message_id=case when p_status='accepted' then p_message_id end,last_error_code=p_code,
    next_attempt_at=case when p_status='retry_scheduled' then greatest(p_next,
      now()+make_interval(secs=>(array[60,300,900,3600])[job.attempt_count])) else next_attempt_at end
    where id=job.id;
  return true;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.enqueue_notification_deliveries(jsonb)'::regprocedure,
    'public.notification_delivery_status(text)'::regprocedure,
    'public.claim_notification_outbox_batch(integer,integer)'::regprocedure,
    'public.begin_notification_email(uuid,uuid)'::regprocedure,
    'public.finish_notification_delivery(uuid,uuid,text,text,text,timestamptz)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    execute format('grant execute on function %s to service_role',f);
  end loop;
end $$;
commit;
