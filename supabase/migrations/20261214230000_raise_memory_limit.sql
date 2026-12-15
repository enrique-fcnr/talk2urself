-- The clone answers from every memory returned here, so the old limit of 200 was also the limit of what it could remember:
-- past it, the oldest facts silently left the conversation. Raised to 500. Only the two limits change; no data is touched.
-- "create or replace" keeps the function's existing permissions (service_role only).
begin;
create or replace function public.talk_load_context_v2(p_user_id uuid, p_embedding extensions.vector(1536) default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  insert into public.talk_profiles(user_id) values(p_user_id) on conflict do nothing;
  select jsonb_build_object('summary', p.summary, 'version', p.version,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key',c.key,'label',c.label,'description',c.description,'color',c.color) order by c.key)
      from public.talk_categories c where c.user_id = p_user_id), '[]'::jsonb),
    -- Inspeção mostra fatos individuais; no prompt, o perfil básico fica pequeno.
    'profile', coalesce((select jsonb_agg(to_jsonb(f) - 'embedding' - 'user_id' - 'active' order by f.created_at)
      from (select m.* from public.talk_memories m where m.user_id = p_user_id and m.active
        and (p_embedding is null or m.category_key in ('identity','speaking_preferences','expressions','reasoning_style') or m.status = 'declined')
        order by m.created_at desc limit 500) f), '[]'::jsonb),
    'relevant', coalesce((select jsonb_agg(to_jsonb(f) - 'embedding' - 'user_id' - 'active') from
      (select m.* from public.talk_memories m where m.user_id = p_user_id and m.active and m.status = 'known'
        and p_embedding is not null and 1 - (m.embedding operator(extensions.<=>) p_embedding) >= .35
        order by m.embedding operator(extensions.<=>) p_embedding limit 12) f), '[]'::jsonb),
    -- Chaves e valores para reconhecer repetição/correção; vetores não vão para o modelo.
    'catalog', coalesce((select jsonb_agg(jsonb_build_object('slot',f.slot,'value',f.value,'category',f.category_key,'status',f.status)) from
      (select m.* from public.talk_memories m where m.user_id = p_user_id and m.active order by m.created_at desc limit 500) f), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('user_text',r.user_text,'assistant_text',r.assistant_text) order by r.sequence) from
      (select t.* from public.talk_turns t where t.user_id = p_user_id order by t.sequence desc limit 10) r), '[]'::jsonb)
  ) into result from public.talk_profiles p where p.user_id = p_user_id;
  return result;
end $$;
notify pgrst,'reload schema';
commit;
