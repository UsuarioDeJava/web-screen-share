(function () {
  'use strict';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  // A primeira sala vem pronta com o nome em português; com outro nome, vale o que deram a ela.
  const roomLabel = (r) => (r.id === 'sala' && r.name === 'Geral' ? __('Geral') : r.name); // i18n-ok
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
  const when = (ms) => (ms ? new Date(ms).toLocaleString(WssI18n.times(), { dateStyle: 'short', timeStyle: 'short' }) : '');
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
    ['accounts', __('Contas'), true],
    ['online', __('Online agora')],
    ['rooms', __('Salas')],
    ['room', __('Configurações')],
    ['bots', __('Bots')],
    ['me', __('Minha conta'), true],
    ['server', __('Servidor e contêiner')],
    ['streams', __('Transmissões')],
    ['monitor', __('Monitoramento')],
    ['errors', __('Erros agrupados')],
  ];

  function build(root, onLogout, me) {
    root.replaceChildren();
    const wrap = el('div', 'admin-wrap');
    const head = el('header', 'admin-head');
    const titles = el('div');
    const title = el('h1', 'admin-title', __('Administração'));
    // O título diz o que é a página; o nome da sala vai na linha de baixo.
    const sub = el('p', 'admin-sub', `Web Screen Share`);
    titles.append(title, sub);
    const actions = el('div', 'admin-head-actions');
    if (me) actions.append(el('span', 'admin-hint', __('Conta: {name}', { name: me.nick })));
    actions.append(button(__('Sair'), 'btn admin-logout', onLogout));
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
    card.append(el('h2', null, __('Criar conta')));
    card.append(el('p', 'admin-hint', owner
      ? __('Nick e senha provisória. A pessoa cria a própria senha no primeiro acesso.')
      : __('Nick e senha provisória. A pessoa cria a própria senha no primeiro acesso. Só o dono do servidor cria contas de administração.')));
    const row = el('div', 'admin-create');
    const nick = input({ placeholder: __('Nick'), maxLength: 24, autocomplete: 'off' });
    nick.setAttribute('aria-label', __('Nick da conta nova'));
    const pass = input({ placeholder: __('Senha provisória'), maxLength: 200, autocomplete: 'off' });
    pass.setAttribute('aria-label', __('Senha provisória'));
    const gen = button(__('Gerar'), 'btn admin-gen', () => { pass.value = readablePassword(); });
    row.append(nick, pass, gen);
    const adminLabel = el('label', 'admin-check');
    const adminBox = input({ type: 'checkbox' });
    adminBox.className = '';
    adminLabel.append(adminBox, el('span', null, __('Administração')));
    adminLabel.hidden = !owner;
    const create = button(__('Criar conta'), 'btn btn-primary admin-create-btn');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    create.addEventListener('click', async () => {
      const password = pass.value || readablePassword();
      create.disabled = true;
      const res = await ask('account-create', { nick: nick.value, password, admin: owner && adminBox.checked });
      create.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      message(msg, __('Conta de {nick} criada. Senha provisória: {password}', { nick: res.account.nick, password }), true);
      nick.value = '';
      pass.value = '';
      adminBox.checked = false;
      view.refresh();
    });
    card.append(row, adminLabel, create, msg);

    const listCard = el('div', 'admin-card');
    listCard.append(el('h2', null, __('Contas')));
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
        if (a.root) badges.append(el('span', 'admin-badge is-root', __('Admin')));
        else if (a.admin) badges.append(el('span', 'admin-badge is-admin', __('Administração')));
        if (a.mustChange) badges.append(el('span', 'admin-badge is-temp', __('Senha provisória')));
        if (a.online) badges.append(el('span', 'admin-badge is-online', __('Na sala')));
        if (a.id === meId) badges.append(el('span', 'admin-badge', __('Você')));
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
        if (!manage && !self) tools.append(el('small', 'admin-hint', __('Só o dono do servidor mexe nesta conta.')));
        if (manage || self) tools.append(button(__('Renomear'), 'btn btn-small', () => openEditor((box) => {
          const field = input({ value: a.nick, maxLength: 24 });
          field.setAttribute('aria-label', __('Novo nick para {nick}', { nick: a.nick }));
          const save = button(__('Salvar'), 'btn btn-primary btn-small');
          const cancel = button(__('Cancelar'), 'btn btn-small', () => { editor.hidden = true; });
          const out = el('span', 'admin-msg');
          save.addEventListener('click', async () => {
            const res = await ask('account-rename', { id: a.id, nick: field.value });
            if (res.error) { message(out, res.error); return; }
            editor.hidden = true;
            message(listMsg, __('Agora é {nick}.', { nick: res.account.nick }), true);
            view.refresh();
          });
          box.append(field, save, cancel, out);
          field.focus();
          field.select();
        })));
        if (!self && manage) tools.append(button(__('Senha nova'), 'btn btn-small', () => openEditor((box) => {
          const field = input({ value: readablePassword(), maxLength: 200 });
          field.setAttribute('aria-label', __('Nova senha provisória para {nick}', { nick: a.nick }));
          const save = button(__('Dar essa senha'), 'btn btn-primary btn-small');
          const cancel = button(__('Cancelar'), 'btn btn-small', () => { editor.hidden = true; });
          const out = el('span', 'admin-msg');
          save.addEventListener('click', async () => {
            const password = field.value;
            const res = await ask('account-update', { id: a.id, password });
            if (res.error) { message(out, res.error); return; }
            editor.hidden = true;
            message(listMsg, __('Nova senha provisória de {nick}: {password}', { nick: a.nick, password }), true);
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
            message(listMsg, box.checked ? __('{nick} agora tem administração.', { nick: a.nick }) : __('{nick} não tem mais administração.', { nick: a.nick }), true);
            view.refresh();
          });
          adminLabel.append(box, el('span', null, __('Administração')));
          adminLabel.hidden = !owner;
          tools.append(adminLabel);
          const remove = holdButton(__('Apagar'), 'btn btn-small btn-danger-soft', __('Segure para apagar'), __('Apagar a conta de {nick}? Ela sai da sala na hora e não entra mais.', { nick: a.nick }), async () => {
            const res = await ask('account-delete', { id: a.id });
            if (res.error) { message(listMsg, res.error); return; }
            message(listMsg, __('Conta de {nick} apagada.', { nick: a.nick }), true);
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
    card.append(el('h2', null, __('Criar bot')));
    card.append(el('p', 'admin-hint', __('Bots entram na sala com um token para usar o chat, a voz e transmitir.')));
    const row = el('div', 'admin-create admin-create-bot');
    const name = input({ placeholder: __('Nome do bot'), maxLength: 24, autocomplete: 'off' });
    name.setAttribute('aria-label', __('Nome do bot novo'));
    const create = button(__('Criar'), 'btn btn-primary');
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
      const copy = button(__('Copiar'), 'btn btn-small', async () => {
        try { await navigator.clipboard.writeText(token); if (window.WssMotion) window.WssMotion.confirm(copy); else copy.textContent = __('Copiado'); } catch { copy.textContent = __('Selecione e copie'); }
      });
      tokenBox.append(el('p', 'admin-hint', __('Token de {name}. Ele não será exibido novamente.', { name: bot.name })), code, copy);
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
    listCard.append(el('h2', null, __('Bots')));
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
      if (!rows.length) { list.replaceChildren(el('li', 'admin-empty', __('Nenhum bot ainda.'))); return; }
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
        if (b.online) badges.append(el('span', 'admin-badge is-online', __('Online')));
        const voiceRooms = (state.rooms || []).filter((r) => r.kind !== 'text');
        const home = voiceRooms.find((r) => r.id === b.room) || voiceRooms[0];
        if (home && voiceRooms.filter((r) => !r.temp).length > 1) badges.append(el('span', 'admin-badge', roomLabel(home)));
        else if (b.seenAt) badges.append(el('span', 'admin-badge', __('Visto em {when}', { when: when(b.seenAt) })));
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
        tools.append(button(__('Editar perfil'), 'btn btn-small', () => {
          if (editing.has(b.id)) { editing.delete(b.id); editor.hidden = true; return; }
          editing.add(b.id);
          buildBotEditor(editor, b);
          editor.hidden = false;
        }));
        tools.append(holdButton(__('Gerar outro token'), 'btn btn-small', __('Segure para gerar'), __('Gerar um novo token para {name}? O atual deixa de valer e o bot sai da sala.', { name: b.name }), async () => {
          const res = await ask('bot-token', { id: b.id });
          if (res.error) { message(listMsg, res.error); return; }
          showToken(res.bot, res.token);
          view.refresh();
        }));
        tools.append(holdButton(__('Apagar'), 'btn btn-small btn-danger-soft', __('Segure para apagar'), __('Apagar o {name}? Ele sai da sala e o token para de valer.', { name: b.name }), async () => {
          const res = await ask('bot-delete', { id: b.id });
          if (res.error) { message(listMsg, res.error); return; }
          message(listMsg, __('{name} apagado.', { name: b.name }), true);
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
      const pick = button(b.avatar ? __('Trocar foto') : __('Pôr foto'), 'btn btn-small', () => file.click());
      const drop = button(__('Tirar foto'), 'btn btn-small', async () => {
        const res = await sendPhoto(b.id, null);
        if (res.error) { message(out, res.error); return; }
        done(__('Foto do {name} tirada.', { name: b.name }));
      });
      drop.hidden = !b.avatar;
      file.addEventListener('change', async () => {
        const chosen = file.files && file.files[0];
        if (!chosen) return;
        if (chosen.size > 5 * 1024 * 1024) { message(out, __('A foto passa de 5 MB.')); return; }
        pick.disabled = true;
        const res = await sendPhoto(b.id, chosen);
        pick.disabled = false;
        if (res.error) { message(out, res.error); return; }
        done(__('Foto do {name} salva.', { name: b.name }));
      });
      photoRow.append(botFace(b, 'admin-avatar admin-avatar-big'), pick, drop, file);

      const field = input({ value: b.name, maxLength: 24, autocomplete: 'off' });
      field.setAttribute('aria-label', __('Nome do {name}', { name: b.name }));
      const color = input({ type: 'color', value: b.color || '#5865f2' });
      color.className = 'admin-color';
      color.setAttribute('aria-label', __('Cor do nome do {name}', { name: b.name }));
      let auto = !b.color;
      const autoLabel = el('label', 'admin-check admin-check-small');
      const autoBox = input({ type: 'checkbox', checked: auto });
      autoBox.className = '';
      autoBox.addEventListener('change', () => { auto = autoBox.checked; color.disabled = auto; });
      color.disabled = auto;
      color.addEventListener('input', () => { auto = false; autoBox.checked = false; });
      autoLabel.append(autoBox, el('span', null, __('Cor automática')));
      const nameRow = el('div', 'admin-bot-field');
      nameRow.append(field, color, autoLabel);
      const fixedRooms = (lastRooms || []).filter((r) => !r.temp && r.kind !== 'text');
      const roomPick = el('select', 'admin-input');
      roomPick.setAttribute('aria-label', __('Sala do {name}', { name: b.name }));
      fixedRooms.forEach((r, i) => {
        const o = el('option', null, i === 0 ? __('{name} (a de entrada)', { name: roomLabel(r) }) : roomLabel(r));
        o.value = i === 0 ? '' : r.id;
        o.selected = b.room ? b.room === r.id : i === 0;
        roomPick.append(o);
      });
      const roomRow = el('label', 'admin-bot-field');
      roomRow.append(el('span', 'admin-label', __('Sala')), roomPick);
      roomRow.hidden = fixedRooms.length < 2;

      const save = button(__('Salvar'), 'btn btn-primary btn-small', async () => {
        save.disabled = true;
        const res = await ask('bot-update', { id: b.id, name: field.value, color: auto ? null : color.value,
          ...(roomRow.hidden ? {} : { room: roomPick.value || null }) });
        save.disabled = false;
        if (res.error) { message(out, res.error); return; }
        done(res.bot.name !== b.name ? __('Renomeado para {name}.', { name: res.bot.name }) : __('Perfil do {name} salvo.', { name: res.bot.name }));
      });
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
      const cancel = button(__('Fechar'), 'btn btn-small', () => { editing.delete(b.id); box.hidden = true; });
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
      if (response.status === 413) return { error: __('A foto passa de 5 MB.') };
      return await response.json();
    } catch {
      return { error: __('Não foi possível acessar o servidor.') };
    }
  }

  function buildOnline(panel, view, me) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, __('Online agora')));
    card.append(el('p', 'admin-hint', me ? __('Quem foi expulso volta quando o tempo acabar ou quando você liberar.')
      : __('Quem foi expulso volta quando o tempo acabar. Sem contas, a pessoa pode voltar com outro nick em outro navegador.')));
    const list = el('ul', 'admin-list');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    card.append(list, msg);
    // Expulsões com prazo e microfones silenciados, inclusive de quem está fora.
    const held = el('div', 'admin-card');
    const heldList = el('ul', 'admin-list');
    held.append(el('h2', null, __('Expulsos e silenciados')), heldList);
    held.hidden = true;
    panel.append(card, held);
    const EXPEL = [[0, __('Só desconectar')], [5, __('5 minutos')], [60, __('1 hora')], [1440, __('1 dia')], [10080, __('7 dias')]];
    const chosen = new Map(); // pessoa -> por quanto tempo (a lista se refaz a cada 5 s)
    const act = async (action, data, done) => {
      const res = await ask(action, data);
      message(msg, res.error || done, !res.error);
      view.refresh();
    };
    function renderHeld({ bans = [], mutes = [] } = {}) {
      held.hidden = !bans.length && !mutes.length;
      const row = (entry, text) => {
        const li = el('li', 'admin-row');
        const who = el('div', 'admin-who');
        const name = el('div', 'admin-name');
        name.append(el('b', null, entry.name), el('span', 'admin-hint', text));
        who.append(el('span', 'admin-avatar', [...entry.name][0] || '?'), name);
        const tools = el('div', 'admin-tools');
        tools.append(button(__('Liberar'), 'btn btn-small', () => act('lift', { id: entry.id }, __('{name} foi liberado.', { name: entry.name }))));
        li.append(who, tools);
        return li;
      };
      heldList.replaceChildren(...bans.map((b) => row(b, __('Expulso até {when}', { when: when(b.until) }))), ...mutes.map((m) => row(m, __('Microfone silenciado'))));
    }
    return function render(state) {
      renderHeld(state.moderation);
      if (!state.online.length) {
        list.replaceChildren(el('li', 'admin-empty', __('Ninguém online agora.')));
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
        if (u.live) badges.append(el('span', 'admin-badge is-live', __('Transmitindo')));
        if (u.voice) badges.append(el('span', 'admin-badge is-online', __('Na voz')));
        if (u.silenced) badges.append(el('span', 'admin-badge is-bad', __('Microfone silenciado')));
        if (u.admin) badges.append(el('span', 'admin-badge is-admin', __('Administração')));
        if (u.since) badges.append(el('span', 'admin-badge', __('desde {when}', { when: when(u.since) })));
        name.append(badges);
        who.append(name);
        const tools = el('div', 'admin-tools');
        if (roomList.length > 1) {
          const where = el('select', 'admin-input admin-input-small');
          where.setAttribute('aria-label', __('Sala de {name}', { name: u.name }));
          for (const r of roomList) {
            const o = el('option', null, r.temp ? __('{name} (temporária)', { name: roomLabel(r) }) : roomLabel(r));
            o.value = r.id;
            o.selected = r.id === u.room;
            where.append(o);
          }
          where.addEventListener('change', async () => {
            const res = await ask('user-move', { id: u.id, room: where.value });
            message(msg, res.error || __('{name} foi para outra sala.', { name: u.name }), !res.error);
            view.refresh();
          });
          tools.append(where);
        } else if (roomList[0]) badges.append(el('span', 'admin-badge', roomLabel(roomList[0])));
        // Contas com administração, só a conta Admin modera.
        const may = !me || me.root || !u.admin;
        if (may && u.live) tools.append(button(__('Parar a transmissão'), 'btn btn-small', () => act('stop-share', { id: u.id }, __('A transmissão de {name} foi encerrada.', { name: u.name }))));
        if (may) {
          tools.append(button(u.silenced ? __('Liberar o microfone') : __('Silenciar o microfone'), 'btn btn-small', () => act('silence', { id: u.id, on: !u.silenced },
            u.silenced ? __('{name} já pode falar.', { name: u.name }) : __('O microfone de {name} foi silenciado.', { name: u.name }))));
          const time = el('select', 'admin-input admin-input-small');
          time.setAttribute('aria-label', __('Expulsar {name} por quanto tempo', { name: u.name }));
          for (const [value, label] of u.bot ? EXPEL.slice(0, 1) : EXPEL) { const o = el('option', null, label); o.value = String(value); o.selected = (chosen.get(u.id) || 0) === value; time.append(o); }
          time.addEventListener('change', () => { chosen.set(u.id, Number(time.value)); time.blur(); });
          tools.append(time, holdButton(__('Expulsar'), 'btn btn-small btn-danger-soft', __('Segure para expulsar'), __('Expulsar {name} da sala?', { name: u.name }), () => {
            const minutes = chosen.get(u.id) || 0;
            act('kick', { id: u.id, minutes }, minutes ? __('{name} foi expulso.', { name: u.name }) : __('{name} foi desconectado.', { name: u.name }));
          }));
        }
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
    card.append(el('h2', null, __('Criar sala')));
    card.append(el('p', 'admin-hint', __('Salas de voz têm transmissões, voz e chat; quem entra começa na primeira. Canais de texto têm só o chat e guardam todas as mensagens.')));
    const row = el('div', 'admin-create admin-create-room');
    const kind = el('select', 'admin-input admin-input-small');
    kind.setAttribute('aria-label', __('Tipo'));
    for (const [value, label] of [['voice', __('Sala de voz')], ['text', __('Canal de texto')]]) {
      const o = el('option', null, label);
      o.value = value;
      kind.append(o);
    }
    const name = input({ placeholder: __('Nome'), maxLength: 32, autocomplete: 'off' });
    name.setAttribute('aria-label', __('Nome da sala nova'));
    const create = button(__('Criar'), 'btn btn-primary');
    row.append(kind, name, create);
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    card.append(row, msg);
    create.addEventListener('click', async () => {
      create.disabled = true;
      const res = await ask('room-create', { name: name.value, kind: kind.value });
      create.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      message(msg, res.room.kind === 'text' ? __('Canal {name} criado.', { name: res.room.name }) : __('Sala {name} criada.', { name: res.room.name }), true);
      name.value = '';
      view.refresh();
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') create.click(); });

    const listCard = el('div', 'admin-card');
    listCard.append(el('h2', null, __('Salas')));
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
      if (!all.length) { list.replaceChildren(el('li', 'admin-empty', __('Nenhuma sala.'))); return; }
      list.replaceChildren(...all.map((r) => {
        const li = el('li', 'admin-row');
        li.dataset.room = r.id;
        const who = el('div', 'admin-who');
        const info = el('div', 'admin-name');
        const title = el('b', null, r.kind === 'text' ? `# ${r.name}` : roomLabel(r));
        info.append(title);
        const badges = el('span', 'admin-badges');
        if (r.id === voice[0]?.id) badges.append(el('span', 'admin-badge is-online', __('Entrada')));
        if (r.temp) badges.append(el('span', 'admin-badge', __('Temporária')));
        if (r.kind === 'text') badges.append(el('span', 'admin-badge', __('Canal de texto')));
        const people = r.people || 0;
        if (r.kind !== 'text') badges.append(el('span', 'admin-badge', __n(people, '{n} pessoa', '{n} pessoas')));
        if (r.bots) badges.append(el('span', 'admin-badge', __n(r.bots, '{n} bot', '{n} bots')));
        info.append(badges);
        who.append(info);
        const tools = el('div', 'admin-tools');
        if (renaming === r.id) {
          const field = input({ value: r.name, maxLength: 32, autocomplete: 'off' });
          field.setAttribute('aria-label', __('Nome novo da sala {name}', { name: roomLabel(r) }));
          const save = button(__('Salvar'), 'btn btn-primary btn-small', async () => {
            const res = await ask('room-rename', { id: r.id, name: field.value });
            if (res.error) { message(listMsg, res.error); return; }
            renaming = null;
            field.blur();
            message(listMsg, __('Nome salvo.'), true);
            view.refresh();
          });
          field.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); if (e.key === 'Escape') { renaming = null; paint(last); } });
          info.replaceChildren(field);
          tools.append(save, button(__('Cancelar'), 'btn btn-small', () => { renaming = null; paint(last); }));
          setTimeout(() => field.focus(), 0);
        } else {
          tools.append(button(__('Renomear'), 'btn btn-small', () => { renaming = r.id; paint(last); }));
          if (!r.temp) {
            const i = fixed.indexOf(r);
            const up = button('↑', 'btn btn-small', async () => { const res = await ask('room-move', { id: r.id, dir: -1 }); if (res.error) message(listMsg, res.error); view.refresh(); });
            up.title = __('Subir'); up.setAttribute('aria-label', __('Subir {name}', { name: roomLabel(r) })); up.disabled = i === 0;
            const down = button('↓', 'btn btn-small', async () => { const res = await ask('room-move', { id: r.id, dir: 1 }); if (res.error) message(listMsg, res.error); view.refresh(); });
            down.title = __('Descer'); down.setAttribute('aria-label', __('Descer {name}', { name: roomLabel(r) })); down.disabled = i === fixed.length - 1;
            tools.append(up, down);
          }
          tools.append(holdButton(__('Apagar o chat'), 'btn btn-small', __('Segure para apagar'), __('Apagar as mensagens do chat da sala {name}?', { name: roomLabel(r) }), async () => {
            const res = await ask('chat-clear', { room: r.id });
            message(listMsg, res.error || __('Chat da sala {name} apagado.', { name: roomLabel(r) }), !res.error);
          }));
          const extra = people || r.bots ? ` ${__('Quem está nela vai para {name}.', { name: r.id === voice[0]?.id ? voice[1]?.name : voice[0]?.name })}` : '';
          const question = r.kind === 'text' ? __('Apagar o canal {name} e todas as mensagens dele?', { name: roomLabel(r) }) : __('Apagar a sala {name}?', { name: roomLabel(r) });
          const del = holdButton(__('Apagar'), 'btn btn-small btn-danger-soft', __('Segure para apagar'), `${question}${extra}`, async () => {
            const res = await ask('room-delete', { id: r.id });
            message(listMsg, res.error || (r.kind === 'text' ? __('Canal {name} apagado.', { name: roomLabel(r) }) : __('Sala {name} apagada.', { name: roomLabel(r) })), !res.error);
            view.refresh();
          });
          del.disabled = !r.temp && (fixed.length < 2 || (r.kind !== 'text' && voice.length < 2));
          if (del.disabled) del.title = __('Precisa ter pelo menos uma sala de voz.');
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
    card.append(el('h2', null, __('Configurações')));
    card.append(el('p', 'admin-hint', __('Valem na hora para todos e ficam salvas no servidor.')));
    const form = el('div', 'admin-form');
    const field = (label, control, hint) => {
      const row = el('label', 'admin-field');
      row.append(el('span', 'admin-label', label), control);
      if (hint) row.append(el('small', 'admin-hint', hint));
      form.append(row);
      return control;
    };
    const roomName = field(__('Nome do servidor'), input({ maxLength: 40, placeholder: 'Web Screen Share' }), __('Aparece na tela de entrada e em cima da lista de salas.'));
    const notice = field(__('Recado na tela de entrada'), input({ maxLength: 200, placeholder: me ? __('Exemplo: peça a sua conta ao administrador') : __('Bem-vindos à sala') }));
    const sharing = el('select', 'admin-input');
    for (const [value, label] of [['all', __('Todo mundo')], ['admins', __('Só contas com administração')]]) {
      const o = el('option', null, label);
      o.value = value;
      sharing.append(o);
    }
    if (me) field(__('Quem pode transmitir'), sharing, __('Vale para transmissões pela sala, pelo app e pelo OBS.'));
    const check = (label, hint) => {
      const row = el('label', 'admin-check');
      const box = input({ type: 'checkbox' });
      box.className = '';
      row.append(box, el('span', null, label));
      form.append(row);
      if (hint) form.append(el('small', 'admin-hint admin-check-hint', hint));
      return box;
    };
    const tempRooms = check(__('Salas temporárias'), __('Qualquer pessoa pode criar uma sala, que some quando a última pessoa sai.'));
    const control = check(__('Controle remoto'), __('Permite que quem transmite libere teclado, mouse e gamepad para os outros.'));
    const obs = check(__('Transmissão pelo OBS'), '');
    // O texto depende de o servidor ter o OBS (preenchido no render).
    const obsHint = el('small', 'admin-hint admin-check-hint');
    form.append(obsHint);
    // Com contas: quanto tempo sem usar até a conta sair sozinha.
    const sessionDays = el('select', 'admin-input');
    for (const [days, label] of [[7, __('7 dias')], [30, __('30 dias')], [60, __('60 dias')], [180, __('180 dias')], [365, __('1 ano')], [0, __('Nunca')]]) sessionDays.append(new Option(label, String(days)));
    if (me) field(__('Sair da conta depois de ficar sem usar por'), sessionDays);
    const maxUsers = field(__('Limite de pessoas no servidor'), input({ type: 'number', min: 0, max: 500, step: 1 }), __('0: sem limite (somando todas as salas).'));
    const chatHistory = field(__('Mensagens guardadas no chat'), input({ type: 'number', min: 0, max: 1000, step: 1 }), __('Nas salas de voz, quem entra vê as últimas mensagens. Com 0, o chat não guarda nada. Os canais de texto guardam tudo.'));
    const fileLimit = field(__('Tamanho máximo dos arquivos do chat, em MB'), input({ type: 'number', min: 0, max: 2048, step: 1 }), __('Vídeos, PDFs, zips e outros. Com 0, o chat só aceita imagens.'));
    const actions = el('div', 'admin-actions');
    const save = button(__('Salvar'), 'btn btn-primary');
    const clear = button(__('Apagar o chat de todas as salas'), 'btn btn-danger-soft');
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
        ...(me ? { sharing: sharing.value, sessionDays: Number(sessionDays.value) } : {}),
        control: control.checked,
        tempRooms: tempRooms.checked,
        obs: obs.checked,
        maxUsers: Math.max(0, Math.min(500, Math.round(Number(maxUsers.value) || 0))),
        chatHistory: Math.max(0, Math.min(1000, Math.round(Number(chatHistory.value) || 0))),
        fileLimitMb: Math.max(0, Math.min(2048, Math.round(Number(fileLimit.value) || 0))),
      };
      save.disabled = true;
      const res = await ask('settings', { settings });
      save.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      dirty = false;
      message(msg, __('Salvo.'), true);
      view.refresh();
    });
    const clearAll = async () => {
      const res = await ask('chat-clear', {});
      message(msg, res.error || __('O histórico do chat foi apagado.'), !res.error);
    };
    if (window.WssMotion) window.WssMotion.hold(clear, { ms: 1100, hint: __('Segure para apagar'), onConfirm: clearAll });
    else clear.addEventListener('click', () => { if (window.confirm(__('Apagar todas as mensagens do chat de todas as salas?'))) clearAll(); });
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
      obsHint.textContent = state.server.obs ? __('Desligado, ninguém inicia novas transmissões pelo OBS.') : __('O OBS não está configurado neste servidor.');
      maxUsers.value = String(s.maxUsers);
      chatHistory.value = String(s.chatHistory);
      fileLimit.value = String(s.fileLimitMb);
      const days = String(s.sessionDays ?? 60);
      if (![...sessionDays.options].some((o) => o.value === days)) sessionDays.append(new Option(__n(Number(days), '{n} dia', '{n} dias'), days));
      sessionDays.value = days;
    };
  }

  function buildMe(panel, me) {
    const card = el('div', 'admin-card');
    // A senha do Admin vem do servidor: não troca por aqui.
    if (me.root && me.fixedPassword) {
      card.append(el('h2', null, __('Senha da conta Admin')),
        el('p', 'admin-hint', __('A senha da conta Admin é o ADMIN_PASSWORD do servidor. Para trocar, mude a variável e reinicie o container.')));
      panel.append(card);
      return () => {};
    }
    card.append(el('h2', null, __('Trocar a minha senha')));
    const current = input({ type: 'password', placeholder: __('Senha atual'), maxLength: 200, autocomplete: 'current-password' });
    const next = input({ type: 'password', placeholder: __('Senha nova (pelo menos 6 caracteres)'), maxLength: 200, autocomplete: 'new-password' });
    const again = input({ type: 'password', placeholder: __('Repita a senha nova'), maxLength: 200, autocomplete: 'new-password' });
    for (const [i, label] of [[current, __('Senha atual')], [next, __('Senha nova')], [again, __('Repita a senha nova')]]) i.setAttribute('aria-label', label);
    const save = button(__('Trocar senha'), 'btn btn-primary');
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    const fields = el('div', 'admin-fields');
    fields.append(current, next, again);
    card.append(fields, save, msg);
    if (me.root) card.append(el('p', 'admin-hint', __('Esqueceu a senha do Admin? Defina o ADMIN_PASSWORD no servidor e reinicie o container: ele passa a ser a senha do Admin.')));
    panel.append(card);
    save.addEventListener('click', async () => {
      if (next.value.length < 6) { message(msg, __('A senha nova precisa de pelo menos 6 caracteres.')); return; }
      if (next.value !== again.value) { message(msg, __('As duas senhas novas não estão iguais.')); return; }
      save.disabled = true;
      const res = await ask('password', { current: current.value, next: next.value });
      save.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      current.value = '';
      next.value = '';
      again.value = '';
      message(msg, __('Senha trocada. As sessões da sua conta na sala foram desconectadas.'), true);
    });
    return () => {};
  }

  function buildServer(panel) {
    const card = el('div', 'admin-card');
    card.append(el('h2', null, __('Servidor')));
    const dl = el('dl', 'admin-facts');
    card.append(dl);
    card.append(el('p', 'admin-hint', __('As configurações ficam em settings.json na pasta de dados do servidor.')));
    panel.append(card);
    const backup = buildBackup();
    panel.append(backup.card);
    return function render(state) {
      backup.render(state);
      const facts = [
        [__('Versão'), state.server.version],
        [__('Ligado desde'), when(state.server.startedAt)],
        [__('Transmissão pelo OBS'), state.server.obs ? (state.settings.obs ? __('disponível') : __('desligada nas configurações')) : __('não configurada')],
        [__('Na sala agora'), String(state.online.length)],
      ];
      dl.replaceChildren(...facts.flatMap(([k, v]) => [el('dt', null, k), el('dd', null, v)]));
    };
  }

  // Backup: baixar um arquivo com tudo do servidor e restaurar de um deles (server/backup.js).
  function buildBackup() {
    const card = el('div', 'admin-card');
    card.hidden = true;
    card.append(el('h2', null, __('Backup')),
      el('p', 'admin-hint', __('Contas, perfis, salas, configurações, bots, cenas e conversas num arquivo só. Guarde em um lugar seguro.')));
    const row = el('label', 'admin-check');
    const uploads = input({ type: 'checkbox', checked: true });
    uploads.className = '';
    row.append(uploads, el('span', null, __('Incluir as imagens e os arquivos do chat e das cenas')));
    const actions = el('div', 'admin-actions');
    const file = input({ type: 'file', accept: '.gz,.tgz,application/gzip' });
    file.hidden = true;
    const pick = button(__('Restaurar um backup'), 'btn', () => { file.value = ''; file.click(); });
    actions.append(button(__('Baixar backup'), 'btn btn-primary', () => {
      const a = el('a');
      a.href = `/admin/api/backup${uploads.checked ? '?uploads=1' : ''}`;
      a.download = '';
      a.click();
    }), pick, file);
    const bar = el('progress', 'admin-progress');
    bar.max = 1;
    bar.hidden = true;
    // Conferido: mostra de quando é e pede a confirmação.
    const confirm = el('div', 'admin-confirm');
    confirm.hidden = true;
    const msg = el('p', 'admin-msg');
    msg.setAttribute('role', 'status');
    card.append(row, actions, bar, confirm, msg);
    let boot = null;
    const upload = (blob) => new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/admin/api/backup-restore');
      xhr.responseType = 'json';
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-WSS-Admin', '1');
      xhr.upload.addEventListener('progress', (e) => { if (e.lengthComputable && e.loaded < e.total) bar.value = e.loaded / e.total; else bar.removeAttribute('value'); });
      xhr.addEventListener('load', () => resolve(xhr.response || { error: xhr.status === 413 ? __('O arquivo é grande demais para o proxy na frente do servidor.') : __('Não foi possível enviar o backup. Tente de novo.') }));
      xhr.addEventListener('error', () => resolve({ error: __('Não foi possível enviar o backup. Tente de novo.') }));
      xhr.send(blob);
    });
    file.addEventListener('change', async () => {
      const chosen = file.files[0];
      if (!chosen) return;
      message(msg, '');
      confirm.hidden = true;
      pick.disabled = true;
      bar.hidden = false;
      bar.value = 0;
      const res = await upload(chosen);
      bar.hidden = true;
      pick.disabled = false;
      if (res.error) { message(msg, res.error); return; }
      confirm.replaceChildren(el('p', null, res.uploads ? __('Backup de {when}, da versão {version}, com as imagens e os arquivos.', { when: when(res.at), version: res.version })
        : __('Backup de {when}, da versão {version}, sem as imagens e os arquivos.', { when: when(res.at), version: res.version })),
      el('p', 'admin-hint', __('O que está no servidor agora é trocado pelo do backup e vai para a pasta before-restore. Quem estiver na sala é desconectado.')),
      holdButton(__('Restaurar'), 'btn btn-danger-soft', __('Segure para restaurar'), __('Trocar tudo pelo backup?'), apply));
      confirm.hidden = false;
    });
    async function apply() {
      const res = await ask('backup-apply');
      confirm.hidden = true;
      if (res.error) { message(msg, res.error); return; }
      if (!res.restarting) { message(msg, __('Backup pronto. Reinicie o servidor para concluir.'), true); return; }
      message(msg, __('Reiniciando o servidor…'), true);
      // Voltou com outra partida: a página abre de novo, já com os dados do backup.
      for (let i = 0; i < 90; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const now = await fetch('/admin/api/mode', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
        if (now?.boot && now.boot !== boot) { location.reload(); return; }
      }
      message(msg, __('O servidor não voltou sozinho. Inicie o contêiner de novo.'));
    }
    return { card, render(state) { card.hidden = !state.server.backup; boot = state.server.boot; } };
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
      window.WssAdminJellyfin({ panel: ui.panels.room, el, button, input, holdButton, ask, message }),
      buildBots(ui.panels.bots, view),
      buildServer(ui.panels.server),
      window.WssAdminMonitor({ panel: ui.panels.monitor, el, button, holdButton, ask, when, message }),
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
      const options = ['state', 'mode', 'monitor-state'].includes(action) ? {} : {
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
      return { error: __('Não foi possível acessar o servidor.') };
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
    else error.textContent = state.error || __('Não foi possível abrir o painel.');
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
    if (next.length < 6) { newpassError.textContent = __('A senha precisa de pelo menos 6 caracteres.'); return; }
    if (next !== document.getElementById('newpass2').value) { newpassError.textContent = __('As duas senhas não estão iguais.'); return; }
    const result = await ask('new-password', { ticket, next });
    if (!result.ok) { newpassError.textContent = result.error || __('Não foi possível salvar a senha.'); return; }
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
    document.getElementById('login-sub').textContent = __('Entre com uma conta com administração.');
    password.placeholder = __('Senha');
    password.setAttribute('aria-label', __('Senha'));
  }
  ask('mode').then(async (value) => {
    mode = value && typeof value.accounts === 'boolean' ? value : { accounts: false };
    if (mode.accounts) useAccounts();
    if (typeof value?.version === 'string' && value.version) document.getElementById('admin-version').textContent = value.version === 'dev' ? __('versão de desenvolvimento') : __('versão {version}', { version: value.version });
    const state = await ask('state');
    let session = null, out = false, nick = null;
    try { session = localStorage.getItem('wss-session'); out = sessionStorage.getItem('wss-admin-out') === '1'; nick = localStorage.getItem('wss-nick'); } catch {}
    // A conta Admin, entrando pela sala (#conta), ou outra conta na sala desde a última vez: vale
    // a da sala. O painel aberto como Admin continua com ela.
    const fromRoom = location.hash === '#conta';
    if (fromRoom) history.replaceState(null, '', location.pathname + location.search);
    const other = Boolean(mode.accounts && session && state.me && (fromRoom || (!state.me.root && nick && nick !== state.me.nick)));
    if (state.settings && !current && !other) { open(state); return; }
    if (mode.accounts && session && (!out || fromRoom)) {
      const result = await ask('login', { session });
      if (result.ok) { enter(); return; }
    }
    if (state.settings && !current) { open(state); return; }
    if (state.error && !/^Entre com/.test(state.error)) error.textContent = state.error;
    (mode.accounts ? document.getElementById('nick') : document.getElementById('password')).focus();
  });
})();
