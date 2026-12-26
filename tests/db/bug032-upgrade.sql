-- Disposable PostgreSQL only. Run after the first 12 migrations, before 000006.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() !~ '_test$' or inet_server_addr() <> '127.0.0.1'::inet
    or exists(select from public.notification_outbox) then raise exception 'empty loopback test DB required'; end if;
end $$;
insert into auth.users(id,email) values ('12345678-0000-4000-8000-000000000012','upgrade@example.invalid');
insert into public.notifications(recipient_id,type,title,message,is_read,read_at)
 values('12345678-0000-4000-8000-000000000012','system','Historic','Read',true,now());
insert into public.notification_outbox(event_type,recipient_user_id,delivery_channel,template_key,
  payload,idempotency_key,delivery_status,attempt_count,processed_at)
select 'assignment.graded','12345678-0000-4000-8000-000000000012','in_app','assignment_graded',
  '{"title":"Legacy","message":"Graded","notificationType":"assessment","actionUrl":"/dashboard"}',
  'assignment.graded:'||status||':12345678-0000-4000-8000-000000000012:in_app',
  status,case when status='accepted' then 1 else 0 end,case when status='accepted' then now() end
from (values ('pending'),('accepted')) as fixture(status);
create temporary table original as select * from public.notification_outbox;
\ir ../../supabase/migrations/20261226000006_bug032_notification_worker.sql
do $$ begin
  if exists(table original except table public.notification_outbox) then raise exception 'history changed'; end if;
end $$;
set role service_role;
select id,processing_token from public.claim_notification_outbox_batch(5,60) \gset
select public.finish_notification_delivery(:'id',:'processing_token','accepted',null,null,null);
reset role;
do $$ begin
  if (select count(*) from public.notification_outbox where delivery_status='accepted')<>2
     or (select count(*) from public.notifications where title='Legacy' and not is_read)<>1
     or (select count(*) from public.notifications where title='Historic' and is_read)<>1
     or exists(select * from original where delivery_status='accepted' except table public.notification_outbox)
  then raise exception 'upgrade failure'; end if;
end $$;
