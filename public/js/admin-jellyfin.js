// O Jellyfin da casa, no painel (server/jellyfin-client.js): endereço, chave de API, o certificado, o
// usuário de quem a sala vê a biblioteca e a qualidade máxima. A chave só vai: o servidor conta se
// tem uma guardada, e mais nada. Um certificado que não é do endereço (acesso pelo IP) é conferido
// pelo nome do domínio; um sem autoridade, pela impressão digital que a pessoa confirma.
window.WssAdminJellyfin = ({ panel, el, button, input, holdButton, ask, message }) => {
  const card = el('div', 'admin-card admin-jellyfin');
  card.append(el('h2', null, 'Jellyfin'), el('p', 'admin-hint', __('Com ele ligado, qualquer pessoa que pode transmitir abre a biblioteca na sala e assiste com os outros. O vídeo passa por este servidor e gasta a internet dele.')));
  const form = el('form', 'admin-form');
  const field = (label, control, hint) => {
    const row = el('label', 'admin-field');
    row.append(el('span', 'admin-label', label), control);
    if (hint) row.append(el('small', 'admin-hint', hint));
    form.append(row);
    return row;
  };
  const url = input({ maxLength: 300, placeholder: 'http://192.168.0.10:8096', autocomplete: 'off', spellcheck: false, name: 'url' });
  const key = input({ type: 'password', maxLength: 128, autocomplete: 'new-password', name: 'key' });
  const name = input({ maxLength: 253, placeholder: 'jellyfin.example.com', autocomplete: 'off', spellcheck: false, name: 'serverName' });
  field(__('Endereço do Jellyfin'), url);
  field(__('Chave de API'), key, __('No Jellyfin: Painel, Chaves de API. Ela fica só neste servidor e não entra no backup.'));
  const nameRow = field(__('Domínio do certificado'), name, __('O certificado é conferido por este nome, mesmo com o endereço sendo um IP.'));
  const trust = el('div', 'admin-field');
  const print = el('code', 'admin-token-value');
  trust.append(el('span', 'admin-label', __('Impressão digital do certificado')), print);
  form.append(trust);
  const save = button(__('Conectar'), 'btn btn-primary');
  save.type = 'submit';
  const trustButton = button(__('Confiar neste certificado'), 'btn', () => connect(print.textContent));
  const remove = holdButton(__('Desconectar'), 'btn btn-danger-soft', __('Segure para desconectar'), __('Desconectar o Jellyfin?'), async () => {
    const res = await ask('jellyfin-remove');
    message(msg, res.error || __('Jellyfin desconectado.'), !res.error);
    if (res.ok) { key.value = ''; paint(res.info, [], true); }
  });
  const actions = el('div', 'admin-actions');
  actions.append(save, trustButton, remove);
  const msg = el('p', 'admin-msg');
  msg.setAttribute('role', 'status');
  const options = el('div', 'admin-form');
  const pick = (label, hint) => {
    const row = el('label', 'admin-field'), select = el('select', 'admin-input');
    row.append(el('span', 'admin-label', label), select);
    if (hint) row.append(el('small', 'admin-hint', hint));
    options.append(row);
    return select;
  };
  const user = pick(__('Usuário da biblioteca'), __('A sala vê o que este usuário do Jellyfin vê.'));
  const mbps = pick(__('Qualidade máxima por pessoa'));
  for (const n of [0, 40, 20, 10, 8, 6, 4, 3, 2]) mbps.append(new Option(n ? __('Até {n} Mbps', { n }) : __('Original'), String(n)));
  form.append(actions);
  card.append(form, msg, options);
  panel.append(card);

  function paint(info, users, fields) {
    if (fields) { url.value = info.url; name.value = info.serverName; }
    key.placeholder = info.hasKey ? __('Guardada no servidor') : '';
    nameRow.hidden = !name.value;
    print.textContent = info.fingerprint;
    trust.hidden = !info.fingerprint;
    trustButton.hidden = true;
    remove.hidden = !info.url;
    options.hidden = !info.hasKey || !users.length;
    user.replaceChildren(...(info.user ? [] : [new Option(__('Escolha um usuário'), '')]), ...users.map((u) => new Option(u.admin ? __('{name} (administração)', { name: u.name }) : u.name, u.id)));
    user.value = info.user;
    mbps.value = String(info.maxMbps);
  }
  async function connect(fingerprint = '') {
    save.disabled = true;
    trustButton.disabled = true;
    message(msg, __('Conectando…'), true);
    const res = await ask('jellyfin-connect', { url: url.value, key: key.value, serverName: nameRow.hidden ? '' : name.value, ...(fingerprint && { fingerprint }) });
    save.disabled = false;
    trustButton.disabled = false;
    if (res.ok) {
      key.value = '';
      paint(res.info, res.users, true);
      message(msg, res.info.user ? __('Jellyfin conectado.') : __('Conectado. Escolha o usuário da biblioteca para ligar na sala.'), true);
      return;
    }
    message(msg, res.error);
    const cert = res.cert;
    trust.hidden = trustButton.hidden = !cert?.fingerprint;
    print.textContent = cert?.fingerprint || '';
    // O certificado é de outro nome: já sugere o dele. Um "*.casa.com" pede o nome completo.
    if (cert && !cert.fingerprint) {
      nameRow.hidden = false;
      const first = cert.names[0] || '';
      if (first && (!name.value || !first.startsWith('*.'))) name.value = first.replace(/^\*/, 'jellyfin');
      name.focus();
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); connect(); });
  const change = async (patch) => {
    const res = await ask('jellyfin-options', patch);
    message(msg, res.error || __('Salvo.'), !res.error);
    if (res.ok && patch.user) user.querySelector('option[value=""]')?.remove();
  };
  user.addEventListener('change', () => { if (user.value) change({ user: user.value }); });
  mbps.addEventListener('change', () => change({ maxMbps: Number(mbps.value) }));

  let asked = false;
  return function render() {
    if (asked) return; // só na abertura: depois, quem muda é esta tela
    asked = true;
    ask('jellyfin-state').then((res) => {
      if (!res.info) return;
      paint(res.info, res.users || [], true);
      if (res.error) message(msg, res.error);
    });
  };
};
