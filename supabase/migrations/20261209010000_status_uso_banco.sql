-- Uso do banco para o menu Opções (admin). Limite padrão = 500 MB (plano Free Supabase).
create or replace function status_uso_banco()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  usado bigint := pg_database_size(current_database());
  limite bigint := 500 * 1024 * 1024;
  pct numeric;
begin
  pct := round((usado::numeric * 100) / nullif(limite, 0), 1);
  return json_build_object(
    'bytes', usado,
    'limite_bytes', limite,
    'pct', pct,
    'usado', pg_size_pretty(usado),
    'limite', pg_size_pretty(limite)
  );
end;
$$;

grant execute on function status_uso_banco() to anon, authenticated;
