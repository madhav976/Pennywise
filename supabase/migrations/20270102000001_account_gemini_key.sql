-- Only the authenticated PennyWise backend may manage Gemini credentials.
-- Names are unique in Vault. Rotating a key produces a fresh id so an older
-- connection test cannot mark its replacement as verified or resurrect it.
create extension if not exists supabase_vault with schema vault;

create function public.pennywise_gemini_key(
  p_owner uuid, p_action text, p_key text default null, p_expected_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  key_name text := 'pennywise:gemini:' || p_owner::text;
  key_id uuid;
  key_status text;
  value_text text;
begin
  if p_owner is null or p_action is null or p_action not in
    ('status','read','save','save_verified','verify','remove') then
    raise exception 'Invalid key operation';
  end if;
  if p_action not in ('status', 'read') then
    -- Serialize writes with each other and account deletion.
    perform 1 from auth.users where id = p_owner for update;
    if not found then raise exception 'Account not available'; end if;
  end if;

  if p_action in ('save', 'save_verified') then
    if p_key is null or length(p_key) not between 1 and 512 or p_key !~ '^[!-~]+$' then
      raise exception 'Invalid key format';
    end if;
    key_status := case when p_action = 'save_verified' then 'verified' else 'configured' end;
    delete from vault.secrets where name = key_name;
    perform vault.create_secret(p_key, key_name, key_status);
  elsif p_action = 'remove' then
    delete from vault.secrets where name = key_name;
    key_status := 'not_configured';
  elsif p_action = 'verify' then
    perform 1 from vault.secrets where name = key_name and id = p_expected_id;
    if not found then return jsonb_build_object('status','changed'); end if;
    perform vault.update_secret(p_expected_id, new_description := 'verified');
    key_status := 'verified';
  elsif p_action = 'read' then
    select s.id, s.decrypted_secret into key_id, value_text
      from vault.decrypted_secrets s where s.name = key_name;
    if found then
      return jsonb_build_object('id',key_id,'secret',value_text);
    end if;
    key_status := 'not_configured';
  else
    select description into key_status from vault.secrets where name = key_name;
  end if;
  return jsonb_build_object('status',coalesce(key_status,'not_configured'));
end;
$$;

revoke all on function public.pennywise_gemini_key(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.pennywise_gemini_key(uuid,text,text,uuid) to service_role;

create function public.pennywise_delete_gemini_key() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from vault.secrets where name = 'pennywise:gemini:' || old.id::text;
  return old;
end;
$$;

revoke all on function public.pennywise_delete_gemini_key() from public, anon, authenticated, service_role;
create trigger pennywise_cleanup_gemini_key after delete on auth.users
  for each row execute function public.pennywise_delete_gemini_key();
