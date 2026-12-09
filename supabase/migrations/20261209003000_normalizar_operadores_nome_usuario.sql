-- Nome sempre MAIÚSCULO; usuário sempre minúsculo.
create or replace function operadores_normalizar()
returns trigger
language plpgsql
as $$
begin
  new.usuario := lower(trim(coalesce(new.usuario, '')));
  new.nome := upper(trim(coalesce(new.nome, '')));
  return new;
end;
$$;

drop trigger if exists trg_operadores_normalizar on operadores;
create trigger trg_operadores_normalizar
before insert or update of usuario, nome on operadores
for each row
execute function operadores_normalizar();

update operadores
set usuario = lower(trim(usuario)),
    nome = upper(trim(nome)),
    updated_at = now()
where usuario is distinct from lower(trim(usuario))
   or nome is distinct from upper(trim(nome));

create or replace function criar_operador(p_usuario text, p_nome text, p_senha text, p_papel text default 'operador')
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  novo operadores%rowtype;
begin
  insert into operadores (usuario, nome, senha_hash, papel)
  values (lower(trim(p_usuario)), upper(trim(p_nome)), crypt(p_senha, gen_salt('bf')), p_papel)
  returning * into novo;

  return json_build_object(
    'id', novo.id,
    'usuario', novo.usuario,
    'nome', novo.nome,
    'papel', novo.papel,
    'ativo', novo.ativo,
    'created_at', novo.created_at
  );
end;
$$;

grant execute on function criar_operador(text, text, text, text) to anon, authenticated;
