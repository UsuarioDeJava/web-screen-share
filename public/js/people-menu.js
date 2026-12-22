// O menu de uma pessoa da lista (botão direito, ou o ⋯ da linha): conversar, ver a galeria e,
// para quem tem administração, silenciar o microfone, parar a transmissão e expulsar.
//   WssPeopleMenu.create({ socket, me: () => { id, admin }, popup(evento, itens, opções), direct, openGallery(id), icon, toast })
//   -> { items(pessoa) -> [itens], open(evento, pessoa, âncora), button(pessoa) -> elemento | null }
//   pessoa: { id, name, bot, kind, live, voice, silenced, gallery }
(() => {
  const EXPEL = [[5, __k('Por 5 minutos')], [60, __k('Por 1 hora')], [1440, __k('Por 1 dia')], [10080, __k('Por 7 dias')]];
  function create({ socket, me, popup, direct, openGallery, icon, toast }) {
    function act(event, data, done) {
      socket.timeout(8000).emit(event, data, (err, res) => {
        if (err || !res || res.error) toast(res?.error || __('Não foi possível concluir. Tente de novo.'));
        else if (done) toast(done);
      });
    }
    function items(p) {
      const self = me();
      if (!self || !p || p.id === self.id || p.kind) return [];
      const { id, name } = p;
      const list = [];
      if (direct?.enabled && !p.bot) list.push({ label: __('Conversar'), iconEl: icon('chat'), run: () => direct.start(name) });
      if (p.gallery) list.push({ label: __('Ver a galeria'), iconEl: icon('gallery'), run: () => openGallery(id) });
      if (!self.admin) return list;
      list.push({ sep: true });
      list.push(p.silenced ? { label: __('Liberar o microfone'), iconEl: icon('mic'), run: () => act('mod:silence', { id, on: false }, __('{name} já pode falar.', { name })) }
        : { label: __('Silenciar o microfone'), iconEl: icon('micOff'), run: () => act('mod:silence', { id, on: true }, __('O microfone de {name} foi silenciado.', { name })) });
      if (p.live) list.push({ label: __('Parar a transmissão'), iconEl: icon('stop'), run: () => act('mod:stop', { id }, __('A transmissão de {name} foi encerrada.', { name })) });
      list.push({ sep: true });
      if (!p.bot) {
        list.push({ label: __('Expulsar'), iconEl: icon('ban'), danger: true, sub: () => [
          ...EXPEL.map(([minutes, label]) => ({ label: __(label), danger: true, run: () => act('mod:kick', { id, minutes }, __('{name} foi expulso.', { name })) })),
          { sep: true },
          { label: __('Só desconectar'), run: () => act('mod:kick', { id, minutes: 0 }, __('{name} foi desconectado.', { name })) },
        ] });
      }
      return list;
    }
    function open(event, p, anchor = null) {
      const list = items(p);
      if (!list.length) return false;
      event.preventDefault();
      event.stopPropagation();
      // Pelo ⋯, ao lado dele; pelo botão direito, no ponto do clique.
      const r = anchor?.getBoundingClientRect();
      popup(r ? { clientX: anchor.classList.contains('person-menu-btn') ? r.right + 6 : r.left, clientY: anchor.classList.contains('person-menu-btn') ? r.top - 6 : r.bottom + 6, detail: event.detail } : event, list, anchor ? { owner: anchor } : {});
      return true;
    }
    function button(p) {
      if (!items(p).length) return null;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'icon-btn person-menu-btn';
      b.append(icon('more'));
      b.dataset.tip = __('Mais opções');
      b.setAttribute('aria-label', __('Mais opções de {name}', { name: p.name }));
      b.setAttribute('aria-haspopup', 'menu');
      b.addEventListener('click', (e) => open(e, p, b));
      return b;
    }
    return { items, open, button };
  }
  window.WssPeopleMenu = Object.freeze({ create });
})();
