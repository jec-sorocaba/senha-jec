-- Pedido Flávia (08/12): chama_tv nos tipos, desfecho dispensado, chat simples.

alter table tipos_atendimento
  add column if not exists chama_tv boolean not null default true;

update tipos_atendimento
set chama_tv = false
where codigo = 'geral';

alter table senhas
  add column if not exists dispensado boolean not null default false;

alter table operadores
  add column if not exists online_em timestamptz;

create table if not exists chat_mensagens (
  id uuid primary key default gen_random_uuid(),
  de uuid not null references operadores (id) on delete cascade,
  para uuid references operadores (id) on delete cascade,
  texto text not null,
  created_at timestamptz not null default now(),
  constraint chat_mensagens_texto_len check (char_length(texto) >= 1 and char_length(texto) <= 500)
);

create index if not exists chat_mensagens_created_idx on chat_mensagens (created_at desc);
create index if not exists chat_mensagens_para_idx on chat_mensagens (para, created_at desc);
create index if not exists chat_mensagens_de_idx on chat_mensagens (de, created_at desc);

alter table chat_mensagens enable row level security;
drop policy if exists chat_mensagens_publico on chat_mensagens;
create policy chat_mensagens_publico on chat_mensagens for all using (true) with check (true);

alter table chat_mensagens replica identity full;
do $$
begin
  begin
    alter publication supabase_realtime add table chat_mensagens;
  exception when duplicate_object then null;
  end;
end $$;

-- finalizar_senha ganha p_dispensado (mesmo desfecho resolvido; marca estatística).
create or replace function finalizar_senha(
  p_id uuid,
  p_operador uuid,
  p_tipo_id uuid default null,
  p_observacao text default null,
  p_dispensado boolean default false
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  alvo senhas%rowtype;
  eh_admin boolean;
  destino uuid;
  origem_nome text;
  destino_nome text;
  obs_nova text;
  obs_hist text;
begin
  if p_operador is null then
    return json_build_object('ok', false, 'motivo', 'sem_operador');
  end if;

  select * into alvo from senhas where id = p_id for update;
  if not found then
    return json_build_object('ok', false, 'motivo', 'nao_encontrada');
  end if;

  if alvo.data is distinct from (timezone('America/Sao_Paulo', now()))::date then
    return json_build_object('ok', false, 'motivo', 'outro_dia');
  end if;

  if alvo.status is distinct from 'em_atendimento' then
    return json_build_object('ok', false, 'motivo', 'nao_em_atendimento');
  end if;

  select exists (
    select 1 from operadores
    where id = p_operador and papel = 'admin' and ativo = true
  ) into eh_admin;

  if alvo.atendido_por is distinct from p_operador and not eh_admin then
    return json_build_object('ok', false, 'motivo', 'nao_e_sua');
  end if;

  obs_nova := nullif(left(trim(coalesce(p_observacao, '')), 200), '');
  obs_hist := coalesce(alvo.observacao, '');
  destino := coalesce(p_tipo_id, alvo.tipo_id);

  if destino is distinct from alvo.tipo_id then
    select t.nome into destino_nome from tipos_atendimento t where t.id = destino and t.ativo = true;
    if destino_nome is null then
      return json_build_object('ok', false, 'motivo', 'tipo_invalido');
    end if;
    select t.nome into origem_nome from tipos_atendimento t where t.id = alvo.tipo_id;

    insert into historico_chamadas (senha_id, tipo_id, chamado_por, local)
    values (
      alvo.id,
      alvo.tipo_id,
      p_operador,
      'Encaminhado de ' || coalesce(origem_nome, '?') || ' para ' || destino_nome
        || case when obs_nova is not null then ' · ' || obs_nova else '' end
    );

    update senhas
    set tipo_id = destino,
        status = 'na_fila',
        hora_atendimento = null,
        hora_inicio = null,
        hora_fim = null,
        hora_encaminhamento = timezone('utc', now()),
        atendido_por = null,
        dispensado = false,
        observacao = obs_hist,
        updated_by = p_operador
    where id = p_id
    returning * into alvo;

    return json_build_object('ok', true, 'encaminhou', true, 'senha', row_to_json(alvo));
  end if;

  update senhas
  set status = 'resolvido',
      hora_fim = timezone('utc', now()),
      atendido_por = p_operador,
      dispensado = coalesce(p_dispensado, false),
      observacao = obs_hist,
      updated_by = p_operador
  where id = p_id
  returning * into alvo;

  return json_build_object('ok', true, 'encaminhou', false, 'dispensado', coalesce(p_dispensado, false), 'senha', row_to_json(alvo));
end;
$$;

-- chamar_senha: só publica no painel se o tipo tiver chama_tv.
create or replace function chamar_senha(
  p_id uuid,
  p_operador uuid,
  p_hora timestamptz default null,
  p_guiche integer default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  alvo senhas%rowtype;
  eh_admin boolean;
  primeira boolean := false;
  local_nome text := '';
  n_guiches smallint := 0;
  v_guiche integer := p_guiche;
  hist_local text;
  primeiro text := '';
  publica_tv boolean := true;
begin
  if p_operador is null then
    return json_build_object('ok', false, 'motivo', 'sem_operador');
  end if;

  select * into alvo from senhas where id = p_id for update;
  if not found then
    return json_build_object('ok', false, 'motivo', 'nao_encontrada');
  end if;

  if alvo.data is distinct from (timezone('America/Sao_Paulo', now()))::date then
    return json_build_object('ok', false, 'motivo', 'outro_dia');
  end if;

  select exists (
    select 1 from operadores
    where id = p_operador and papel = 'admin' and ativo = true
  ) into eh_admin;

  if alvo.status = 'em_atendimento' and alvo.atendido_por is distinct from p_operador and not eh_admin then
    return json_build_object(
      'ok', false,
      'motivo', 'ja_chamada',
      'com', (select nome from operadores where id = alvo.atendido_por)
    );
  end if;

  if alvo.status = 'resolvido' then
    return json_build_object('ok', false, 'motivo', 'ja_finalizada');
  end if;

  select coalesce(t.nome, ''), coalesce(t.guiches, 0), coalesce(t.chama_tv, true)
    into local_nome, n_guiches, publica_tv
    from tipos_atendimento t
    where t.id = alvo.tipo_id;

  if n_guiches > 0 then
    if v_guiche is null or v_guiche < 1 or v_guiche > n_guiches then
      return json_build_object('ok', false, 'motivo', 'sem_guiche');
    end if;
  else
    v_guiche := null;
  end if;

  hist_local := coalesce(local_nome, '');
  if v_guiche is not null then
    hist_local := hist_local || ' · guichê ' || v_guiche::text;
  end if;

  select split_part(coalesce(nome, ''), ' ', 1) into primeiro
  from operadores where id = p_operador;

  if alvo.status is distinct from 'em_atendimento' or alvo.atendido_por is distinct from p_operador then
    primeira := true;
    update senhas
    set hora_atendimento = coalesce(p_hora, timezone('utc', now())),
        hora_inicio = coalesce(hora_inicio, timezone('utc', now())),
        status = 'em_atendimento',
        atendido_por = p_operador,
        updated_by = p_operador
    where id = p_id
    returning * into alvo;
  else
    update senhas
    set updated_by = p_operador
    where id = p_id
    returning * into alvo;
  end if;

  insert into historico_chamadas (senha_id, tipo_id, chamado_por, local)
  values (alvo.id, alvo.tipo_id, p_operador, hist_local);

  if publica_tv then
    insert into painel_chamadas (
      data, numero, preferencial, tipo_id, senha_id, origem, chamado_por,
      guiche, requisitante, atendente, local_nome
    )
    values (
      alvo.data, alvo.numero, alvo.preferencial, alvo.tipo_id, alvo.id, 'tipo', p_operador,
      v_guiche, coalesce(alvo.nome, ''), primeiro, coalesce(local_nome, '')
    );
  end if;

  return json_build_object('ok', true, 'primeira', primeira, 'senha', row_to_json(alvo));
end;
$$;
