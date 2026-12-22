(function () {
  'use strict';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(text, className = 'btn', onClick = null) {
    const b = el('button', className, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  // Ações sem volta: segurar para confirmar (motion.js); sem ele, a pergunta do navegador.
  function holdButton(text, className, hint, question, onConfirm) {
    const b = button(text, className);
    if (window.WssMotion) window.WssMotion.hold(b, { ms: 1100, hint, onConfirm });
    else b.addEventListener('click', () => { if (window.confirm(question)) onConfirm(); });
    return b;
  }
  function input(attrs = {}) {
    const i = el('input', 'admin-input');
    Object.assign(i, attrs);
    return i;
  }
  function message(node, text, ok = false) {
    node.textContent = text || '';
    node.classList.toggle('is-bad', Boolean(text) && !ok);
    node.classList.toggle('is-ok', Boolean(text) && ok);
  }
  const when = (ms) => (ms ? new Date(ms).toLocaleString(WssI18n.locale(), { dateStyle: 'short', timeStyle: 'short' }) : '');
  // Senha pra passar pra alguém: fácil de ler e de digitar (sem 0/O, 1/l).
  function readablePassword(length = 10) {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return [...bytes].map((b) => chars[b % chars.length]).join('');
  }
  // Conta normal: sem administração e não é a do dono.
  const plain = (a) => !a.root && !a.admin;

  // Com contas (ACCOUNTS=on), as abas Contas e Minha conta entram.
  const TABS = [
    ['accounts', 'Contas', true],
    ['online', 'Online agora'],
    ['rooms', 'Salas'],
    ['room', 'Configurações'],
    ['bots', 'Bots'],
    ['me', 'Minha conta', true],
    ['server', 'Servidor e contêiner'],
    ['streams', 'Transmissões'],
    ['errors', 'Erros agrupados'],
  ];

  function build(root, onLogout, me) {
    root.replaceChildren();
    const wrap = el('div', 'admin-wrap');
    const head = el('header', 'admin-head');
    const titles = el('div');
    const title = el('h1', 'admin-title', 'Administração');
    // O título diz o que é a página; o nome da sala vai na linha de baixo.
    const sub = el('p', 'admin-sub', `Web Screen Share`);
    titles.append(title, sub);
    const actions = el('div', 'admin-head-actions');
    if (me) actions.append(el('span', 'admin-hint', `Conta: ${me.nick}`));
    actions.append(button('Sair', 'btn admin-logout', onLogout));
    head.append(titles, actions);

    const nav = el('nav', 'admin-tabs');
    nav.setAttribute('role', 'tablist');
    const panels = {};
    const main = el('main', 'admin-main');
    for (const [id, label, onlyAccounts] of TABS) {
      if (onlyAccounts && !me) continue;
      const tab = button(label, 'admin-tab');
      tab.dataset.tab = id;
      tab.setAttribute('role', 'tab');
      tab.addEventListener('click', () => select(id));
      nav.append(tab);
      const panel = el('section', `admin-panel admin-panel-${id}`);
      panel.setAttribute('role', 'tabpanel');
      panel.hidden = true;
      panels[id] = panel;
      main.append(panel);
    }
    function select(id) {
      for (const tab of nav.children) tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
      for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== id;
    }
    wrap.append(head, nav, main);
    root.append(wrap);
    select(me ? 'accounts' : 'room');
    return { panels, setRoomName: (name) => { sub.textContent = `${name || 'Web Screen Share'}`; } };
  }

  function buildAccounts(panel, view, me) {
    const owner = Boolean(me.root);
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Criar conta'));
    card.append(el('p', 'admin-hint', owner
      ? 'Nick e senha provisória. A pessoa cria a própria senha no primeiro acesso.'
      : 'Nick e senha provisória. A pessoa cria a própria senha no primeiro acesso. Só o dono do servidor cria contas de administração.'));
    const row = el('div', 'admin-create');
    const nick = input({ placeholder: 'Nick', maxLength: 24, autocomplete: 'off' });
    nick.setAttribute('aria-label', 'Nick da conta nova');
    const pass = input({ placeholder: 'Senha provisória', maxLength: 200, autocomplete: 'off' });
    pass.setAttribute('aria-label', 'Senha provisória');
    const gen = button('Gerar', 'btn admin-gen', () => { pass.value = readablePassword(); });
    row.append(nick, pass, gen);
    const adminLabel = el('label', 'admin-check');
    const adminBox = input({ type: 'checkbox' });
    adminBox.className = '';
    adminLabel.append(adminBox, el('span', null, 'Administração'));
    adminLabel.hidden = !owner;
    const create = button('Criar conta', 'btn btn-primary admin-create-btn');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    create.addEventListener('click', async () => {
      const password = pass.value || readablePassword();
      create.disabled = true;
      const res = await ask('account-create', { nick: nick.value, password, admin: owner && adminBox.checked });
      create.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      message(msg, `Conta de ${res.account.nick} criada. Senha provisória: ${password}`, true);
      nick.value = '';
      pass.value = '';
      adminBox.checked = false;
      view.refresh();
    });
    card.append(row, adminLabel, create, msg);

    const listCard = el('div', 'admin-card');
    listCard.append(el('h2', null, 'Contas'));
    const list = el('ul', 'admin-list admin-accounts');
    const listMsg = el('p', 'admin-msg');
    listMsg.setAttribute('role', 'status');
    listCard.append(list, listMsg);
    panel.append(card, listCard);

    return function render(state) {
      const meId = me.id;
      const rows = state.accounts.slice().sort((a, b) => (b.root - a.root) || a.nick.localeCompare(b.nick, WssI18n.locale()));
      list.replaceChildren(...rows.map((a) => {
        const li = el('li', 'admin-row');
        li.dataset.account = a.id;
        const who = el('div', 'admin-who');
        who.append(el('span', 'admin-avatar', [...a.nick][0] || '?'));
        const name = el('div', 'admin-name');
        name.append(el('b', null, a.nick));
        const badges = el('span', 'admin-badges');
        if (a.root) badges.append(el('span', 'admin-badge is-root', 'Admin'));
        else if (a.admin) badges.append(el('span', 'admin-badge is-admin', 'Administração'));
        if (a.mustChange) badges.append(el('span', 'admin-badge is-temp', 'Senha provisória'));
        if (a.online) badges.append(el('span', 'admin-badge is-online', 'Na sala'));
        if (a.id === meId) badges.append(el('span', 'admin-badge', 'Você'));
        name.append(badges);
        who.append(name);
        const tools = el('div', 'admin-tools');
        const editor = el('div', 'admin-editor');
        editor.hidden = true;
        const openEditor = (build) => {
          editor.replaceChildren();
          editor.hidden = false;
          build(editor);
        };
        const self = a.id === meId;
        const manage = owner || plain(a);
        if (!manage && !self) tools.append(el('small', 'admin-hint', 'Só o dono do servidor mexe nesta conta.'));
        if (manage || self) tools.append(button('Renomear', 'btn btn-small', () => openEditor((box) => {
          const field = input({ value: a.nick, maxLength: 24 });
          field.setAttribute('aria-label', `Novo nick para ${a.nick}`);
          const save = button('Salvar', 'btn btn-primary btn-small');
          const cancel = button('Cancelar', 'btn btn-small', () => { editor.hidden = true; });
          const out = el('span', 'admin-msg');
          save.addEventListener('click', async () => {
            const res = await ask('account-rename', { id: a.id, nick: field.value });
            if (res.error) { message(out, res.error); return; }
            editor.hidden = true;
            message(listMsg, `Agora é ${res.account.nick}.`, true);
            view.refresh();
          });
          box.append(field, save, cancel, out);
          field.focus();
          field.select();
        })));
        if (!self && manage) tools.append(button('Senha nova', 'btn btn-small', () => openEditor((box) => {
          const field = input({ value: readablePassword(), maxLength: 200 });
          field.setAttribute('aria-label', `Nova senha provisória para ${a.nick}`);
          const save = button('Dar essa senha', 'btn btn-primary btn-small');
          const cancel = button('Cancelar', 'btn btn-small', () => { editor.hidden = true; });
          const out = el('span', 'admin-msg');
          save.addEventListener('click', async () => {
            const password = field.value;
            const res = await ask('account-update', { id: a.id, password });
            if (res.error) { message(out, res.error); return; }
            editor.hidden = true;
            message(listMsg, `Nova senha provisória de ${a.nick}: ${password}`, true);
            view.refresh();
          });
          box.append(field, save, cancel, out);
          field.select();
        })));
        if (!a.root && manage) {
          const adminLabel = el('label', 'admin-check admin-check-small');
          const box = input({ type: 'checkbox', checked: a.admin });
          box.className = '';
          box.disabled = a.id === meId;
          box.addEventListener('change', async () => {
            const res = await ask('account-update', { id: a.id, admin: box.checked });
            if (res.error) { box.checked = !box.checked; message(listMsg, res.error); return; }
            message(listMsg, `${a.nick} ${box.checked ? 'agora tem' : 'não tem mais'} administração.`, true);
            view.refresh();
          });
          adminLabel.append(box, el('span', null, 'Administração'));
          adminLabel.hidden = !owner;
          tools.append(adminLabel);
          const remove = holdButton('Apagar', 'btn btn-small btn-danger-soft', 'Segure para apagar', `Apagar a conta de ${a.nick}? Ela sai da sala na hora e não entra mais.`, async () => {
            const res = await ask('account-delete', { id: a.id });
            if (res.error) { message(listMsg, res.error); return; }
            message(listMsg, `Conta de ${a.nick} apagada.`, true);
            view.refresh();
          });
          remove.disabled = a.id === meId;
          tools.append(remove);
        }
        li.append(who, tools, editor);
        return li;
      }));
    };
  }

  // Bots: o token aparece uma vez (criar ou gerar outro). Veja BOTS.md.
  function buildBots(panel, view) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Criar bot'));
    card.append(el('p', 'admin-hint', 'Bots entram na sala com um token para usar o chat, a voz e transmitir.'));
    const row = el('div', 'admin-create admin-create-bot');
    const name = input({ placeholder: 'Nome do bot', maxLength: 24, autocomplete: 'off' });
    name.setAttribute('aria-label', 'Nome do bot novo');
    const create = button('Criar', 'btn btn-primary');
    row.append(name, create);
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    const tokenBox = el('div', 'admin-token');
    tokenBox.hidden = true;
    card.append(row, msg, tokenBox);
    // O token, com o botão de copiar: some quando recarrega.
    function showToken(bot, token) {
      tokenBox.replaceChildren();
      const code = el('code', 'admin-token-value', token);
      const copy = button('Copiar', 'btn btn-small', async () => {
        try { await navigator.clipboard.writeText(token); if (window.WssMotion) window.WssMotion.confirm(copy); else copy.textContent = 'Copiado'; } catch { copy.textContent = 'Selecione e copie'; }
      });
      tokenBox.append(el('p', 'admin-hint', `Token de ${bot.name}. Ele não será exibido novamente.`), code, copy);
      tokenBox.hidden = false;
    }
    create.addEventListener('click', async () => {
      create.disabled = true;
      const res = await ask('bot-create', { name: name.value });
      create.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      message(msg, '');
      name.value = '';
      showToken(res.bot, res.token);
      view.refresh();
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') create.click(); });

    const listCard = el('div', 'admin-card');
    listCard.append(el('h2', null, 'Bots'));
    const list = el('ul', 'admin-list admin-bots');
    const listMsg = el('p', 'admin-msg');
    listMsg.setAttribute('role', 'status');
    listCard.append(list, listMsg);
    panel.append(card, listCard);
    const editing = new Set(); // bots com o editor aberto
    let lastRooms = [];
    const editors = new Map(); // id -> o editor

    return function render(state) {
      lastRooms = state.rooms || lastRooms;
      const rows = (state.bots || []).slice().sort((a, b) => a.name.localeCompare(b.name, WssI18n.locale()));
      if (!rows.length) { list.replaceChildren(el('li', 'admin-empty', 'Nenhum bot ainda.')); return; }
      list.replaceChildren(...rows.map((b) => {
        const li = el('li', 'admin-row');
        li.dataset.bot = b.id;
        const who = el('div', 'admin-who');
        who.append(botFace(b));
        const info = el('div', 'admin-name');
        const nameText = el('b', null, b.name);
        if (b.color) nameText.style.color = b.color;
        info.append(nameText);
        const badges = el('span', 'admin-badges');
        badges.append(el('span', 'admin-badge', 'BOT'));
        if (b.online) badges.append(el('span', 'admin-badge is-online', 'Online'));
        const voiceRooms = (state.rooms || []).filter((r) => r.kind !== 'text');
        const home = voiceRooms.find((r) => r.id === b.room) || voiceRooms[0];
        if (home && voiceRooms.filter((r) => !r.temp).length > 1) badges.append(el('span', 'admin-badge', home.name));
        else if (b.seenAt) badges.append(el('span', 'admin-badge', `Visto em ${when(b.seenAt)}`));
        info.append(badges);
        who.append(info);
        const tools = el('div', 'admin-tools');
        // Aberto, o mesmo editor passa pra linha nova (não perde o que está sendo digitado).
        let editor = editing.has(b.id) && editors.get(b.id);
        if (!editor) {
          editor = el('div', 'admin-editor admin-bot-editor');
          editor.hidden = true;
          editors.set(b.id, editor);
        }
        tools.append(button('Editar perfil', 'btn btn-small', () => {
          if (editing.has(b.id)) { editing.delete(b.id); editor.hidden = true; return; }
          editing.add(b.id);
          buildBotEditor(editor, b);
          editor.hidden = false;
        }));
        tools.append(holdButton('Gerar outro token', 'btn btn-small', 'Segure para gerar', `Gerar um novo token para ${b.name}? O atual deixa de valer e o bot sai da sala.`, async () => {
          const res = await ask('bot-token', { id: b.id });
          if (res.error) { message(listMsg, res.error); return; }
          showToken(res.bot, res.token);
          view.refresh();
        }));
        tools.append(holdButton('Apagar', 'btn btn-small btn-danger-soft', 'Segure para apagar', `Apagar o ${b.name}? Ele sai da sala e o token para de valer.`, async () => {
          const res = await ask('bot-delete', { id: b.id });
          if (res.error) { message(listMsg, res.error); return; }
          message(listMsg, `${b.name} apagado.`, true);
          view.refresh();
        }));
        li.append(who, tools, editor);
        return li;
      }));
    };

    // Nome, cor e foto do bot. A lista atualiza a cada 5 s: o editor aberto continua aberto.
    function buildBotEditor(box, b) {
      box.replaceChildren();
      const out = el('span', 'admin-msg');
      out.setAttribute('role', 'status');
      const done = (text) => { editing.delete(b.id); message(listMsg, text, true); view.refresh(); };

      const photoRow = el('div', 'admin-bot-field');
      const file = input({ type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
      file.hidden = true;
      const pick = button(b.avatar ? 'Trocar foto' : 'Pôr foto', 'btn btn-small', () => file.click());
      const drop = button('Tirar foto', 'btn btn-small', async () => {
        const res = await sendPhoto(b.id, null);
        if (res.error) { message(out, res.error); return; }
        done(`Foto do ${b.name} tirada.`);
      });
      drop.hidden = !b.avatar;
      file.addEventListener('change', async () => {
        const chosen = file.files && file.files[0];
        if (!chosen) return;
        if (chosen.size > 5 * 1024 * 1024) { message(out, 'A foto passa de 5 MB.'); return; }
        pick.disabled = true;
        const res = await sendPhoto(b.id, chosen);
        pick.disabled = false;
        if (res.error) { message(out, res.error); return; }
        done(`Foto do ${b.name} salva.`);
      });
      photoRow.append(botFace(b, 'admin-avatar admin-avatar-big'), pick, drop, file);

      const field = input({ value: b.name, maxLength: 24, autocomplete: 'off' });
      field.setAttribute('aria-label', `Nome do ${b.name}`);
      const color = input({ type: 'color', value: b.color || '#5865f2' });
      color.className = 'admin-color';
      color.setAttribute('aria-label', `Cor do nome do ${b.name}`);
      let auto = !b.color;
      const autoLabel = el('label', 'admin-check admin-check-small');
      const autoBox = input({ type: 'checkbox', checked: auto });
      autoBox.className = '';
      autoBox.addEventListener('change', () => { auto = autoBox.checked; color.disabled = auto; });
      color.disabled = auto;
      color.addEventListener('input', () => { auto = false; autoBox.checked = false; });
      autoLabel.append(autoBox, el('span', null, 'Cor automática'));
      const nameRow = el('div', 'admin-bot-field');
      nameRow.append(field, color, autoLabel);
      const fixedRooms = (lastRooms || []).filter((r) => !r.temp && r.kind !== 'text');
      const roomPick = el('select', 'admin-input');
      roomPick.setAttribute('aria-label', `Sala do ${b.name}`);
      fixedRooms.forEach((r, i) => {
        const o = el('option', null, i === 0 ? `${r.name} (a de entrada)` : r.name);
        o.value = i === 0 ? '' : r.id;
        o.selected = b.room ? b.room === r.id : i === 0;
        roomPick.append(o);
      });
      const roomRow = el('label', 'admin-bot-field');
      roomRow.append(el('span', 'admin-label', 'Sala'), roomPick);
      roomRow.hidden = fixedRooms.length < 2;

      const save = button('Salvar', 'btn btn-primary btn-small', async () => {
        save.disabled = true;
        const res = await ask('bot-update', { id: b.id, name: field.value, color: auto ? null : color.value,
          ...(roomRow.hidden ? {} : { room: roomPick.value || null }) });
        save.disabled = false;
        if (res.error) { message(out, res.error); return; }
        done(res.bot.name !== b.name ? `Renomeado para ${res.bot.name}.` : `Perfil do ${res.bot.name} salvo.`);
      });
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
      const cancel = button('Fechar', 'btn btn-small', () => { editing.delete(b.id); box.hidden = true; });
      const actions = el('div', 'admin-bot-field');
      actions.append(save, cancel, out);
      box.append(photoRow, nameRow, roomRow, actions);
    }
  }

  // A foto do bot (ou a inicial, na cor dele).
  function botFace(b, className = 'admin-avatar') {
    const face = el('span', className);
    if (b.avatar) {
      const img = el('img');
      img.alt = '';
      img.src = `/admin/api/bot-avatar?id=${b.id}&v=${b.avatar}`;
      face.append(img);
    } else {
      face.textContent = [...b.name][0] || '?';
      if (b.color) face.style.color = b.color;
    }
    return face;
  }
  async function sendPhoto(id, blob) {
    try {
      const response = await fetch(`/admin/api/bot-avatar?id=${encodeURIComponent(id)}`, {
        method: 'POST', cache: 'no-store', body: blob || new Uint8Array(0),
        headers: { 'Content-Type': 'application/octet-stream', 'X-WSS-Admin': '1' },
      });
      if (response.status === 413) return { error: 'A foto passa de 5 MB.' };
      return await response.json();
    } catch {
      return { error: 'Não foi possível acessar o servidor.' };
    }
  }

  function buildOnline(panel, view, me) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Online agora'));
    card.append(el('p', 'admin-hint', me
      ? 'Desconectar tira a pessoa da sala. Para impedir que volte, troque a senha ou apague a conta.'
      : 'Desconectar tira a pessoa da sala.'));
    const list = el('ul', 'admin-list');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    card.append(list, msg);
    panel.append(card);
    return function render(state) {
      if (!state.online.length) {
        list.replaceChildren(el('li', 'admin-empty', 'Ninguém online agora. Quem entrar aparece aqui, com o botão Desconectar.'));
        return;
      }
      // Com o menu de sala aberto, espera fechar (a lista atualiza a cada 5 s).
      if (list.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
      const roomList = (state.rooms || []).filter((r) => r.kind !== 'text');
      list.replaceChildren(...state.online.map((u) => {
        const li = el('li', 'admin-row');
        const who = el('div', 'admin-who');
        who.append(el('span', 'admin-avatar', [...u.name][0] || '?'));
        const name = el('div', 'admin-name');
        name.append(el('b', null, u.name));
        const badges = el('span', 'admin-badges');
        if (u.sharing) badges.append(el('span', 'admin-badge is-live', 'Transmitindo'));
        if (u.voice) badges.append(el('span', 'admin-badge is-online', 'Na voz'));
        if (u.admin) badges.append(el('span', 'admin-badge is-admin', 'Administração'));
        if (u.since) badges.append(el('span', 'admin-badge', `desde ${when(u.since)}`));
        name.append(badges);
        who.append(name);
        const tools = el('div', 'admin-tools');
        if (roomList.length > 1) {
          const where = el('select', 'admin-input admin-input-small');
          where.setAttribute('aria-label', `Sala de ${u.name}`);
          for (const r of roomList) {
            const o = el('option', null, r.temp ? `${r.name} (temporária)` : r.name);
            o.value = r.id;
            o.selected = r.id === u.room;
            where.append(o);
          }
          where.addEventListener('change', async () => {
            const res = await ask('user-move', { id: u.id, room: where.value });
            message(msg, res.error || `${u.name} foi para outra sala.`, !res.error);
            view.refresh();
          });
          tools.append(where);
        } else if (roomList[0]) badges.append(el('span', 'admin-badge', roomList[0].name));
        tools.append(holdButton('Desconectar', 'btn btn-small btn-danger-soft', 'Segure para desconectar', `Desconectar ${u.name} da sala?`, async () => {
          const res = await ask('kick', { id: u.id });
          message(msg, res.error || `${u.name} foi desconectado.`, !res.error);
          view.refresh();
        }));
        li.append(who, tools);
        return li;
      }));
    };
  }

  // ---------- salas ----------
  // As fixas ficam sempre lá (a primeira é onde todo mundo entra). As temporárias aparecem
  // aqui também, enquanto existem.
  function buildRooms(panel, view) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Criar sala'));
    card.append(el('p', 'admin-hint', 'Salas de voz têm transmissões, voz e chat; quem entra começa na primeira. Canais de texto têm só o chat e guardam todas as mensagens.'));
    const row = el('div', 'admin-create admin-create-bot');
    const kind = el('select', 'admin-input admin-input-small');
    kind.setAttribute('aria-label', 'Tipo');
    for (const [value, label] of [['voice', 'Sala de voz'], ['text', 'Canal de texto']]) {
      const o = el('option', null, label);
      o.value = value;
      kind.append(o);
    }
    const name = input({ placeholder: 'Nome', maxLength: 32, autocomplete: 'off' });
    name.setAttribute('aria-label', 'Nome da sala nova');
    const create = button('Criar', 'btn btn-primary');
    row.append(kind, name, create);
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    card.append(row, msg);
    create.addEventListener('click', async () => {
      create.disabled = true;
      const res = await ask('room-create', { name: name.value, kind: kind.value });
      create.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      message(msg, res.room.kind === 'text' ? `Canal ${res.room.name} criado.` : `Sala ${res.room.name} criada.`, true);
      name.value = '';
      view.refresh();
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') create.click(); });

    const listCard = el('div', 'admin-card');
    listCard.append(el('h2', null, 'Salas'));
    const list = el('ul', 'admin-list admin-rooms');
    const listMsg = el('p', 'admin-msg');
    listMsg.setAttribute('role', 'status');
    listCard.append(list, listMsg);
    panel.append(card, listCard);
    let renaming = null; // id da sala com o nome sendo editado
    let last = null;

    // A lista atualiza a cada 5 s: com um nome sendo digitado, espera.
    return function render(state) {
      last = state;
      if (renaming && list.querySelector('input') === document.activeElement) return;
      paint(state);
    };
    function paint(state) {
      const all = state.rooms || [];
      const fixed = all.filter((r) => !r.temp);
      const voice = fixed.filter((r) => r.kind !== 'text');
      if (!all.length) { list.replaceChildren(el('li', 'admin-empty', 'Nenhuma sala.')); return; }
      list.replaceChildren(...all.map((r) => {
        const li = el('li', 'admin-row');
        li.dataset.room = r.id;
        const who = el('div', 'admin-who');
        const info = el('div', 'admin-name');
        const title = el('b', null, r.kind === 'text' ? `# ${r.name}` : r.name);
        info.append(title);
        const badges = el('span', 'admin-badges');
        if (r.id === voice[0]?.id) badges.append(el('span', 'admin-badge is-online', 'Entrada'));
        if (r.temp) badges.append(el('span', 'admin-badge', 'Temporária'));
        if (r.kind === 'text') badges.append(el('span', 'admin-badge', 'Canal de texto'));
        const people = r.people || 0;
        if (r.kind !== 'text') badges.append(el('span', 'admin-badge', people === 1 ? '1 pessoa' : `${people} pessoas`));
        if (r.bots) badges.append(el('span', 'admin-badge', r.bots === 1 ? '1 bot' : `${r.bots} bots`));
        info.append(badges);
        who.append(info);
        const tools = el('div', 'admin-tools');
        if (renaming === r.id) {
          const field = input({ value: r.name, maxLength: 32, autocomplete: 'off' });
          field.setAttribute('aria-label', `Nome novo da sala ${r.name}`);
          const save = button('Salvar', 'btn btn-primary btn-small', async () => {
            const res = await ask('room-rename', { id: r.id, name: field.value });
            if (res.error) { message(listMsg, res.error); return; }
            renaming = null;
            field.blur();
            message(listMsg, 'Nome salvo.', true);
            view.refresh();
          });
          field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); if (e.key === 'Escape') { renaming = null; paint(last); } });
          info.replaceChildren(field);
          tools.append(save, button('Cancelar', 'btn btn-small', () => { renaming = null; paint(last); }));
          setTimeout(() => field.focus(), 0);
        } else {
          tools.append(button('Renomear', 'btn btn-small', () => { renaming = r.id; paint(last); }));
          if (!r.temp) {
            const i = fixed.indexOf(r);
            const up = button('↑', 'btn btn-small', async () => { const res = await ask('room-move', { id: r.id, dir: -1 }); if (res.error) message(listMsg, res.error); view.refresh(); });
            up.title = 'Subir'; up.setAttribute('aria-label', `Subir ${r.name}`); up.disabled = i === 0;
            const down = button('↓', 'btn btn-small', async () => { const res = await ask('room-move', { id: r.id, dir: 1 }); if (res.error) message(listMsg, res.error); view.refresh(); });
            down.title = 'Descer'; down.setAttribute('aria-label', `Descer ${r.name}`); down.disabled = i === fixed.length - 1;
            tools.append(up, down);
          }
          tools.append(holdButton('Apagar o chat', 'btn btn-small', 'Segure para apagar', `Apagar as mensagens do chat da sala ${r.name}?`, async () => {
            const res = await ask('chat-clear', { room: r.id });
            message(listMsg, res.error || `Chat da sala ${r.name} apagado.`, !res.error);
          }));
          const extra = people || r.bots ? ` Quem está nela vai para ${r.id === voice[0]?.id ? voice[1]?.name : voice[0]?.name}.` : '';
          const what = r.kind === 'text' ? `o canal ${r.name} e todas as mensagens dele` : `a sala ${r.name}`;
          const del = holdButton('Apagar', 'btn btn-small btn-danger-soft', 'Segure para apagar', `Apagar ${what}?${extra}`, async () => {
            const res = await ask('room-delete', { id: r.id });
            message(listMsg, res.error || (r.kind === 'text' ? `Canal ${r.name} apagado.` : `Sala ${r.name} apagada.`), !res.error);
            view.refresh();
          });
          del.disabled = !r.temp && (fixed.length < 2 || (r.kind !== 'text' && voice.length < 2));
          if (del.disabled) del.title = 'Precisa ter pelo menos uma sala de voz.';
          tools.append(del);
        }
        li.append(who, tools);
        return li;
      }));
    };
  }

  // ---------- configurações da sala ----------

  function buildRoom(panel, view, me) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Configurações'));
    card.append(el('p', 'admin-hint', 'Valem na hora para todos e ficam salvas no servidor.'));
    const form = el('div', 'admin-form');
    const field = (label, control, hint) => {
      const row = el('label', 'admin-field');
      row.append(el('span', 'admin-label', label), control);
      if (hint) row.append(el('small', 'admin-hint', hint));
      form.append(row);
      return control;
    };
    const roomName = field('Nome do servidor', input({ maxLength: 40, placeholder: 'Web Screen Share' }), 'Aparece na tela de entrada e em cima da lista de salas.');
    const notice = field('Recado na tela de entrada', input({ maxLength: 200, placeholder: me ? 'Exemplo: peça a sua conta ao administrador' : 'Bem-vindos à sala' }));
    const sharing = el('select', 'admin-input');
    for (const [value, label] of [['all', 'Todo mundo'], ['admins', 'Só contas com administração']]) {
      const o = el('option', null, label);
      o.value = value;
      sharing.append(o);
    }
    if (me) field('Quem pode transmitir', sharing, 'Vale para transmissões pela sala, pelo app e pelo OBS.');
    const check = (label, hint) => {
      const row = el('label', 'admin-check');
      const box = input({ type: 'checkbox' });
      box.className = '';
      row.append(box, el('span', null, label));
      form.append(row);
      if (hint) form.append(el('small', 'admin-hint admin-check-hint', hint));
      return box;
    };
    const tempRooms = check('Salas temporárias', 'Qualquer pessoa pode criar uma sala, que some quando a última pessoa sai.');
    const control = check('Controle remoto', 'Permite que quem transmite libere teclado, mouse e gamepad para os outros.');
    const obs = check('Transmissão pelo OBS', '');
    // O texto depende de o servidor ter o OBS (preenchido no render).
    const obsHint = el('small', 'admin-hint admin-check-hint');
    form.append(obsHint);
    const maxUsers = field('Limite de pessoas no servidor', input({ type: 'number', min: 0, max: 500, step: 1 }), '0: sem limite (somando todas as salas).');
    const chatHistory = field('Mensagens guardadas no chat', input({ type: 'number', min: 0, max: 1000, step: 1 }), 'Nas salas de voz, quem entra vê as últimas mensagens. Com 0, o chat não guarda nada. Os canais de texto guardam tudo.');
    const actions = el('div', 'admin-actions');
    const save = button('Salvar', 'btn btn-primary');
    const clear = button('Apagar o chat de todas as salas', 'btn btn-danger-soft');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    actions.append(save, clear);
    card.append(form, actions, msg);
    panel.append(card);
    let dirty = false;
    form.addEventListener('input', () => { dirty = true; message(msg, ''); });
    form.addEventListener('change', () => { dirty = true; });
    save.addEventListener('click', async () => {
      const settings = {
        roomName: roomName.value,
        notice: notice.value,
        ...(me ? { sharing: sharing.value } : {}),
        control: control.checked,
        tempRooms: tempRooms.checked,
        obs: obs.checked,
        maxUsers: Math.max(0, Math.min(500, Math.round(Number(maxUsers.value) || 0))),
        chatHistory: Math.max(0, Math.min(1000, Math.round(Number(chatHistory.value) || 0))),
      };
      save.disabled = true;
      const res = await ask('settings', { settings });
      save.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      dirty = false;
      message(msg, 'Salvo.', true);
      view.refresh();
    });
    const clearAll = async () => {
      const res = await ask('chat-clear', {});
      message(msg, res.error || 'O histórico do chat foi apagado.', !res.error);
    };
    if (window.WssMotion) window.WssMotion.hold(clear, { ms: 1100, hint: 'Segure para apagar', onConfirm: clearAll });
    else clear.addEventListener('click', () => { if (window.confirm('Apagar todas as mensagens do chat de todas as salas?')) clearAll(); });
    return function render(state) {
      if (dirty) return; // não atropela o que está sendo editado
      const s = state.settings;
      roomName.value = s.roomName;
      notice.value = s.notice;
      sharing.value = s.sharing === 'admins' ? 'admins' : 'all';
      control.checked = s.control;
      tempRooms.checked = s.tempRooms !== false;
      obs.checked = s.obs;
      obs.disabled = !state.server.obs;
      obsHint.textContent = state.server.obs ? 'Desligado, ninguém inicia novas transmissões pelo OBS.' : 'O OBS não está configurado neste servidor.';
      maxUsers.value = String(s.maxUsers);
      chatHistory.value = String(s.chatHistory);
    };
  }

  function buildMe(panel, me) {
    const card = el('div', 'admin-card');
    // A senha do Admin vem do servidor: não troca por aqui.
    if (me.root && me.fixedPassword) {
      card.append(el('h2', null, 'Senha da conta Admin'),
        el('p', 'admin-hint', 'A senha da conta Admin é o ADMIN_PASSWORD do servidor. Para trocar, mude a variável e reinicie o container.'));
      panel.append(card);
      return () => {};
    }
    card.append(el('h2', null, 'Trocar a minha senha'));
    const current = input({ type: 'password', placeholder: 'Senha atual', maxLength: 200, autocomplete: 'current-password' });
    const next = input({ type: 'password', placeholder: 'Senha nova (pelo menos 6 caracteres)', maxLength: 200, autocomplete: 'new-password' });
    const again = input({ type: 'password', placeholder: 'Repita a senha nova', maxLength: 200, autocomplete: 'new-password' });
    for (const [i, label] of [[current, 'Senha atual'], [next, 'Senha nova'], [again, 'Repita a senha nova']]) i.setAttribute('aria-label', label);
    const save = button('Trocar senha', 'btn btn-primary');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    const fields = el('div', 'admin-fields');
    fields.append(current, next, again);
    card.append(fields, save, msg);
    if (me.root) card.append(el('p', 'admin-hint', 'Esqueceu a senha do Admin? Defina o ADMIN_PASSWORD no servidor e reinicie o container: ele passa a ser a senha do Admin.'));
    panel.append(card);
    save.addEventListener('click', async () => {
      if (next.value.length < 6) { message(msg, 'A senha nova precisa de pelo menos 6 caracteres.'); return; }
      if (next.value !== again.value) { message(msg, 'As duas senhas novas não estão iguais.'); return; }
      save.disabled = true;
      const res = await ask('password', { current: current.value, next: next.value });
      save.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      current.value = '';
      next.value = '';
      again.value = '';
      message(msg, 'Senha trocada. As sessões da sua conta na sala foram desconectadas.', true);
    });
    return () => {};
  }

  function buildServer(panel) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, 'Servidor'));
    const dl = el('dl', 'admin-facts');
    card.append(dl);
    card.append(el('p', 'admin-hint', 'As configurações ficam em settings.json na pasta de dados do servidor.'));
    panel.append(card);
    return function render(state) {
      const facts = [
        ['Versão', state.server.version],
        ['Ligado desde', when(state.server.startedAt)],
        ['Transmissão pelo OBS', state.server.obs ? (state.settings.obs ? 'disponível' : 'desligada nas configurações') : 'não configurada'],
        ['Na sala agora', String(state.online.length)],
      ];
      dl.replaceChildren(...facts.flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v)]));
    };
  }

  // ---------- abrir / fechar ----------

  function open(first) {
    close();
    const me = mode.accounts && first && first.me ? first.me : null;
    // A conta Admin não usa a sala: a sessão que veio da sala (mesmo navegador) sai de lá.
    if (me && me.root) try { localStorage.removeItem('wss-session'); } catch {}
    const ui = build(root, logout, me);
    const view = { refresh: null };
    const renders = [
      ...(me ? [buildAccounts(ui.panels.accounts, view, me), buildMe(ui.panels.me, me)] : []),
      buildOnline(ui.panels.online, view, me),
      buildRooms(ui.panels.rooms, view),
      buildRoom(ui.panels.room, view, me),
      buildBots(ui.panels.bots, view),
      buildServer(ui.panels.server),
      window.WssAdminDiagnostics({panels:ui.panels, el, button, ask, when, refresh:()=>view.refresh()}),
    ];
    const error = el('p', 'admin-msg is-bad admin-load-error');
    error.hidden = true;
    root.querySelector('.admin-main').prepend(error);
    let loading = null;
    view.refresh = async () => {
      if (loading) return loading;
      loading = ask('state', {}).then((state) => {
        loading = null;
        if (current !== view) return;
        if (state.error) {
          error.textContent = state.error;
          error.hidden = false;
          return;
        }
        error.hidden = true;
        ui.setRoomName(state.settings.roomName);
        for (const render of renders) render(state);
      });
      return loading;
    };
    current = view;
    root.hidden = false;
    login.hidden = true;
    if (first && first.settings) {
      ui.setRoomName(first.settings.roomName);
      for (const render of renders) render(first);
    } else view.refresh();
    timer = setInterval(view.refresh, 5000);
  }

  const root = document.getElementById('admin');
  const login = document.getElementById('login');
  const form = document.getElementById('admin-login');
  const error = document.getElementById('error');
  const newpassForm = document.getElementById('admin-newpass');
  const newpassError = document.getElementById('newpass-error');
  let current = null;
  let timer;
  let mode = { accounts: false };
  let ticket = null; // primeiro acesso: a sessão provisória, pra criar a senha

  function close() {
    clearInterval(timer);
    current = null;
    root.replaceChildren();
    root.hidden = true;
    login.hidden = false;
    form.hidden = false;
    newpassForm.hidden = true;
  }

  async function ask(action, data = {}) {
    try {
      const options = action === 'state' || action === 'mode' ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1' },
        body: JSON.stringify(data),
      };
      const response = await fetch('/admin/api/' + action, { ...options, cache: 'no-store' });
      const result = await response.json();
      if (response.status === 401 && current) {
        close();
        error.textContent = result.error;
      }
      return result;
    } catch {
      return { error: 'Não foi possível acessar o servidor.' };
    }
  }

  async function logout() {
    const result = await ask('logout');
    if (result.error) { window.alert(result.error); return; }
    // Saiu: nesta aba, não entra de novo sozinho com a sessão da sala.
    try { sessionStorage.setItem('wss-admin-out', '1'); } catch {}
    close();
  }
  const enter = () => ask('state').then((state) => {
    if (state.settings) open(state);
    else error.textContent = state.error || 'Não foi possível abrir o painel.';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const password = document.getElementById('password');
    const nick = document.getElementById('nick');
    const result = await ask('login', mode.accounts ? { nick: nick.value, password: password.value } : { password: password.value });
    error.textContent = result.error || '';
    if (result.mustChange) {
      ticket = result.ticket;
      password.value = '';
      form.hidden = true;
      newpassForm.hidden = false;
      document.getElementById('newpass-nick').textContent = result.nick;
      newpassError.textContent = '';
      document.getElementById('newpass').focus();
      return;
    }
    if (result.ok) {
      form.reset();
      try { sessionStorage.removeItem('wss-admin-out'); } catch {}
      enter();
    }
  });
  newpassForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const next = document.getElementById('newpass').value;
    if (next.length < 6) { newpassError.textContent = 'A senha precisa de pelo menos 6 caracteres.'; return; }
    if (next !== document.getElementById('newpass2').value) { newpassError.textContent = 'As duas senhas não estão iguais.'; return; }
    const result = await ask('new-password', { ticket, next });
    if (!result.ok) { newpassError.textContent = result.error || 'Não foi possível salvar a senha.'; return; }
    ticket = null;
    newpassForm.reset();
    enter();
  });

  // Com contas: nick e senha (de uma conta com administração); se este navegador estiver
  // na sala com uma conta assim, entra direto com a sessão dela.
  function useAccounts() {
    const nick = document.getElementById('nick'), password = document.getElementById('password');
    nick.hidden = false;
    nick.required = true;
    document.getElementById('login-sub').textContent = 'Entre com uma conta com administração.';
    password.placeholder = 'Senha';
    password.setAttribute('aria-label', 'Senha');
  }
  ask('mode').then(async (value) => {
    mode = value && typeof value.accounts === 'boolean' ? value : { accounts: false };
    if (mode.accounts) useAccounts();
    if (typeof value?.version === 'string' && value.version) document.getElementById('admin-version').textContent = value.version === 'dev' ? 'versão de desenvolvimento' : `versão ${value.version}`;
    const state = await ask('state');
    if (state.settings && !current) { open(state); return; }
    let session = null, out = false;
    try { session = localStorage.getItem('wss-session'); out = sessionStorage.getItem('wss-admin-out') === '1'; } catch {}
    if (mode.accounts && session && !out) {
      const result = await ask('login', { session });
      if (result.ok) { enter(); return; }
    }
    if (state.error && !/^Entre com/.test(state.error)) error.textContent = state.error;
    (mode.accounts ? document.getElementById('nick') : document.getElementById('password')).focus();
  });
})();
