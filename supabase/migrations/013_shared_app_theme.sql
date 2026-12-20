begin;

create table least_count.app_settings (
  id boolean primary key default true check (id),
  app_background text not null default '#0b1f17',
  app_accent text not null default '#f5c451',
  constraint app_settings_background_hex check (app_background ~ '^#[0-9A-Fa-f]{6}$'),
  constraint app_settings_accent_hex check (app_accent ~ '^#[0-9A-Fa-f]{6}$')
);

insert into least_count.app_settings (id)
values (true);

alter table least_count.app_settings enable row level security;

create policy app_settings_read_active_users on least_count.app_settings
  for select to authenticated
  using (exists (
    select 1
    from least_count.profiles p
    where p.id = auth.uid() and not p.is_disabled
  ));

create policy app_settings_admin_update on least_count.app_settings
  for update to authenticated
  using (least_count.is_admin())
  with check (least_count.is_admin());

revoke all on least_count.app_settings from public, anon, authenticated;
grant select, update on least_count.app_settings to authenticated;

do $$
begin
  alter publication supabase_realtime add table least_count.app_settings;
exception
  when duplicate_object then null;
end
$$;

notify pgrst, 'reload schema';
commit;
