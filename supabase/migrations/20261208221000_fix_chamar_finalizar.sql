-- Alinha chamar_senha ao comportamento original + chama_tv.
-- Recria finalizar_senha com p_dispensado (drop da assinatura antiga).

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
  local_nome text := '';
  n_guiches smallint := 0;
  v_guiche integer := p_guiche;
  quem text;
  atendente_nome text := '';
  primeiro text := '';
  hist_local text := '';
  primeira boolean := false;
  agora timestamptz;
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

  if alvo.status = 'resolvido' or alvo.hora_fim is not null then
    return json_build_object('ok', false, 'motivo', 'ja_finalizada');
  end if;

  if alvo.status = 'em_atendimento' and alvo.atendido_por is distinct from p_operador then
    select nome into quem from operadores where id = alvo.atendido_por;
    return json_build_object('ok', false, 'motivo', 'ja_chamada', 'com', coalesce(quem, 'outra pessoa'));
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

  select coalesce(nome, '') into atendente_nome from operadores where id = p_operador;
  primeiro := split_part(trim(atendente_nome), ' ', 1);
  hist_local := coalesce(local_nome, '');
  if v_guiche is not null then
    hist_local := hist_local || ' · guichê ' || v_guiche::text;
  end if;

  agora := coalesce(p_hora, timezone('utc', now()));

  if alvo.status is distinct from 'em_atendimento' then
    primeira := true;
    update senhas
    set status = 'em_atendimento',
        hora_inicio = coalesce(hora_inicio, agora),
        hora_atendimento = coalesce(hora_atendimento, agora),
        hora_fim = null,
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

drop function if exists finalizar_senha(uuid, uuid, uuid, text);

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

grant execute on function finalizar_senha(uuid, uuid, uuid, text, boolean) to anon, authenticated;
