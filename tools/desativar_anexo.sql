-- Desativa quem saiu do anexo (produção / dump).
-- Carla, Edilson, Laura, Emanuel, Pedro Augusto

update operadores
set ativo = false,
    updated_at = now()
where ativo = true
  and (
    nome ilike '%carla%'
    or nome ilike '%edilson%'
    or nome ilike '%laura%'
    or nome ilike '%emanuel%'
    or nome ilike '%pedro augusto%'
    or usuario ilike '%carla%'
    or usuario ilike '%edilson%'
    or usuario ilike '%laura%'
    or usuario ilike '%emanuel%'
    or usuario ilike '%pedro.augusto%'
    or usuario ilike '%pedro_augusto%'
  );

select usuario, nome, ativo from operadores
where nome ilike '%carla%'
   or nome ilike '%edilson%'
   or nome ilike '%laura%'
   or nome ilike '%emanuel%'
   or nome ilike '%pedro%'
order by nome;
