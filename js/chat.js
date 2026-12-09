/* Chat simples do balcão: canal geral + DM, presença, alerta visual/sonoro. */
const CHAT_EMOJI = ["😀", "😂", "😍", "👍", "🙏", "👏", "🔥", "❤️", "✅", "⏳", "🚨", "☕", "📌", "👋", "😢", "🎉"];
const CHAT_ONLINE_MS = 90 * 1000;
const CHAT_MUTE_KEY = "senha-jec-chat-mute";
const CHAT_VISTO_PREFIX = "senha-jec-chat-visto:";

let chatAberto = false;
let chatDestino = null; // null = geral
let chatTimer = 0;
let chatPresencaTimer = 0;
let chatMsgs = [];
let chatTodas = [];
let chatEmojisAbertos = false;
let chatVisto = Object.create(null); // thread -> ISO last seen
let chatNaoLidasPorThread = Object.create(null);
let chatBaselineOk = false;
let chatListenersOk = false;
let chatUltimoAlertaId = "";
let chatAudioCtx = null;
let chatMudo = localStorage.getItem(CHAT_MUTE_KEY) === "1";
let chatAguardandoEscolha = false;

function chatOnline(op) {
  if (!op?.online_em) return false;
  return Date.now() - new Date(op.online_em).getTime() < CHAT_ONLINE_MS;
}

function chatOperadoresVisiveis() {
  return (operadores || [])
    .filter((o) => o.ativo && o.id !== sessao?.id)
    .sort((a, b) => {
      const na = chatNaoLidasPorThread[a.id] || 0;
      const nb = chatNaoLidasPorThread[b.id] || 0;
      return nb - na || Number(chatOnline(b)) - Number(chatOnline(a)) || String(a.nome).localeCompare(String(b.nome), "pt");
    });
}

function chatThreadDeMsg(m) {
  if (!m?.para) return "";
  if (m.para === sessao?.id) return m.de || "";
  if (m.de === sessao?.id) return m.para || "";
  return null;
}

function chatMsgsDaThread(destino) {
  if (!destino) return chatTodas.filter((m) => !m.para);
  return chatTodas.filter((m) =>
    (m.de === sessao.id && m.para === destino)
    || (m.de === destino && m.para === sessao.id)
  );
}

function chatContarNaoLidas() {
  const por = Object.create(null);
  let total = 0;
  for (const m of chatTodas) {
    if (!m || m.de === sessao?.id) continue;
    const thread = chatThreadDeMsg(m);
    if (thread == null) continue;
    if (chatAberto && (destinoAtual() === thread)) continue;
    const visto = chatVisto[thread] || "";
    if (visto && String(m.created_at) <= String(visto)) continue;
    por[thread] = (por[thread] || 0) + 1;
    total += 1;
  }
  chatNaoLidasPorThread = por;
  return total;
}

function destinoAtual() {
  return chatDestino || "";
}

function chatChaveVisto() {
  return sessao?.id ? `${CHAT_VISTO_PREFIX}${sessao.id}` : "";
}

function chatCarregarVisto() {
  chatVisto = Object.create(null);
  const chave = chatChaveVisto();
  if (!chave) return;
  try {
    const bruto = localStorage.getItem(chave);
    const obj = bruto ? JSON.parse(bruto) : null;
    if (!obj || typeof obj !== "object") return;
    for (const [thread, quando] of Object.entries(obj)) {
      if (typeof quando === "string" && quando) chatVisto[thread] = quando;
    }
  } catch {
    /* ok */
  }
}

function chatSalvarVisto() {
  const chave = chatChaveVisto();
  if (!chave) return;
  try {
    localStorage.setItem(chave, JSON.stringify({ ...chatVisto }));
  } catch {
    /* ok */
  }
}

function chatMarcarThreadVista(destino) {
  const chave = destino || "";
  const msgs = chatMsgsDaThread(destino);
  const ultima = msgs[msgs.length - 1];
  if (ultima?.created_at) chatVisto[chave] = ultima.created_at;
  else chatVisto[chave] = new Date().toISOString();
  chatSalvarVisto();
}

function chatThreadComAlerta() {
  const geral = chatNaoLidasPorThread[""] || 0;
  if (geral) return null;
  let melhor = null;
  let qtd = 0;
  for (const [id, n] of Object.entries(chatNaoLidasPorThread)) {
    if (!id || !n) continue;
    if (n > qtd) {
      qtd = n;
      melhor = id;
    }
  }
  return melhor;
}

function chatAtualizarBadge() {
  const total = chatContarNaoLidas();
  const fab = document.getElementById("chat-fab");
  const badge = document.getElementById("chat-fab-badge");
  const btnMute = document.getElementById("chat-btn-mute");
  if (fab) {
    fab.classList.toggle("tem-nova", total > 0 && !chatAberto);
    fab.title = total > 0 ? `${total} mensagem(ns) nova(s)` : "Chat";
    fab.setAttribute("aria-label", total > 0 ? `Abrir chat, ${total} nova(s)` : "Abrir chat");
  }
  if (badge) {
    badge.hidden = !(total > 0 && !chatAberto);
    badge.textContent = total > 9 ? "9+" : String(total || 0);
  }
  if (btnMute) {
    btnMute.classList.toggle("on", chatMudo);
    btnMute.textContent = chatMudo ? "🔇" : "🔔";
    btnMute.title = chatMudo ? "Som do chat mutado — clique para ligar" : "Som do chat ligado — clique para mutar";
    btnMute.setAttribute("aria-label", chatMudo ? "Ativar som do chat" : "Mutar som do chat");
  }
}

function chatTocarAlerta() {
  if (chatMudo || chatAberto) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!chatAudioCtx) chatAudioCtx = new AC();
    if (chatAudioCtx.state === "suspended") chatAudioCtx.resume();
    const agora = chatAudioCtx.currentTime;
    const o = chatAudioCtx.createOscillator();
    const g = chatAudioCtx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(880, agora);
    o.frequency.exponentialRampToValueAtTime(660, agora + 0.12);
    g.gain.setValueAtTime(0.0001, agora);
    g.gain.exponentialRampToValueAtTime(0.035, agora + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, agora + 0.22);
    o.connect(g).connect(chatAudioCtx.destination);
    o.start(agora);
    o.stop(agora + 0.24);
  } catch {
    /* autoplay / sem áudio */
  }
}

function chatDetectarNovasEAlertar() {
  const ids = [];
  for (const m of chatTodas) {
    if (!m || m.de === sessao?.id) continue;
    const thread = chatThreadDeMsg(m);
    if (thread == null) continue;
    const visto = chatVisto[thread] || "";
    if (visto && String(m.created_at) <= String(visto)) continue;
    if (chatAberto && destinoAtual() === thread) continue;
    ids.push(String(m.id || m.created_at));
  }
  if (!ids.length) {
    chatAtualizarBadge();
    return;
  }
  const ultimo = ids[ids.length - 1];
  const eraNovo = chatBaselineOk && ultimo !== chatUltimoAlertaId;
  chatUltimoAlertaId = ultimo;
  chatAtualizarBadge();
  if (eraNovo) chatTocarAlerta();
}

function chatHtmlBolha(m) {
  const minha = m.de === sessao?.id;
  const quem = minha ? "Você" : (typeof nomeOperador === "function" ? nomeOperador(m.de) : "—");
  const quando = typeof hora === "function" ? hora(m.created_at) : "";
  return `<li class="chat-msg${minha ? " minha" : ""}">
    <div class="chat-msg-meta"><strong>${escapar(quem)}</strong><span>${escapar(quando || "")}</span></div>
    <div class="chat-msg-texto">${escapar(m.texto)}</div>
  </li>`;
}

function chatHtmlListaPessoas() {
  const lista = chatOperadoresVisiveis();
  const nGeral = chatNaoLidasPorThread[""] || 0;
  return `<div class="chat-lado-topo">Conversas</div>
  <ul class="chat-pessoas">
    <li>
      <button type="button" class="chat-pessoa${chatDestino == null ? " on" : ""}${nGeral ? " tem-nova" : ""}" data-chat-para="">
        <span class="chat-dot on"></span>
        <span class="chat-pessoa-nome">Canal geral</span>
        ${nGeral ? `<span class="chat-pessoa-badge">${nGeral > 9 ? "9+" : nGeral}</span>` : ""}
      </button>
    </li>
    ${lista.length ? lista.map((o) => {
      const on = chatOnline(o);
      const n = chatNaoLidasPorThread[o.id] || 0;
      return `<li>
        <button type="button" class="chat-pessoa${chatDestino === o.id ? " on" : ""}${n ? " tem-nova" : ""}" data-chat-para="${escapar(o.id)}">
          <span class="chat-dot${on ? " on" : ""}"></span>
          <span class="chat-pessoa-nome">${escapar(o.nome)}</span>
          <small>${on ? "online" : "offline"}</small>
          ${n ? `<span class="chat-pessoa-badge">${n > 9 ? "9+" : n}</span>` : ""}
        </button>
      </li>`;
    }).join("") : `<li class="chat-pessoas-vazio muted">Ninguém mais cadastrado.</li>`}
  </ul>`;
}

function chatFecharMenuCtx() {
  document.getElementById("chat-ctx")?.classList.add("hidden");
}

function chatAbrirMenuCtx(ev, destino) {
  const menu = document.getElementById("chat-ctx");
  const item = document.getElementById("chat-ctx-limpar");
  if (!menu || !item) return;
  item.dataset.chatLimpar = destino == null ? "" : String(destino);
  menu.classList.remove("hidden");
  const pad = 8;
  const mw = menu.offsetWidth || 180;
  const mh = menu.offsetHeight || 40;
  let x = ev.clientX;
  let y = ev.clientY;
  if (x + mw > window.innerWidth - pad) x = Math.max(pad, window.innerWidth - mw - pad);
  if (y + mh > window.innerHeight - pad) y = Math.max(pad, window.innerHeight - mh - pad);
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
}

function chatTituloDestino() {
  if (!chatDestino) return "Canal geral";
  return (typeof nomeOperador === "function" ? nomeOperador(chatDestino) : null) || "Particular";
}

function chatAplicarPaineis() {
  document.getElementById("chat-painel")?.classList.add("com-contatos");
  document.getElementById("chat-lado")?.classList.remove("hidden");
  document.getElementById("chat-emojis")?.classList.toggle("hidden", !chatEmojisAbertos);
  const btnEmoji = document.getElementById("chat-btn-emoji");
  if (btnEmoji) {
    btnEmoji.classList.toggle("on", chatEmojisAbertos);
    btnEmoji.setAttribute("aria-expanded", chatEmojisAbertos ? "true" : "false");
  }
  chatAtualizarBadge();
}

function chatAbrirListaComAlertas() {
  chatContarNaoLidas();
  chatAguardandoEscolha = true;
  chatDestino = null;
  chatMsgs = [];
}

async function chatLimparConversa(destino) {
  if (!sb || !sessao?.id) return;
  const geral = !destino;
  const nome = geral
    ? "Canal geral"
    : ((typeof nomeOperador === "function" ? nomeOperador(destino) : null) || "esta conversa");
  const qtd = chatMsgsDaThread(destino).length;
  if (!qtd) {
    if (typeof abrirAviso === "function") {
      abrirAviso({ titulo: "Chat limpo", texto: `${nome} já está sem mensagens.` });
    }
    return;
  }
  const ok = typeof perguntarConfirmacao === "function"
    ? await perguntarConfirmacao({
      titulo: "Limpar conversa",
      texto: `Apagar as ${qtd} mensagem(ns) de ${nome}? Isso some para todo mundo.`,
      ok: "Limpar",
      cancelar: "Cancelar",
      perigo: true,
    })
    : window.confirm(`Apagar as ${qtd} mensagem(ns) de ${nome}?`);
  if (!ok) return;

  let error = null;
  if (geral) {
    ({ error } = await sb.from("chat_mensagens").delete().is("para", null));
  } else {
    const ids = chatMsgsDaThread(destino).map((m) => m.id).filter(Boolean);
    if (ids.length) {
      ({ error } = await sb.from("chat_mensagens").delete().in("id", ids));
    }
  }
  if (error) {
    if (typeof mostrarErro === "function") mostrarErro(error.message);
    return;
  }
  const chave = destino || "";
  delete chatVisto[chave];
  delete chatNaoLidasPorThread[chave];
  chatSalvarVisto();
  chatDestino = destino || null;
  await chatCarregar();
}

function chatGarantirDom() {
  const velho = document.getElementById("chat-root");
  if (velho && (velho.querySelector("#chat-btn-contatos") || !velho.querySelector("#chat-btn-mute") || !velho.querySelector("#chat-ctx"))) velho.remove();
  if (document.getElementById("chat-root")) return;
  const box = document.createElement("div");
  box.id = "chat-root";
  box.innerHTML = `
    <button type="button" id="chat-fab" class="chat-fab" title="Chat" aria-label="Abrir chat">
      <span class="chat-fab-ico" aria-hidden="true">💬</span>
      <span id="chat-fab-badge" class="chat-fab-badge" hidden>0</span>
    </button>
    <section id="chat-painel" class="chat-painel com-contatos hidden" aria-label="Chat do balcão">
      <header class="chat-topo">
        <div class="chat-topo-info">
          <strong id="chat-titulo">Canal geral</strong>
          <span class="chat-topo-sub" id="chat-subtitulo">Todos do balcão</span>
        </div>
        <button type="button" class="chat-ico-btn chat-mute" id="chat-btn-mute" title="Som do chat">${chatMudo ? "🔇" : "🔔"}</button>
        <button type="button" class="chat-x" id="chat-fechar" title="Fechar" aria-label="Fechar chat">×</button>
      </header>
      <div class="chat-corpo">
        <aside class="chat-lado" id="chat-lado"></aside>
        <div class="chat-main">
          <ol class="chat-lista" id="chat-lista"></ol>
          <div id="chat-emojis" class="chat-emojis hidden">${CHAT_EMOJI.map((e) => `<button type="button" class="chat-emoji" data-chat-emoji="${e}">${e}</button>`).join("")}</div>
          <form id="chat-form" class="chat-form">
            <button type="button" class="chat-ico-btn" id="chat-btn-emoji" title="Emoticons" aria-label="Abrir emoticons" aria-expanded="false">😊</button>
            <input id="chat-texto" type="text" maxlength="500" placeholder="Mensagem…" autocomplete="off">
            <button class="btn primary small" type="submit">Enviar</button>
          </form>
        </div>
      </div>
    </section>
    <div id="chat-ctx" class="chat-ctx hidden" role="menu" aria-label="Menu da conversa">
      <button type="button" class="chat-ctx-item" id="chat-ctx-limpar" role="menuitem" data-chat-limpar="">Limpar conversa</button>
    </div>`;
  document.body.appendChild(box);
  box.addEventListener("click", (ev) => {
    const t = ev.target;
    const limpar = t.closest?.("#chat-ctx-limpar");
    if (limpar) {
      ev.preventDefault();
      ev.stopPropagation();
      const destino = limpar.getAttribute("data-chat-limpar") || null;
      chatFecharMenuCtx();
      chatLimparConversa(destino);
      return;
    }
    if (!t.closest?.("#chat-ctx")) chatFecharMenuCtx();
    if (t.closest?.("#chat-fab")) {
      ev.preventDefault();
      try {
        if (chatAudioCtx?.state === "suspended") chatAudioCtx.resume();
      } catch { /* ok */ }
      if (!chatAberto) chatAbrirListaComAlertas();
      chatToggle(!chatAberto);
      return;
    }
    if (t.closest?.("#chat-fechar") || t.closest?.("[data-chat-fechar]")) {
      ev.preventDefault();
      ev.stopPropagation();
      chatToggle(false);
      return;
    }
    if (t.closest?.("#chat-btn-mute")) {
      chatMudo = !chatMudo;
      localStorage.setItem(CHAT_MUTE_KEY, chatMudo ? "1" : "0");
      chatAtualizarBadge();
      return;
    }
    if (t.closest?.("#chat-btn-emoji")) {
      chatEmojisAbertos = !chatEmojisAbertos;
      chatAplicarPaineis();
      return;
    }
    const pessoa = t.closest?.("[data-chat-para]");
    if (pessoa) {
      chatAguardandoEscolha = false;
      chatDestino = pessoa.getAttribute("data-chat-para") || null;
      chatMsgs = chatMsgsDaThread(chatDestino);
      chatMarcarThreadVista(chatDestino);
      chatPintar();
      chatCarregar();
      document.getElementById("chat-texto")?.focus();
      return;
    }
    const emoji = t.closest?.("[data-chat-emoji]");
    if (emoji) {
      const input = document.getElementById("chat-texto");
      if (!input) return;
      input.value = `${input.value}${emoji.getAttribute("data-chat-emoji") || ""}`.slice(0, 500);
      chatEmojisAbertos = false;
      chatAplicarPaineis();
      input.focus();
    }
  });
  box.addEventListener("contextmenu", (ev) => {
    const pessoa = ev.target.closest?.("[data-chat-para]");
    if (!pessoa || !box.contains(pessoa)) return;
    ev.preventDefault();
    ev.stopPropagation();
    const destino = pessoa.getAttribute("data-chat-para") || null;
    chatAbrirMenuCtx(ev, destino);
  });
  document.getElementById("chat-form")?.addEventListener("submit", onChatEnviar);
  if (chatListenersOk) return;
  chatListenersOk = true;
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    const ctx = document.getElementById("chat-ctx");
    if (ctx && !ctx.classList.contains("hidden")) {
      chatFecharMenuCtx();
      return;
    }
    if (!chatAberto) return;
    if (chatEmojisAbertos) {
      chatEmojisAbertos = false;
      chatAplicarPaineis();
      return;
    }
    chatToggle(false);
  });
  document.addEventListener("pointerdown", (ev) => {
    const ctx = document.getElementById("chat-ctx");
    if (ctx && !ctx.classList.contains("hidden") && !ctx.contains(ev.target)) {
      chatFecharMenuCtx();
    }
    if (!chatAberto) return;
    const root = document.getElementById("chat-root");
    if (!root || root.contains(ev.target)) return;
    if (ev.target.closest?.("#aviso, .aviso, #sobre, #op-modal, .modal")) return;
    chatToggle(false);
  }, true);
  document.addEventListener("scroll", chatFecharMenuCtx, true);
}

function chatPintar() {
  const lado = document.getElementById("chat-lado");
  const lista = document.getElementById("chat-lista");
  const titulo = document.getElementById("chat-titulo");
  const sub = document.getElementById("chat-subtitulo");
  const form = document.getElementById("chat-form");
  if (lado) lado.innerHTML = chatHtmlListaPessoas();
  if (chatAguardandoEscolha) {
    if (titulo) titulo.textContent = "Conversas";
    if (sub) sub.textContent = "Toque em quem enviou para ler";
    if (lista) {
      const total = chatContarNaoLidas();
      lista.innerHTML = total
        ? `<li class="chat-vazio muted">Há ${total} mensagem(ns) nova(s). Escolha a conversa à esquerda — o número fica ao lado do nome.</li>`
        : `<li class="chat-vazio muted">Escolha uma conversa à esquerda.</li>`;
    }
    form?.classList.add("hidden");
    chatAplicarPaineis();
    return;
  }
  form?.classList.remove("hidden");
  if (titulo) titulo.textContent = chatTituloDestino();
  if (sub) sub.textContent = chatDestino ? "Conversa particular" : "Todos do balcão";
  if (lista) {
    lista.innerHTML = chatMsgs.length
      ? chatMsgs.map(chatHtmlBolha).join("")
      : `<li class="chat-vazio muted">Nenhuma mensagem ainda. Escreva abaixo.</li>`;
    lista.scrollTop = lista.scrollHeight;
  }
  chatAplicarPaineis();
}

async function chatPresenca() {
  if (!sb || !sessao?.id) return;
  try {
    await sb.from("operadores").update({ online_em: new Date().toISOString() }).eq("id", sessao.id);
    const { data } = await sb.from("operadores").select("id, nome, online_em, ativo").eq("ativo", true);
    if (data?.length && Array.isArray(operadores)) {
      const mapa = new Map(data.map((o) => [o.id, o]));
      operadores.forEach((o) => {
        const novo = mapa.get(o.id);
        if (novo) {
          o.online_em = novo.online_em;
          o.ativo = novo.ativo;
          if (novo.nome) o.nome = novo.nome;
        }
      });
      data.forEach((o) => {
        if (!operadores.some((x) => x.id === o.id)) operadores.push(o);
      });
      if (chatAberto) chatPintar();
      else chatAtualizarBadge();
    }
  } catch {
    /* ok */
  }
}

async function chatCarregar() {
  if (!sb || !sessao?.id) return;
  const desde = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
  const { data, error } = await sb.from("chat_mensagens").select("*").gte("created_at", desde).order("created_at", { ascending: true }).limit(200);
  if (error || !data) return;
  chatTodas = data;
  if (!chatBaselineOk) {
    // Não marca tudo como lido: mensagens recebidas offline precisam alertar no login.
    // Só arma a base do som para não bipar de novo a cada poll.
    chatBaselineOk = true;
    chatUltimoAlertaId = "";
  }
  chatMsgs = chatAguardandoEscolha ? [] : chatMsgsDaThread(chatDestino);
  if (chatAberto) {
    if (!chatAguardandoEscolha) chatMarcarThreadVista(chatDestino);
    chatPintar();
  }
  chatDetectarNovasEAlertar();
}

async function onChatEnviar(ev) {
  ev.preventDefault();
  if (!sb || !sessao?.id) return;
  const input = document.getElementById("chat-texto");
  const texto = String(input?.value || "").trim().slice(0, 500);
  if (!texto) return;
  const { error } = await sb.from("chat_mensagens").insert({
    de: sessao.id,
    para: chatDestino || null,
    texto,
  });
  if (error) {
    if (typeof mostrarErro === "function") mostrarErro(error.message);
    return;
  }
  if (input) input.value = "";
  await chatCarregar();
}

function chatToggle(abrir) {
  chatGarantirDom();
  chatAberto = !!abrir;
  document.getElementById("chat-painel")?.classList.toggle("hidden", !chatAberto);
  document.getElementById("chat-fab")?.classList.toggle("hidden", chatAberto);
  if (chatAberto) {
    if (chatAguardandoEscolha) {
      chatMsgs = [];
      chatPintar();
      chatCarregar();
      return;
    }
    chatMsgs = chatMsgsDaThread(chatDestino);
    chatMarcarThreadVista(chatDestino);
    chatPintar();
    chatCarregar();
    document.getElementById("chat-texto")?.focus();
    return;
  }
  chatEmojisAbertos = false;
  chatAguardandoEscolha = false;
  chatFecharMenuCtx();
  chatAplicarPaineis();
  chatAtualizarBadge();
}

function chatLigar() {
  if (!sessao) {
    chatParar();
    return;
  }
  chatGarantirDom();
  document.getElementById("chat-root")?.classList.remove("hidden");
  if (!chatBaselineOk) chatCarregarVisto();
  chatPresenca();
  chatCarregar();
  clearInterval(chatTimer);
  clearInterval(chatPresencaTimer);
  chatTimer = setInterval(chatCarregar, 3000);
  chatPresencaTimer = setInterval(chatPresenca, 30000);
}

function chatParar() {
  chatSalvarVisto();
  clearInterval(chatTimer);
  clearInterval(chatPresencaTimer);
  chatTimer = 0;
  chatPresencaTimer = 0;
  chatAberto = false;
  chatAguardandoEscolha = false;
  chatBaselineOk = false;
  chatUltimoAlertaId = "";
  chatTodas = [];
  chatMsgs = [];
  chatVisto = Object.create(null);
  chatNaoLidasPorThread = Object.create(null);
  document.getElementById("chat-root")?.classList.add("hidden");
}

function chatAoDesenhar() {
  if (!sessao || typeof ehTv === "function" && ehTv()) {
    chatParar();
    return;
  }
  chatLigar();
}
