-- Observação vira historinha (JSON). Limite maior para várias entradas.
alter table senhas drop constraint if exists senhas_observacao_len;
alter table senhas add constraint senhas_observacao_len check (char_length(observacao) <= 8000);
