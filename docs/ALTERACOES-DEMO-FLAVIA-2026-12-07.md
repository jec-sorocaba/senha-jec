# Alterações da demo Flávia — 07/12/2026

Documento de trabalho para a apresentação de **amanhã** e, se aprovado, para **levar o mesmo pacote ao GitHub / produção**.

Escopo: tudo feito **desde que o sistema subiu no Docker local**, neste PC (`C:\Users\dbixpo\Documents\GitHub\senha-jec`).  
**Ainda não foi commitado / pushed** para o remoto (org `jec-sorocaba` / Pages).

Cache atual da interface: **`v141`** (`index.html` + `sw.js`).

## 8. Pedidos extras da Flávia (08/12/2026) — mesmo pacote para produção

| Item | O que foi feito |
|---|---|
| Operadores | Botões **Editar** e **Excluir**; admin **não** exclui |
| Senha geral × TV | Tipo ganha `chama_tv` (Senha geral default **off**); Chamar na recepção só publica na TV se ligado |
| Scroll | Polling preserva posição da planilha / app (não joga pro topo) |
| UI Senha geral / fila | Sem título nem texto longo; guichê + Ver tudo à direita; obs auto-altura; **legenda no rodapé** |
| TV | Mostra o **nome** além da senha |
| Dispensado | Botão ao lado de Finalizar; `senhas.dispensado`; dashboard separa Finalizou × Dispensado |
| Chat | Balão 💬 canto inferior direito: canal geral + DM, online, emojis |

### Migrations novas deste pedido

- `20261208220000_flavia_chama_tv_dispensado_chat.sql`
- `20261208221000_fix_chamar_finalizar.sql`

Aplicar **depois** das migrations de 07/12, nesta ordem.

---

## 1. Infra local (Docker)

| Item | Detalhe |
|---|---|
| Compose | `docker-compose.yml` — Postgres `senha-jec-db` na porta **5435**, app `senha-jec-app` na **8765** |
| App | `Dockerfile` + `tools/servidor_local.py` (Flask estático + API estilo PostgREST) |
| Init DB | `docker/db/00_roles.sql` → `supabase/schema.sql` → `docker/db/02_seed.sql` |
| Dependências | `requirements.txt` |
| Mídia TV | `media/tv-loops/*.mp4` — 5 loops de natureza (Mixkit); revezam a cada **40 min** (sem YouTube na demo) |
| Ops | `tools/desativar_anexo.sql` (desativa operadores que saíram — **ainda não rodado em produção**) |

**URL local típica:** `http://localhost:8765`  
**Login demo usado:** `diego.bispo` (senha = CPF cadastrado no seed/dump local).

---

## 2. Banco de dados (migrations novas de hoje)

Arquivos em `supabase/migrations/` (também refletidos em `supabase/schema.sql` onde couber):

| Migration | O que faz |
|---|---|
| `20261207180000_finalizar_conta_atendido.sql` | `finalizar_senha` passa a manter/gravar **`atendido_por`** de quem finalizou → **produção/contagem só conta finalizado de verdade**, não só “chamou”. |
| `20261207190000_obs_historico.sql` | Sobe limite de `senhas.observacao` para **8000** chars (histórico JSON de várias entradas). |
| `20261207193000_finalizar_preserva_obs.sql` | `finalizar_senha` **não trunca** o histórico de observações ao finalizar/encaminhar. |
| `20261207200000_nao_respondeu_so_fila.sql` | `nao_respondeu_senha` **só devolve à fila** (`na_fila`); **não auto-chama** a próxima. Quem chama o próximo é o botão **Chamar próximo**. |

### Config / seed relevantes

- Chave `configuracoes.filas_unidas` — valor vazio = unificação **desligada**; ex. `T,C` = Triagem+Consulta unificadas.
- Seed Docker (`docker/db/02_seed.sql`) pode nascer com `T,C`; o que vale na demo é o valor **atual no banco** (a tela de config agora reflete o banco de verdade).

### Ops (produção / dump — pendente)

- `tools/desativar_anexo.sql` — desativa Carla, Edilson, Laura, Emanuel, Pedro Augusto (por nome/usuário).

---

## 3. Interface e comportamento (JS/CSS/HTML)

### Preferencial

- Um único botão **P** (badge), depois do nome / na senha.
- Ícone collage PNG antigo deixou de ser o caminho principal da UX.

### Observações (histórico)

- Campo vira **linha do tempo** (JSON em `senhas.observacao`): texto + **quem** + **quando** + **local** (Triagem, Consulta, Senha geral…).
- Na planilha: **não** fica mais embaixo do nome.
- Nova coluna **Observação**: mostra só a **última** (truncada); hover (igual horário) mostra **todas**; chip com quantidade se > 1.
- Recepção também grava obs com local `Senha geral`.
- No formulário de atendimento continua o histórico completo + “nova observação”.

### Fila unificada (Triagem + Consulta)

- Config admin: interruptor **Ligar fila unificada** + checkboxes dos tipos (mín. 2).
- **Não cria aba nova** — as abas T e C existentes mostram a **mesma espera**, por ordem de chegada; o tipo da senha continua T/C.
- Contagem / “Chamar próximo” respeitam a união quando ligada.
- **Bug corrigido:** ao reabrir Configurações, a UI lia `""` do banco e forçava `T,C` na tela. Agora espelha o valor salvo.

### Contagem / produção

- Conta atendimento **finalizado** (com `atendido_por` de quem finalizou), não só chamada.

### Não respondeu

- Fluxo desejado pela Flávia: aperta → senha **volta para a fila** para chamar de novo.
- Banco: sem auto-chamar próximo.
- Front: força blur + redesenho (antes podia “ficar aberto” porque o foco no form bloqueava o redraw).
- Coluna **Chamado**: se voltou à fila e `hora_atendimento` está limpa, mostra o **horário da última entrada do histórico** (em vez de só `—`), mantendo o chip `Nx` e o tooltip.

### Guichê

- Select de guichê incluído em `estaEditando()` para o polling local (~2,5 s) **não fechar** o dropdown no meio da escolha.

### TV

- Fala o **nome** na chamada.
- Fundo local: pasta `media/tv-loops/` com **5** clips curtos de natureza (cachoeira, lago, cabana na neve, riacho, floresta/cabanas). Cada um em loop; **revezam a cada 40 minutos** (pelo relógio do aparelho). Sem depender de YouTube na demo.
- A rosa/flor antiga (`media/fundo-tv.mp4`) foi removida.
- **Fala da TV (queixa da Flávia):** se a voz neural (Piper/rede) demorar ou falhar, cai automaticamente nas **vozes do aparelho** (Google/Microsoft pt-BR e outras candidatas). Se a fala “travar”, um watchdog libera a fila. Corrigido bug do Chrome (`cancel` + fala silenciosa engolia o áudio). Ao abrir a TV, banner **“Clique aqui para ativar o som”** (obrigatório no Chrome). Bip curto na chamada se a fala falhar de vez.

### Planilha / CSS

- Cor da linha (`aguardando` rosa etc.) ia até o botão e parava: `display:flex` no `<td>` da ação quebrava `table-cell`. Corrigido; fundo também no `tr`.

### Cache PWA

- Bumps sucessivos até **`senha-jec-v137`**.

---

## 4. Arquivos tocados hoje (checklist para commit futuro)

### Novos (não versionados ainda no remoto)

- `Dockerfile`
- `docker-compose.yml`
- `docker/db/00_roles.sql`
- `docker/db/02_seed.sql`
- `requirements.txt`
- `media/tv-loops/` (5× mp4 + `CREDITOS.txt`)
- `supabase/migrations/20261207180000_finalizar_conta_atendido.sql`
- `supabase/migrations/20261207190000_obs_historico.sql`
- `supabase/migrations/20261207193000_finalizar_preserva_obs.sql`
- `supabase/migrations/20261207200000_nao_respondeu_so_fila.sql`
- `tools/desativar_anexo.sql`
- `docs/ALTERACOES-DEMO-FLAVIA-2026-12-07.md` (este arquivo)

### Modificados

- `js/app.js` — unificação, obs histórico/coluna, não respondeu, guichê/editando, contagem, config filas
- `js/tv.js` — nome + vídeo local
- `css/app.css` / `css/tv.css` — coluna obs, linha/cor, TV
- `index.html` / `sw.js` — cache `v137`
- `supabase/schema.sql` — funções/constraints alinhadas às migrations
- `tools/servidor_local.py` — suporte Docker/API local (se houver diffs)

---

## 5. O que apresentar amanhã (roteiro rápido)

1. **Preferencial** = um **P** só.  
2. **Obs** na recepção e no atendimento → histórico com quem/quando/local; na lista, coluna com última + hover.  
3. **Config → Unificar filas** liga/desliga; T e C mostram a mesma espera (sem aba extra); reabrir config mostra o que está no banco.  
4. **Finalizar** conta na produção; só chamar não basta.  
5. **Não respondeu** → volta à fila; **Chamado** mostra último horário + `Nx`.  
6. **TV** fala nome + vídeo de fundo.  
7. Guichê não “pisca” fechando sozinho.

---

## 6. Depois da aprovação — levar ao GitHub / produção

Ordem sugerida (quando pedir):

1. **Commit** neste repo com mensagem clara (Docker + demo Flávia), **sem** secrets (`.env`, CPF, hashes).  
2. **Push** para o remoto da org (`jec-sorocaba/senha-jec`) e Pages (`jec-sorocaba.github.io/senha-jec`).  
3. No **Supabase de produção**, aplicar nesta ordem:
   - `20261207180000_finalizar_conta_atendido.sql`
   - `20261207190000_obs_historico.sql`
   - `20261207193000_finalizar_preserva_obs.sql`
   - `20261207200000_nao_respondeu_so_fila.sql`
4. Rodar `tools/desativar_anexo.sql` se ainda fizer sentido no dump real.  
5. Conferir `configuracoes.filas_unidas` (ligar `T,C` só se a Flávia quiser unificado em produção).  
6. Hard refresh / novo cache PWA na TV e nos PCs do balcão.

### Atenção produção

- README antigo ainda diz que **Não respondeu** “chama a próxima” — isso mudou; atualizar README/Como funciona no mesmo PR.  
- Observações antigas em texto puro continuam legíveis (viram 1 entrada no histórico).  
- `nao_respondeu` agora **não** chama automático: treinar o balcão a usar **Chamar próximo**.

---

## 7. Estado do git (neste momento)

- Branch de trabalho local com muitos `M` e `??` listados na seção 4.  
- Últimos commits remotos anteriores são da linha de TV/voz/ordem (antes deste pacote Docker/demo).  
- **Não fazer push** até a Flávia validar e haver pedido explícito.

---

*Gerado para uso interno da demo · 07/12/2026*
