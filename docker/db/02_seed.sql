-- Operador local de desenvolvimento (não é produção).
insert into operadores (usuario, nome, senha_hash, papel, ativo)
values (
  'admin.local',
  'Admin Local',
  crypt('admin123', gen_salt('bf')),
  'admin',
  true
)
on conflict (usuario) do nothing;

insert into configuracoes (chave, valor) values
  ('filas_unidas', 'T,C')
on conflict (chave) do update set valor = excluded.valor, updated_at = now();

grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
