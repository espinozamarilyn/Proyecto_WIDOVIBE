/**
 * Wydovibe Unified Embed (Chat + Communities + Meet).
 * One API base, one user session token and one floating widget.
 * The host backend must authenticate the external user and issue session-token.
 * Never expose a project Client Secret in browser code.
 */
class WydovibeChat extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.open = false;
    this.loading = false;
    this.capabilities = { chat: false, communities: false, meet: false };
    this.scopes = [];
    this.activeTab = 'chat';
    this.remoteStreams = new Map();
    this.pollingSignals = false;
    this.refreshingRoster = false;
    this.conversationId = null;
    this.messages = [];
    this.conversations = [];
    this.selectedCommunity = null;
    this.selectedChannel = null;
    this.channelMessages = [];
    this.selectedPermissionChannel = null;
    this.meetings = [];
    this.meeting = null;
    this.meetingUserId = null;
    this.localStream = null;
    this.peerConnections = new Map();
    this.pendingIce = new Map();
    this.signalCursor = '0';
    this.chatPolling = null;
    this.communityPolling = null;
    this.meetSignalPolling = null;
    this.meetRosterPolling = null;
    this.meetHeartbeatPolling = null;
    this.sessionExpiredNotified = false;
    this.reloadAfterCurrent = false;
    this.micEnabled = true;
    this.cameraEnabled = true;
  }

  static get observedAttributes() { return ['api-base', 'session-token', 'ice-servers']; }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (name === 'session-token') {
      this.sessionExpiredNotified = false;
      if (this.open && newValue) {
        this.conversationId = null;
        this.messages = [];
        this.selectedCommunity = null;
        this.selectedChannel = null;
        if (this.loading) this.reloadAfterCurrent = true;
        else void this.loadCapabilities();
      }
    }
  }

  connectedCallback() {
    this.render();
    this.shadowRoot.querySelector('[data-toggle]')?.addEventListener('click', () => {
      this.open = !this.open;
      const panel = this.shadowRoot.querySelector('[data-panel]');
      const toggle = this.shadowRoot.querySelector('[data-toggle]');
      panel.hidden = !this.open;
      toggle.setAttribute('aria-expanded', String(this.open));
      toggle.setAttribute('aria-label', this.open ? 'Cerrar Wydovibe' : 'Abrir Wydovibe');
      if (this.open) {
        void this.loadCapabilities();
        this.shadowRoot.querySelector('[data-close]').focus();
      } else {
        this.stopPolling();
        toggle.focus();
      }
    });

    this.shadowRoot.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      const { action, id, code } = button.dataset;
      if (action === 'close') this.closeWidget();
      else if (action === 'tab') void this.switchTab(button.dataset.tab);
      else if (action === 'chat-new-support') void this.createSupportConversation();
      else if (action === 'chat-search-users') void this.searchUsers();
      else if (action === 'chat-start-user') void this.startDirectConversation(id);
      else if (action === 'chat-create-group') void this.createGroupConversation();
      else if (action === 'community-open') void this.openCommunity(id);
      else if (action === 'community-join') void this.joinCommunity(id);
      else if (action === 'community-back') { this.selectedCommunity = null; this.selectedChannel = null; void this.loadCommunities(); }
      else if (action === 'channel-open') void this.openChannel(id);
      else if (action === 'channel-permissions') void this.loadChannelPermissions(id);
      else if (action === 'channel-permissions-back') { this.selectedPermissionChannel = null; void this.loadChannels(); }
      else if (action === 'community-delete') void this.deleteCommunity();
      else if (action === 'community-requests') void this.loadCommunityRequests();
      else if (action === 'community-members') void this.loadCommunityMembers();
      else if (action === 'community-member-role') void this.updateCommunityMemberRole(id, button.dataset.memberRole);
      else if (action === 'community-requests-back') void this.loadChannels();
      else if (action === 'community-request-answer') void this.answerCommunityRequest(id, button.dataset.requestState);
      else if (action === 'meeting-copy') void this.copyMeetingCode();
      else if (action === 'meeting-create') void this.createMeeting();
      else if (action === 'meeting-join') void this.joinMeeting(code || this.value('[data-meet-code]'));
      else if (action === 'meeting-leave') void this.leaveMeeting();
      else if (action === 'meeting-end') void this.endMeeting();
      else if (action === 'meeting-mic') this.toggleMic();
      else if (action === 'meeting-camera') this.toggleCamera();
      else if (action === 'meeting-refresh') void this.loadMeetings();
    });

    this.shadowRoot.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.target;
      if (form.matches('[data-chat-form]')) void this.sendChatMessage();
      else if (form.matches('[data-community-form]')) void this.createCommunity();
      else if (form.matches('[data-channel-form]')) void this.sendChannelMessage();
      else if (form.matches('[data-channel-create-form]')) void this.createChannel();
      else if (form.matches('[data-channel-permissions-form]')) { void this.saveChannelPermissions(form); }
      else if (form.matches('[data-meet-join-form]')) void this.joinMeeting(this.value('[data-meet-code]'));
      else if (form.matches('[data-meet-invite-form]')) void this.inviteMeeting();
    });
    this.shadowRoot.addEventListener('change', (event) => {
      const control = event.target;
      if (control.matches('[data-conversation-select]') && control.value) {
        this.conversationId = control.value;
        this.renderChatComposer();
        void this.loadMessages();
      }
    });
  }

  disconnectedCallback() {
    this.stopPolling();
    this.cleanupMeeting();
  }

  get apiBase() { return (this.getAttribute('api-base') || '').replace(/\/$/, ''); }
  get token() { return this.getAttribute('session-token') || ''; }

  async request(path, options = {}) {
    if (!this.apiBase || !this.token) throw new Error('Falta configurar api-base o session-token.');
    const response = await fetch(`${this.apiBase}/integraciones/v1${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
        ...(options.headers || {}),
      },
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !this.sessionExpiredNotified) {
        this.sessionExpiredNotified = true;
        this.dispatchEvent(new CustomEvent('wydovibe-session-expired', {
          bubbles: true, composed: true, detail: { status: response.status },
        }));
      }
      const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
      const error = new Error(message || 'No se pudo completar la solicitud.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async loadCapabilities() {
    this.setStatus('Conectando con Wydovibe…');
    try {
      const result = await this.request('/capabilities');
      this.scopes = Array.isArray(result.scopes) ? result.scopes : [];
      this.capabilities = result.modules || { chat: false, communities: false, meet: false };
      const tabs = ['chat', 'communities', 'meet'].filter((tab) => this.capabilities[tab]);
      for (const button of this.shadowRoot.querySelectorAll('[data-tab]')) {
        button.hidden = !this.capabilities[button.dataset.tab];
      }
      if (!tabs.length) {
        this.renderNoModules();
        this.setStatus('El proyecto no tiene módulos habilitados. Solicita al administrador que active sus permisos.');
        return;
      }
      if (!this.capabilities[this.activeTab]) this.activeTab = tabs[0];
      await this.switchTab(this.activeTab);
      this.setStatus('Conectado a Wydovibe.');
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : 'No se pudo conectar con Wydovibe.');
    }
  }

  async switchTab(tab) {
    if (!this.capabilities[tab]) return;
    this.activeTab = tab;
    this.stopPolling();
    for (const button of this.shadowRoot.querySelectorAll('[data-tab]')) {
      const active = button.dataset.tab === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    }
    if (tab === 'chat') {
      this.renderChatView();
      if (!this.conversationId) await this.loadConversation();
      else await this.loadMessages();
      this.startChatPolling();
    } else if (tab === 'communities') {
      this.selectedCommunity ? await this.loadChannels() : await this.loadCommunities();
    } else if (tab === 'meet') {
      if (this.meeting) { this.renderMeetingRoom(); this.startMeetingPolling(); }
      else await this.loadMeetings();
    }
  }

  closeWidget() {
    this.open = false;
    this.shadowRoot.querySelector('[data-panel]').hidden = true;
    const toggle = this.shadowRoot.querySelector('[data-toggle]');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Abrir Wydovibe');
    toggle.focus();
    this.stopPolling();
  }

  stopPolling() {
    for (const key of ['chatPolling', 'communityPolling']) {
      if (this[key]) window.clearInterval(this[key]);
      this[key] = null;
    }
  }

  startChatPolling() {
    if (this.chatPolling) window.clearInterval(this.chatPolling);
    this.chatPolling = window.setInterval(() => {
      if (this.open && this.activeTab === 'chat' && this.conversationId) void this.loadMessages();
    }, 6000);
  }

  value(selector) { return this.shadowRoot.querySelector(selector)?.value?.trim() || ''; }

  hasScope(scope) { return this.scopes.includes(scope); }

  setStatus(message) {
    const status = this.shadowRoot.querySelector('[data-status]');
    if (status) status.textContent = message;
  }

  setContent(markup) {
    const content = this.shadowRoot.querySelector('[data-content]');
    if (content) content.innerHTML = markup;
  }

  renderNoModules() {
    this.setContent('<section class="empty"><strong>Wydovibe no está habilitado</strong><p>El administrador de esta plataforma todavía no ha autorizado módulos para esta aplicación.</p></section>');
  }

  // ------------------------------- CHAT ---------------------------------
  renderChatView() {
    this.setContent(`
      <section class="chat-view" aria-label="Mensajería integrada">
        <div class="chat-tools">
          <select data-conversation-select aria-label="Seleccionar conversación"></select>
          <button class="secondary" data-action="chat-new-support" type="button" title="Abrir atención de Wydovibe">Soporte</button>
        </div>
        <div class="directory-tools">
          <input data-user-search minlength="2" maxlength="80" autocomplete="off" placeholder="Buscar usuario del proyecto…" aria-label="Buscar usuario" />
          <button class="secondary" data-action="chat-search-users" type="button">Buscar</button>
        </div>
        <div class="user-results" data-user-results aria-live="polite"></div>
        <ol class="messages" data-messages aria-live="polite" aria-relevant="additions"></ol>
        <div data-chat-composer></div>
      </section>`);
    this.renderChatComposer();
    this.renderConversationSelector();
    this.renderMessages();
  }

  renderChatComposer() {
    const host = this.shadowRoot.querySelector('[data-chat-composer]');
    if (!host) return;
    host.replaceChildren();
    const current = this.conversations.find((item) => item.id === this.conversationId);
    if (current?.estado === 'cerrada') {
      const note = document.createElement('p'); note.className = 'muted'; note.textContent = 'Esta conversación está cerrada. Selecciona otra conversación o inicia una nueva.'; host.append(note);
      return;
    }
    const form = document.createElement('form'); form.className = 'composer'; form.dataset.chatForm = '';
    const input = document.createElement('input'); input.dataset.chatMessage = ''; input.maxLength = 5000; input.autocomplete = 'off'; input.setAttribute('aria-label', 'Escribe tu mensaje'); input.placeholder = 'Escribe un mensaje…'; input.required = true;
    const send = document.createElement('button'); send.className = 'primary send'; send.type = 'submit'; send.setAttribute('aria-label', 'Enviar mensaje'); send.textContent = '➤';
    form.append(input, send); host.append(form);
  }

  renderConversationSelector() {
    const select = this.shadowRoot.querySelector('[data-conversation-select]');
    if (!select) return;
    select.replaceChildren();
    for (const conversation of this.conversations) {
      const option = document.createElement('option');
      option.value = conversation.id;
      const typeName = conversation.tipo === 'individual' ? 'Chat' : conversation.tipo === 'grupal' ? 'Grupo' : 'Soporte';
      option.textContent = `${typeName}: ${conversation.participantesNombres || conversation.asunto || 'Conversación'}${conversation.estado === 'cerrada' ? ' (cerrada)' : ''}`;
      option.selected = conversation.id === this.conversationId;
      select.append(option);
    }
  }

  async createSupportConversation() {
    try {
      const conversation = await this.request('/conversations', {
        method: 'POST', body: JSON.stringify({ asunto: 'Atención de Wydovibe' }),
      });
      this.conversations.unshift(conversation);
      this.conversationId = conversation.id;
      this.renderChatView();
      this.startChatPolling();
      this.setStatus('Conversación de soporte creada.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo iniciar soporte.'); }
  }

  async searchUsers() {
    const search = this.value('[data-user-search]');
    if (search.length < 2) { this.setStatus('Escribe al menos dos caracteres para buscar.'); return; }
    try {
      const users = await this.request(`/users?search=${encodeURIComponent(search)}`);
      const results = this.shadowRoot.querySelector('[data-user-results]');
      results.replaceChildren();
      if (!users.length) {
        const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No se encontraron usuarios. Solo aparecen personas que ya iniciaron sesión en esta aplicación.'; results.append(empty);
        return;
      }
      for (const user of users) {
        const card = document.createElement('div'); card.className = 'user-result';
        const label = document.createElement('label'); label.className = 'user-pick';
        const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.dataset.userSelect = ''; checkbox.value = user.usuarioExternoId;
        const name = document.createElement('strong'); name.textContent = user.nombre;
        const id = document.createElement('span'); id.textContent = user.usuarioExternoId;
        label.append(checkbox, name); card.append(label, id);
        const direct = document.createElement('button'); direct.type = 'button'; direct.className = 'link-button'; direct.dataset.action = 'chat-start-user'; direct.dataset.id = user.usuarioExternoId; direct.textContent = 'Abrir chat';
        card.append(direct); results.append(card);
      }
      const group = document.createElement('button'); group.type = 'button'; group.className = 'secondary full'; group.dataset.action = 'chat-create-group'; group.textContent = 'Crear grupo con usuarios seleccionados';
      results.append(group);
      this.setStatus(`${users.length} usuarios encontrados.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo buscar usuarios.'); }
  }

  async startDirectConversation(externalUserId) {
    if (!externalUserId) return;
    try {
      const conversation = await this.request('/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantesUsuarioExternoIds: [externalUserId] }),
      });
      this.conversations.unshift(conversation);
      this.conversationId = conversation.id;
      this.renderChatView();
      await this.loadMessages();
      this.startChatPolling();
      this.setStatus('Conversación individual creada.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo iniciar la conversación.'); }
  }

  async createGroupConversation() {
    const ids = [...this.shadowRoot.querySelectorAll('[data-user-select]:checked')].map((item) => item.value);
    if (ids.length < 2) { this.setStatus('Selecciona al menos dos usuarios para crear un grupo.'); return; }
    try {
      const conversation = await this.request('/conversations', {
        method: 'POST', body: JSON.stringify({ participantesUsuarioExternoIds: ids }),
      });
      this.conversations.unshift(conversation);
      this.conversationId = conversation.id;
      this.renderChatView();
      await this.loadMessages();
      this.startChatPolling();
      this.setStatus('Grupo creado correctamente.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo crear el grupo.'); }
  }

  async loadConversation() {
    try {
      this.conversations = await this.request('/conversations');
      let current = this.conversations.find((item) => item.id === this.conversationId && item.estado === 'abierta')
        || this.conversations.find((item) => item.estado === 'abierta');
      if (!current) {
        current = await this.request('/conversations', {
          method: 'POST', body: JSON.stringify({ asunto: 'Atención de Wydovibe' }),
        });
        this.conversations.unshift(current);
      }
      this.conversationId = current.id;
      this.renderChatView();
      await this.loadMessages();
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : 'No se pudo cargar el chat.');
    }
  }

  async loadMessages() {
    if (!this.conversationId) return;
    try {
      this.messages = await this.request(`/conversations/${encodeURIComponent(this.conversationId)}/messages`);
      this.renderMessages();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron cargar los mensajes.'); }
  }

  renderMessages() {
    const list = this.shadowRoot.querySelector('[data-messages]');
    if (!list) return;
    list.replaceChildren();
    for (const message of this.messages) {
      const item = document.createElement('li');
      const propio = typeof message.propio === 'boolean' ? message.propio : message.autor === 'usuario';
      item.className = propio ? 'message' : 'message app-message';
      if (!propio && message.autorNombre) {
        const author = document.createElement('strong');
        author.className = 'author';
        author.textContent = message.autorNombre;
        item.append(author);
      }
      const text = document.createElement('p');
      text.textContent = message.contenido;
      const time = document.createElement('time');
      time.dateTime = message.creadoEn;
      time.textContent = new Date(message.creadoEn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      item.append(text, time);
      list.append(item);
    }
    list.scrollTop = list.scrollHeight;
  }

  async sendChatMessage() {
    const input = this.shadowRoot.querySelector('[data-chat-message]');
    const content = input?.value?.trim();
    if (!content || !this.conversationId || this.loading) return;
    this.loading = true;
    const button = this.shadowRoot.querySelector('.send');
    if (button) button.disabled = true;
    try {
      const message = await this.request(`/conversations/${encodeURIComponent(this.conversationId)}/messages`, {
        method: 'POST', body: JSON.stringify({ contenido: content }),
      });
      this.messages.push(message);
      input.value = '';
      this.renderMessages();
      this.setStatus('Mensaje enviado.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo enviar el mensaje.'); }
    finally { this.loading = false; if (button) button.disabled = false; input?.focus(); }
  }

  // ---------------------------- COMMUNITIES -----------------------------
  async loadCommunities() {
    this.setContent('<section class="loading">Cargando comunidades…</section>');
    try {
      const communities = await this.request('/communities');
      this.renderCommunities(communities);
      this.setStatus(`${communities.length} comunidades disponibles.`);
    } catch (error) { this.setContent('<section class="empty">No se pudieron cargar las comunidades.</section>'); this.setStatus(error.message); }
  }

  renderCommunities(communities) {
    const wrapper = document.createElement('section');
    wrapper.className = 'community-view';
    const intro = document.createElement('div');
    intro.className = 'section-intro';
    const heading = document.createElement('strong'); heading.textContent = 'Comunidades';
    const hint = document.createElement('span'); hint.textContent = 'Explora espacios de conversación';
    intro.append(heading, hint); wrapper.append(intro);
    if (this.hasScope('community:write')) {
      const form = document.createElement('form'); form.className = 'inline-form'; form.dataset.communityForm = '';
      const name = document.createElement('input'); name.placeholder = 'Nombre de la comunidad'; name.maxLength = 120; name.required = true; name.dataset.communityName = '';
      const privacy = document.createElement('select'); privacy.dataset.communityPrivacy = ''; privacy.setAttribute('aria-label', 'Privacidad');
      privacy.innerHTML = '<option value="publica">Pública</option><option value="privada">Privada</option>';
      const create = document.createElement('button'); create.className = 'primary'; create.type = 'submit'; create.textContent = 'Crear';
      form.append(name, privacy, create); wrapper.append(form);
    }
    const list = document.createElement('div'); list.className = 'card-list';
    if (!communities.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Todavía no hay comunidades disponibles.'; list.append(empty); }
    for (const community of communities) {
      const card = document.createElement('article'); card.className = 'community-card';
      const info = document.createElement('div'); info.className = 'card-info';
      const title = document.createElement('strong'); title.textContent = community.nombre;
      const desc = document.createElement('span'); desc.textContent = community.descripcion || `${community.totalMiembros} miembros · ${community.privacidad}`;
      info.append(title, desc); card.append(info);
      const action = document.createElement('button'); action.className = community.esMiembro ? 'secondary' : 'primary';
      action.type = 'button'; action.dataset.id = community.id;
      if (community.esMiembro) {
        action.dataset.action = 'community-open'; action.textContent = 'Abrir';
      } else if (community.solicitudEstado === 'pendiente') {
        action.textContent = 'Solicitud enviada'; action.disabled = true;
      } else if (this.hasScope('community:write')) {
        action.dataset.action = 'community-join'; action.textContent = 'Unirse';
      } else {
        action.textContent = 'Solo lectura'; action.disabled = true;
      }
      card.append(action);
      list.append(card);
    }
    wrapper.append(list); this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
  }

  async createCommunity() {
    const name = this.value('[data-community-name]');
    if (!name) return;
    try {
      const privacidad = this.value('[data-community-privacy]') || 'publica';
      const community = await this.request('/communities', { method: 'POST', body: JSON.stringify({ nombre: name, privacidad }) });
      this.setStatus('Comunidad creada.');
      await this.openCommunity(community.id);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo crear la comunidad.'); }
  }

  async joinCommunity(id) {
    try {
      const result = await this.request(`/communities/${encodeURIComponent(id)}/join`, { method: 'POST' });
      this.setStatus(result.mensaje || 'Solicitud procesada.');
      if (result.estado === 'miembro') await this.openCommunity(id);
      else await this.loadCommunities();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo ingresar.'); }
  }

  async openCommunity(id) {
    try {
      this.selectedCommunity = await this.request(`/communities/${encodeURIComponent(id)}`);
      await this.loadChannels();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo abrir la comunidad.'); }
  }

  async loadChannels() {
    if (!this.selectedCommunity) return;
    try {
      const channels = await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/channels`);
      this.renderChannels(channels);
      this.setStatus(`${this.selectedCommunity.nombre} · ${channels.length} canales.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron cargar los canales.'); }
  }

  renderChannels(channels) {
    if (this.communityPolling) window.clearInterval(this.communityPolling);
    this.communityPolling = null;
    const wrapper = document.createElement('section'); wrapper.className = 'community-view';
    const back = document.createElement('button'); back.className = 'link-button'; back.type = 'button'; back.dataset.action = 'community-back'; back.textContent = '‹ Todas las comunidades'; wrapper.append(back);
    const title = document.createElement('strong'); title.className = 'community-title'; title.textContent = this.selectedCommunity?.nombre || 'Comunidad'; wrapper.append(title);
    const desc = document.createElement('p'); desc.className = 'muted'; desc.textContent = this.selectedCommunity?.descripcion || 'Selecciona un canal para conversar.'; wrapper.append(desc);
    const isManager = ['propietario', 'administrador'].includes(this.selectedCommunity?.rol || '');
    if (isManager && this.hasScope('community:write')) {
      const createForm = document.createElement('form'); createForm.className = 'inline-form'; createForm.dataset.channelCreateForm = '';
      const name = document.createElement('input'); name.dataset.newChannelName = ''; name.placeholder = 'Nuevo canal'; name.maxLength = 100; name.required = true;
      const type = document.createElement('select'); type.dataset.newChannelType = ''; type.setAttribute('aria-label', 'Tipo de canal'); type.innerHTML = '<option value="texto">Texto</option><option value="anuncios">Anuncios</option>';
      const add = document.createElement('button'); add.type = 'submit'; add.className = 'secondary'; add.textContent = 'Añadir canal';
      createForm.append(name, type, add); wrapper.append(createForm);
      const adminActions = document.createElement('div'); adminActions.className = 'directory-tools';
      const requests = document.createElement('button'); requests.type = 'button'; requests.className = 'link-button'; requests.dataset.action = 'community-requests'; requests.textContent = 'Solicitudes'; adminActions.append(requests);
      const members = document.createElement('button'); members.type = 'button'; members.className = 'link-button'; members.dataset.action = 'community-members'; members.textContent = 'Miembros y roles'; adminActions.append(members);
      if (this.selectedCommunity?.rol === 'propietario') {
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'link-button'; remove.dataset.action = 'community-delete'; remove.textContent = 'Eliminar comunidad'; adminActions.append(remove);
      }
      wrapper.append(adminActions);
    }
    const list = document.createElement('div'); list.className = 'channel-list';
    for (const channel of channels) {
      const row = document.createElement('div'); row.className = 'community-card';
      const button = document.createElement('button'); button.className = 'channel-button'; button.type = 'button'; button.dataset.action = 'channel-open'; button.dataset.id = channel.id;
      button.textContent = `${channel.tipo === 'anuncios' ? '▣' : '#'} ${channel.nombre}`;
      if (this.selectedChannel?.id === channel.id) button.classList.add('selected');
      row.append(button);
      if (isManager && this.hasScope('community:write')) {
        const permissions = document.createElement('button'); permissions.type = 'button'; permissions.className = 'secondary'; permissions.dataset.action = 'channel-permissions'; permissions.dataset.id = channel.id; permissions.textContent = 'Permisos'; row.append(permissions);
      }
      list.append(row);
    }
    wrapper.append(list);
    if (this.selectedChannel) {
      const chat = document.createElement('div'); chat.className = 'channel-chat';
      const chatTitle = document.createElement('strong'); chatTitle.textContent = `# ${this.selectedChannel.nombre}`; chat.append(chatTitle);
      const messages = document.createElement('ol'); messages.className = 'messages compact'; messages.dataset.channelMessages = ''; chat.append(messages);
      if (this.hasScope('community:write') && this.selectedChannel.puedeEscribir) {
        const form = document.createElement('form'); form.className = 'composer'; form.dataset.channelForm = '';
        const input = document.createElement('input'); input.dataset.channelMessage = ''; input.maxLength = 5000; input.placeholder = 'Escribe en el canal…'; input.required = true;
        const send = document.createElement('button'); send.className = 'primary send'; send.type = 'submit'; send.textContent = '➤';
        form.append(input, send); chat.append(form);
      } else {
        const readOnly = document.createElement('p'); readOnly.className = 'muted'; readOnly.textContent = 'Tienes acceso de solo lectura a este canal.'; chat.append(readOnly);
      }
      wrapper.append(chat);
      this.renderChannelMessages();
      this.communityPolling = window.setInterval(() => { if (this.open && this.activeTab === 'communities' && this.selectedChannel) void this.loadChannelMessages(); }, 5000);
    }
    this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
  }

  async loadChannelPermissions(channelId) {
    if (!this.selectedCommunity || !channelId) return;
    try {
      const channels = await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/channels`);
      this.selectedPermissionChannel = channels.find((channel) => channel.id === channelId) || null;
      if (!this.selectedPermissionChannel) throw new Error('El canal ya no está disponible.');
      const permissions = await this.request(`/channels/${encodeURIComponent(channelId)}/permissions`);
      const wrapper = document.createElement('section'); wrapper.className = 'community-view';
      const back = document.createElement('button'); back.type = 'button'; back.className = 'link-button'; back.dataset.action = 'channel-permissions-back'; back.textContent = '‹ Volver a canales'; wrapper.append(back);
      const title = document.createElement('strong'); title.textContent = `Permisos · ${this.selectedPermissionChannel.nombre}`; wrapper.append(title);
      const hint = document.createElement('p'); hint.className = 'muted'; hint.textContent = 'Configura quién puede ver y escribir en este canal. El propietario conserva todos los permisos de administración.'; wrapper.append(hint);
      for (const role of ['administrador', 'miembro']) {
        const current = permissions.find((item) => item.rol === role) || { puedeVer: true, puedeEscribir: true, puedeAdministrar: false };
        const form = document.createElement('form'); form.className = 'community-card'; form.dataset.channelPermissionsForm = ''; form.dataset.role = role;
        const group = document.createElement('div'); group.className = 'card-info';
        const heading = document.createElement('strong'); heading.textContent = role === 'administrador' ? 'Administradores' : 'Miembros'; group.append(heading);
        for (const [field, labelText] of [['puedeVer', 'Puede ver'], ['puedeEscribir', 'Puede escribir']] ) {
          const label = document.createElement('label'); label.className = 'muted'; label.style.display = 'flex'; label.style.gap = '7px'; label.style.alignItems = 'center';
          const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.dataset.permissionField = field; checkbox.checked = Boolean(current[field]);
          const text = document.createElement('span'); text.textContent = labelText; label.append(checkbox, text); group.append(label);
        }
        const save = document.createElement('button'); save.type = 'submit'; save.className = 'secondary'; save.textContent = 'Guardar'; form.append(group, save); wrapper.append(form);
      }
      this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron cargar los permisos del canal.'); }
  }

  async saveChannelPermissions(form) {
    const channel = this.selectedPermissionChannel;
    const role = form.dataset.role;
    if (!channel || !['administrador', 'miembro'].includes(role || '')) return;
    const values = {};
    for (const checkbox of form.querySelectorAll('[data-permission-field]')) values[checkbox.dataset.permissionField] = checkbox.checked;
    try {
      await this.request(`/channels/${encodeURIComponent(channel.id)}/permissions`, {
        method: 'PATCH', body: JSON.stringify({ rol: role, ...values }),
      });
      this.setStatus(`Permisos de ${role === 'miembro' ? 'miembros' : 'administradores'} actualizados.`);
      await this.loadChannelPermissions(channel.id);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron guardar los permisos.'); }
  }

  async deleteCommunity() {
    if (!this.selectedCommunity || this.selectedCommunity.rol !== 'propietario') return;
    const name = this.selectedCommunity.nombre;
    if (!window.confirm(`¿Eliminar la comunidad "${name}" y sus canales y mensajes? Esta acción no se puede deshacer.`)) return;
    try {
      await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}`, { method: 'DELETE' });
      this.selectedCommunity = null; this.selectedChannel = null; this.selectedPermissionChannel = null;
      this.setStatus('Comunidad eliminada.'); await this.loadCommunities();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo eliminar la comunidad.'); }
  }

  async createChannel() {
    if (!this.selectedCommunity) return;
    const nombre = this.value('[data-new-channel-name]');
    const tipo = this.value('[data-new-channel-type]') || 'texto';
    if (!nombre) return;
    try {
      await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/channels`, {
        method: 'POST', body: JSON.stringify({ nombre, tipo }),
      });
      this.setStatus('Canal creado.');
      this.selectedChannel = null;
      await this.loadChannels();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo crear el canal.'); }
  }

  async loadCommunityRequests() {
    if (!this.selectedCommunity) return;
    try {
      const requests = await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/requests`);
      const wrapper = document.createElement('section'); wrapper.className = 'community-view';
      const back = document.createElement('button'); back.className = 'link-button'; back.type = 'button'; back.dataset.action = 'community-requests-back'; back.textContent = '‹ Volver a canales';
      wrapper.append(back);
      const title = document.createElement('strong'); title.textContent = 'Solicitudes de ingreso'; wrapper.append(title);
      if (!requests.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No hay solicitudes pendientes.'; wrapper.append(empty); }
      for (const request of requests) {
        const card = document.createElement('article'); card.className = 'community-card';
        const info = document.createElement('div'); info.className = 'card-info';
        const name = document.createElement('strong'); name.textContent = request.nombre;
        const email = document.createElement('span'); email.textContent = request.correo || 'Sin correo';
        info.append(name, email); card.append(info);
        for (const state of ['aceptada', 'rechazada']) {
          const button = document.createElement('button'); button.type = 'button'; button.className = state === 'aceptada' ? 'primary' : 'secondary';
          button.dataset.action = 'community-request-answer'; button.dataset.id = request.id; button.dataset.requestState = state;
          button.textContent = state === 'aceptada' ? 'Aceptar' : 'Rechazar'; card.append(button);
        }
        wrapper.append(card);
      }
      this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron consultar las solicitudes.'); }
  }

  async loadCommunityMembers() {
    if (!this.selectedCommunity) return;
    try {
      const members = await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/members`);
      const wrapper = document.createElement('section'); wrapper.className = 'community-view';
      const back = document.createElement('button'); back.className = 'link-button'; back.type = 'button'; back.dataset.action = 'community-requests-back'; back.textContent = '‹ Volver a canales'; wrapper.append(back);
      const title = document.createElement('strong'); title.textContent = `Miembros (${members.length})`; wrapper.append(title);
      for (const member of members) {
        const card = document.createElement('article'); card.className = 'community-card';
        const info = document.createElement('div'); info.className = 'card-info';
        const name = document.createElement('strong'); name.textContent = member.nombre;
        const role = document.createElement('span'); role.textContent = member.rol;
        info.append(name, role); card.append(info);
        if (this.selectedCommunity.rol === 'propietario' && member.rol !== 'propietario') {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary';
          button.dataset.action = 'community-member-role'; button.dataset.id = member.usuarioExternoId;
          button.dataset.memberRole = member.rol === 'administrador' ? 'miembro' : 'administrador';
          button.textContent = member.rol === 'administrador' ? 'Quitar admin' : 'Hacer admin';
          card.append(button);
        }
        wrapper.append(card);
      }
      this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron consultar los miembros.'); }
  }

  async updateCommunityMemberRole(externalUserId, rol) {
    if (!this.selectedCommunity || !['administrador', 'miembro'].includes(rol)) return;
    try {
      await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/members/${encodeURIComponent(externalUserId)}/role`, {
        method: 'PATCH', body: JSON.stringify({ rol }),
      });
      this.setStatus(rol === 'administrador' ? 'Administrador asignado.' : 'Permiso de administrador retirado.');
      await this.loadCommunityMembers();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo actualizar el rol.'); }
  }

  async answerCommunityRequest(requestId, estado) {
    if (!this.selectedCommunity || !['aceptada', 'rechazada'].includes(estado)) return;
    try {
      await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/requests/${encodeURIComponent(requestId)}`, {
        method: 'PATCH', body: JSON.stringify({ estado }),
      });
      this.setStatus(estado === 'aceptada' ? 'Solicitud aceptada.' : 'Solicitud rechazada.');
      await this.loadCommunityRequests();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo responder la solicitud.'); }
  }

  async openChannel(id) {
    try {
      const channels = await this.request(`/communities/${encodeURIComponent(this.selectedCommunity.id)}/channels`);
      this.selectedChannel = channels.find((channel) => channel.id === id) || null;
      if (!this.selectedChannel) throw new Error('El canal ya no está disponible.');
      await this.loadChannelMessages();
      this.renderChannels(channels);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo abrir el canal.'); }
  }

  async loadChannelMessages() {
    if (!this.selectedChannel) return;
    try {
      this.channelMessages = await this.request(`/channels/${encodeURIComponent(this.selectedChannel.id)}/messages`);
      this.renderChannelMessages();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron cargar los mensajes del canal.'); }
  }

  renderChannelMessages() {
    const list = this.shadowRoot.querySelector('[data-channel-messages]');
    if (!list) return;
    list.replaceChildren();
    for (const message of this.channelMessages) {
      const li = document.createElement('li'); li.className = message.propio ? 'message' : 'message app-message';
      const author = document.createElement('strong'); author.className = 'author'; author.textContent = message.autor?.nombre || 'Participante';
      const text = document.createElement('p'); text.textContent = message.contenido;
      li.append(author, text); list.append(li);
    }
    list.scrollTop = list.scrollHeight;
  }

  async sendChannelMessage() {
    const input = this.shadowRoot.querySelector('[data-channel-message]');
    const content = input?.value?.trim();
    if (!content || !this.selectedChannel || this.loading) return;
    this.loading = true;
    try {
      await this.request(`/channels/${encodeURIComponent(this.selectedChannel.id)}/messages`, { method: 'POST', body: JSON.stringify({ contenido: content }) });
      input.value = ''; await this.loadChannelMessages(); this.setStatus('Mensaje publicado.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo publicar el mensaje.'); }
    finally { this.loading = false; input?.focus(); }
  }

  // -------------------------------- MEET ---------------------------------
  async loadMeetings() {
    this.setContent('<section class="loading">Cargando reuniones…</section>');
    try {
      this.meetings = await this.request('/meetings');
      this.renderMeetings();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron cargar las reuniones.'); }
  }

  renderMeetings() {
    const wrapper = document.createElement('section'); wrapper.className = 'meet-view';
    const heading = document.createElement('strong'); heading.textContent = 'Reuniones'; wrapper.append(heading);
    const create = document.createElement('button'); create.className = 'primary full'; create.type = 'button'; create.dataset.action = 'meeting-create'; create.textContent = '＋ Crear reunión'; wrapper.append(create);
    const joinForm = document.createElement('form'); joinForm.className = 'inline-form'; joinForm.dataset.meetJoinForm = '';
    const code = document.createElement('input'); code.dataset.meetCode = ''; code.placeholder = 'Código de reunión'; code.maxLength = 64; code.required = true;
    const join = document.createElement('button'); join.type = 'submit'; join.className = 'secondary'; join.textContent = 'Unirse'; joinForm.append(code, join); wrapper.append(joinForm);
    const list = document.createElement('div'); list.className = 'card-list';
    if (!this.meetings.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No tienes reuniones activas. Crea una o ingresa con un código.'; list.append(empty); }
    for (const meeting of this.meetings) {
      const card = document.createElement('article'); card.className = 'meeting-card';
      const info = document.createElement('div'); info.className = 'card-info';
      const title = document.createElement('strong'); title.textContent = meeting.nombre;
      const desc = document.createElement('span'); desc.textContent = `${meeting.totalParticipantes}/${meeting.maxParticipantes} participantes · Código ${meeting.codigo}`;
      info.append(title, desc); card.append(info);
      const open = document.createElement('button'); open.type = 'button'; open.className = 'secondary'; open.dataset.action = 'meeting-join'; open.dataset.code = meeting.codigo; open.textContent = 'Entrar'; card.append(open);
      list.append(card);
    }
    wrapper.append(list); this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
  }

  async createMeeting() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.setStatus('El navegador no permite audio y vídeo. Utiliza HTTPS o localhost.');
      return;
    }
    let createdCode = null;
    try {
      this.setStatus('Solicitando acceso al micrófono y la cámara…');
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      const meeting = await this.request('/meetings', {
        method: 'POST',
        body: JSON.stringify({ nombre: `Reunión de ${new Date().toLocaleDateString()}`, accesoPorEnlace: true }),
      });
      createdCode = meeting.codigo;
      const detail = await this.request(`/meetings/${encodeURIComponent(createdCode)}`);
      this.meeting = detail.reunion;
      this.meetingUserId = detail.miUsuarioId;
      this.signalCursor = '0';
      this.micEnabled = true;
      this.cameraEnabled = true;
      this.renderMeetingRoom();
      await this.syncMeetingParticipants(detail.participantes || []);
      this.startMeetingPolling();
      this.setStatus(`Reunión creada. Comparte el código ${this.meeting.codigo} con los participantes.`);
    } catch (error) {
      if (createdCode) {
        try { await this.request(`/meetings/${encodeURIComponent(createdCode)}/end`, { method: 'POST' }); } catch { /* La reunión puede haberse cerrado ya. */ }
      }
      this.cleanupMeeting();
      this.setStatus(error instanceof Error ? error.message : 'No se pudo crear la reunión.');
    }
  }

  async joinMeeting(code) {
    const clean = (code || '').trim();
    if (!clean) { this.setStatus('Introduce un código de reunión.'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { this.setStatus('El navegador no permite audio y vídeo. Utiliza HTTPS o localhost.'); return; }
    if (this.meeting) await this.leaveMeeting();
    try {
      this.setStatus('Solicitando acceso al micrófono y la cámara…');
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      const joined = await this.request(`/meetings/${encodeURIComponent(clean)}/join`, { method: 'POST' });
      this.meeting = joined.reunion;
      this.meetingUserId = joined.miUsuarioId;
      this.signalCursor = '0';
      this.micEnabled = true; this.cameraEnabled = true;
      this.renderMeetingRoom();
      await this.syncMeetingParticipants(joined.participantes || []);
      this.startMeetingPolling();
      this.setStatus(`Conectado a ${this.meeting.nombre}. Comparte el código ${this.meeting.codigo}.`);
    } catch (error) {
      this.cleanupMeeting();
      this.setStatus(error instanceof Error ? error.message : 'No se pudo entrar a la reunión.');
    }
  }

  startMeetingPolling() {
    if (this.meetSignalPolling) window.clearInterval(this.meetSignalPolling);
    if (this.meetRosterPolling) window.clearInterval(this.meetRosterPolling);
    if (this.meetHeartbeatPolling) window.clearInterval(this.meetHeartbeatPolling);
    this.meetSignalPolling = window.setInterval(() => { if (this.meeting) void this.pollMeetingSignals(); }, 1200);
    this.meetRosterPolling = window.setInterval(() => { if (this.meeting) void this.refreshMeetingRoster(); }, 3500);
    this.meetHeartbeatPolling = window.setInterval(() => { if (this.meeting) void this.sendMeetingHeartbeat(); }, 15000);
  }

  async sendMeetingHeartbeat() {
    if (!this.meeting) return;
    try {
      await this.request(`/meetings/${encodeURIComponent(this.meeting.codigo)}/heartbeat`, { method: 'POST' });
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : 'Se perdió la conexión con la reunión.');
    }
  }

  renderMeetingRoom() {
    const wrapper = document.createElement('section'); wrapper.className = 'meeting-room';
    const top = document.createElement('div'); top.className = 'meeting-room-head';
    const title = document.createElement('strong'); title.textContent = this.meeting?.nombre || 'Reunión';
    const code = document.createElement('span'); code.textContent = `Código: ${this.meeting?.codigo || ''}`;
    const copyCode = document.createElement('button'); copyCode.className = 'link-button'; copyCode.type = 'button'; copyCode.dataset.action = 'meeting-copy'; copyCode.textContent = 'Copiar código';
    top.append(title, code, copyCode); wrapper.append(top);
    const stage = document.createElement('div'); stage.className = 'video-grid'; stage.dataset.videoGrid = '';
    const local = document.createElement('div'); local.className = 'video-card local-video';
    const localVideo = document.createElement('video'); localVideo.autoplay = true; localVideo.playsInline = true; localVideo.muted = true; localVideo.dataset.localVideo = '';
    if (this.localStream) localVideo.srcObject = this.localStream;
    const localLabel = document.createElement('span'); localLabel.textContent = 'Tú'; local.append(localVideo, localLabel); stage.append(local); wrapper.append(stage);
    const controls = document.createElement('div'); controls.className = 'meeting-controls';
    controls.innerHTML = `
      <button class="secondary" data-action="meeting-mic" type="button">🎙 Silenciar</button>
      <button class="secondary" data-action="meeting-camera" type="button">▣ Apagar cámara</button>
      <button class="danger" data-action="meeting-leave" type="button">Salir</button>
      ${this.meeting?.creadorId === this.meetingUserId ? '<button class="danger" data-action="meeting-end" type="button">Finalizar</button>' : ''}`;
    wrapper.append(controls);
    if (this.meeting?.creadorId === this.meetingUserId) {
      const inviteForm = document.createElement('form'); inviteForm.className = 'inline-form'; inviteForm.dataset.meetInviteForm = '';
      const ids = document.createElement('input'); ids.dataset.meetInviteIds = ''; ids.placeholder = 'ID externos, separados por coma'; ids.maxLength = 2400; ids.setAttribute('aria-label', 'Identificadores externos para invitar');
      const invite = document.createElement('button'); invite.className = 'secondary'; invite.type = 'submit'; invite.textContent = 'Invitar';
      inviteForm.append(ids, invite); wrapper.append(inviteForm);
    }
    this.setContent(''); this.shadowRoot.querySelector('[data-content]').append(wrapper);
  }

  async syncMeetingParticipants(participants) {
    const activeIds = new Set(participants.map((participant) => participant.id));
    for (const [peerId, connection] of this.peerConnections.entries()) {
      if (!activeIds.has(peerId)) { connection.close(); this.peerConnections.delete(peerId); this.pendingIce.delete(peerId); }
    }
    for (const participant of participants) {
      if (participant.id === this.meetingUserId) continue;
      await this.ensurePeer(participant.id);
    }
    this.renderParticipantVideos(participants);
  }

  async refreshMeetingRoster() {
    if (!this.meeting || this.refreshingRoster) return;
    this.refreshingRoster = true;
    try {
      const detail = await this.request(`/meetings/${encodeURIComponent(this.meeting.codigo)}`);
      await this.syncMeetingParticipants(detail.participantes || []);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo actualizar la lista de participantes.'); }
    finally { this.refreshingRoster = false; }
  }

  renderParticipantVideos(participants) {
    const grid = this.shadowRoot.querySelector('[data-video-grid]');
    if (!grid) return;
    const activeIds = new Set(participants.filter((p) => p.id !== this.meetingUserId).map((p) => p.id));
    for (const card of grid.querySelectorAll('[data-peer-card]')) {
      if (!activeIds.has(card.dataset.peerCard)) card.remove();
    }
    for (const participant of participants) {
      if (participant.id === this.meetingUserId || grid.querySelector(`[data-peer-card="${CSS.escape(participant.id)}"]`)) continue;
      const card = document.createElement('div'); card.className = 'video-card'; card.dataset.peerCard = participant.id;
      const video = document.createElement('video'); video.autoplay = true; video.playsInline = true; video.dataset.peerVideo = participant.id;
      const label = document.createElement('span'); label.textContent = participant.nombre;
      if (this.remoteStreams.has(participant.id)) video.srcObject = this.remoteStreams.get(participant.id);
      card.append(video, label); grid.append(card);
    }
  }

  getIceServers() {
    try {
      const parsed = JSON.parse(this.getAttribute('ice-servers') || '[]');
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch { this.setStatus('El atributo ice-servers contiene JSON no válido. Se usará STUN público.'); }
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  }

  async ensurePeer(peerId) {
    if (this.peerConnections.has(peerId)) return this.peerConnections.get(peerId);
    const pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
    this.peerConnections.set(peerId, pc);
    for (const track of this.localStream?.getTracks() || []) pc.addTrack(track, this.localStream);
    pc.onicecandidate = (event) => {
      if (event.candidate && this.meeting) void this.sendSignal(peerId, 'ice', event.candidate.toJSON());
    };
    pc.ontrack = (event) => {
      const video = this.shadowRoot.querySelector(`[data-peer-video="${CSS.escape(peerId)}"]`);
      if (event.streams[0]) {
        this.remoteStreams.set(peerId, event.streams[0]);
        if (video) video.srcObject = event.streams[0];
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.setStatus(`Conexión con un participante: ${pc.connectionState}.`);
    };
    // A single deterministic peer (the lower integration user ID) creates the offer.
    if (BigInt(this.meetingUserId) < BigInt(peerId) && pc.signalingState === 'stable') {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.sendSignal(peerId, 'offer', pc.localDescription.toJSON());
    }
    return pc;
  }

  async sendSignal(peerId, type, payload) {
    if (!this.meeting) return;
    try {
      await this.request(`/meetings/${encodeURIComponent(this.meeting.codigo)}/signals`, {
        method: 'POST', body: JSON.stringify({ destinatarioId: peerId, tipo: type, payload }),
      });
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo transmitir la señal de la reunión.'); }
  }

  async pollMeetingSignals() {
    if (!this.meeting || this.pollingSignals) return;
    this.pollingSignals = true;
    try {
      const signals = await this.request(`/meetings/${encodeURIComponent(this.meeting.codigo)}/signals?after=${encodeURIComponent(this.signalCursor)}`);
      for (const signal of signals) {
        this.signalCursor = signal.id;
        let pc = this.peerConnections.get(signal.remitenteId);
        if (!pc) pc = await this.ensurePeerWithoutOffer(signal.remitenteId);
        if (signal.tipo === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          await this.applyPendingIce(signal.remitenteId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await this.sendSignal(signal.remitenteId, 'answer', pc.localDescription.toJSON());
        } else if (signal.tipo === 'answer') {
          if (pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          await this.applyPendingIce(signal.remitenteId, pc);
        } else if (signal.tipo === 'ice') {
          const candidate = new RTCIceCandidate(signal.payload);
          if (pc.remoteDescription) await pc.addIceCandidate(candidate);
          else {
            const pending = this.pendingIce.get(signal.remitenteId) || [];
            pending.push(candidate); this.pendingIce.set(signal.remitenteId, pending);
          }
        }
      }
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron recibir señales de Meet.'); }
    finally { this.pollingSignals = false; }
  }

  async ensurePeerWithoutOffer(peerId) {
    if (this.peerConnections.has(peerId)) return this.peerConnections.get(peerId);
    const pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
    this.peerConnections.set(peerId, pc);
    for (const track of this.localStream?.getTracks() || []) pc.addTrack(track, this.localStream);
    pc.onicecandidate = (event) => { if (event.candidate && this.meeting) void this.sendSignal(peerId, 'ice', event.candidate.toJSON()); };
    pc.ontrack = (event) => {
      const video = this.shadowRoot.querySelector(`[data-peer-video="${CSS.escape(peerId)}"]`);
      if (event.streams[0]) {
        this.remoteStreams.set(peerId, event.streams[0]);
        if (video) video.srcObject = event.streams[0];
      }
    };
    return pc;
  }

  async applyPendingIce(peerId, pc) {
    const pending = this.pendingIce.get(peerId) || [];
    this.pendingIce.delete(peerId);
    for (const candidate of pending) {
      try { await pc.addIceCandidate(candidate); } catch { /* Se ignoran candidatos caducados durante una reconexión. */ }
    }
  }

  toggleMic() {
    this.micEnabled = !this.micEnabled;
    for (const track of this.localStream?.getAudioTracks() || []) track.enabled = this.micEnabled;
    const button = this.shadowRoot.querySelector('[data-action="meeting-mic"]');
    if (button) button.textContent = this.micEnabled ? '🎙 Silenciar' : '🎙 Activar micrófono';
  }

  toggleCamera() {
    this.cameraEnabled = !this.cameraEnabled;
    for (const track of this.localStream?.getVideoTracks() || []) track.enabled = this.cameraEnabled;
    const button = this.shadowRoot.querySelector('[data-action="meeting-camera"]');
    if (button) button.textContent = this.cameraEnabled ? '▣ Apagar cámara' : '▣ Activar cámara';
  }

  async inviteMeeting() {
    if (!this.meeting) return;
    const ids = this.value('[data-meet-invite-ids]').split(',').map((item) => item.trim()).filter(Boolean);
    if (!ids.length) { this.setStatus('Introduce uno o más identificadores externos.'); return; }
    if (ids.length > 20) { this.setStatus('Puedes invitar como máximo a 20 usuarios a la vez.'); return; }
    try {
      const result = await this.request(`/meetings/${encodeURIComponent(this.meeting.codigo)}/invite`, {
        method: 'POST', body: JSON.stringify({ usuarioExternoIds: [...new Set(ids)] }),
      });
      const input = this.shadowRoot.querySelector('[data-meet-invite-ids]');
      if (input) input.value = '';
      this.setStatus(`${result.invitados.length} invitaciones registradas. ${result.noEncontrados.length} identificadores no fueron encontrados.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudieron enviar las invitaciones.'); }
  }

  async copyMeetingCode() {
    const code = this.meeting?.codigo;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.setStatus('Código de reunión copiado. Compártelo solo con las personas invitadas.');
    } catch {
      this.setStatus(`Código de reunión: ${code}`);
    }
  }

  async leaveMeeting() {
    const codigo = this.meeting?.codigo;
    if (codigo) {
      try { await this.request(`/meetings/${encodeURIComponent(codigo)}/leave`, { method: 'POST' }); }
      catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo salir de la reunión.'); }
    }
    this.cleanupMeeting();
    await this.loadMeetings();
  }

  async endMeeting() {
    const codigo = this.meeting?.codigo;
    if (!codigo) return;
    try {
      await this.request(`/meetings/${encodeURIComponent(codigo)}/end`, { method: 'POST' });
      this.cleanupMeeting(); this.setStatus('La reunión ha finalizado.'); await this.loadMeetings();
    } catch (error) { this.setStatus(error instanceof Error ? error.message : 'No se pudo finalizar la reunión.'); }
  }

  cleanupMeeting() {
    if (this.meetSignalPolling) window.clearInterval(this.meetSignalPolling);
    if (this.meetRosterPolling) window.clearInterval(this.meetRosterPolling);
    if (this.meetHeartbeatPolling) window.clearInterval(this.meetHeartbeatPolling);
    this.meetSignalPolling = null; this.meetRosterPolling = null; this.meetHeartbeatPolling = null;
    for (const pc of this.peerConnections.values()) pc.close();
    this.peerConnections.clear(); this.pendingIce.clear(); this.remoteStreams.clear();
    this.pollingSignals = false; this.refreshingRoster = false;
    for (const track of this.localStream?.getTracks() || []) track.stop();
    this.localStream = null; this.meeting = null; this.meetingUserId = null; this.signalCursor = '0';
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host{font:14px/1.45 Inter,ui-sans-serif,system-ui,sans-serif;color:#1f2937;position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:2147483000;color-scheme:light}
        *{box-sizing:border-box}button,input,select{font:inherit}button,select{cursor:pointer}button:disabled{opacity:.55;cursor:not-allowed}
        .toggle{width:58px;height:58px;border:0;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,#a855f7,#6d28d9);color:#fff;box-shadow:0 8px 28px #4c1d9545;transition:transform .2s,box-shadow .2s}
        .toggle:hover{transform:translateY(-2px);box-shadow:0 12px 32px #4c1d9560}.toggle svg{width:26px;height:26px}
        .panel{position:absolute;right:0;bottom:72px;width:min(390px,calc(100vw - 24px));height:min(570px,calc(100dvh - 104px));background:#fff;border:1px solid #e5e7eb;border-radius:20px;box-shadow:0 20px 65px #11182735;display:flex;flex-direction:column;overflow:hidden;transform-origin:bottom right;animation:panel-in .2s ease-out}
        .panel[hidden]{display:none}@keyframes panel-in{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
        .head{display:flex;align-items:center;gap:10px;padding:14px 16px;background:linear-gradient(120deg,#7c3aed,#5b21b6);color:white}.brand{flex:1;min-width:0}.brand strong{display:block;font-size:15px}.brand span{font-size:11px;opacity:.82}.close{border:0;background:#ffffff20;color:white;border-radius:9px;width:34px;height:34px;font-size:20px}
        .tabs{display:flex;gap:4px;padding:8px;border-bottom:1px solid #eee;background:#fff}.tabs button{flex:1;border:0;background:transparent;color:#6b7280;border-radius:10px;padding:8px 4px;font-size:12px;font-weight:700}.tabs button.active{background:#f3e8ff;color:#6d28d9}.tabs button[hidden]{display:none}
        .content{display:flex;flex:1;min-height:0;overflow:hidden;background:#fafafa}.status{min-height:24px;padding:5px 12px;color:#6b7280;font-size:11px;border-top:1px solid #eee;background:#fff}
        .chat-view,.community-view,.meet-view,.meeting-room{display:flex;flex-direction:column;flex:1;min-height:0;width:100%;padding:12px;gap:10px}.chat-tools,.directory-tools{display:flex;gap:7px;align-items:center}.chat-tools select,.directory-tools input{min-width:0;flex:1;border:1px solid #d1d5db;border-radius:10px;padding:9px 10px;background:#fff;color:#111827;font-size:11px}.directory-tools input{width:100%}.user-results{display:flex;gap:6px;overflow-x:auto;max-height:72px}.user-result{display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:0 0 auto;max-width:150px;border:1px solid #e5e7eb;border-radius:10px;background:#fff;padding:7px 9px;text-align:left}.user-pick{display:flex;align-items:center;gap:5px}.user-pick input{width:14px;height:14px}.user-result strong{font-size:11px;overflow-wrap:anywhere}.user-result span{font-size:9px;color:#64748b;overflow-wrap:anywhere}.messages{list-style:none;margin:0;padding:4px 2px;display:flex;flex:1;min-height:0;flex-direction:column;gap:9px;overflow:auto}.message{max-width:86%;align-self:flex-end;background:#ede9fe;border-radius:14px 14px 3px 14px;padding:9px 11px;overflow-wrap:anywhere}.message.app-message{align-self:flex-start;background:#f1f5f9;border-radius:14px 14px 14px 3px}.message p{margin:0;white-space:pre-wrap}.message time{display:block;margin-top:4px;text-align:right;color:#6b7280;font-size:10px}.author{display:block;font-size:10px;color:#6d28d9;margin-bottom:3px}
        .composer,.inline-form{display:flex;gap:8px}.composer{padding-top:9px;border-top:1px solid #e5e7eb}.composer input,.inline-form input,.inline-form select{min-width:0;flex:1;border:1px solid #d1d5db;border-radius:11px;padding:10px 11px;background:white;color:#111827}.primary,.secondary,.danger{border:0;border-radius:11px;padding:9px 12px;font-weight:700;font-size:12px}.primary{background:#6d28d9;color:white}.secondary{background:#f3e8ff;color:#6d28d9}.danger{background:#fee2e2;color:#b91c1c}.send{min-width:42px;font-size:18px;padding:6px}.full{width:100%}
        .section-intro{display:flex;flex-direction:column;gap:2px}.section-intro strong,.community-title,.meet-view>strong{font-size:14px}.section-intro span,.muted{font-size:11px;color:#6b7280}.muted{margin:0}.card-list,.channel-list{display:flex;flex-direction:column;gap:7px;overflow:auto;min-height:0}.community-card,.meeting-card{display:flex;align-items:center;gap:8px;padding:10px;border:1px solid #e5e7eb;border-radius:12px;background:#fff}.card-info{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0}.card-info strong{font-size:12px;overflow-wrap:anywhere}.card-info span{font-size:10px;color:#64748b;overflow-wrap:anywhere}.link-button{align-self:flex-start;border:0;background:transparent;color:#6d28d9;font-size:12px;font-weight:700;padding:2px}.channel-button{flex:1;text-align:left;border:0;border-radius:9px;background:#f1f5f9;padding:9px 10px;color:#334155;font-size:12px}.channel-button.selected{background:#ede9fe;color:#6d28d9;font-weight:700}.channel-chat{display:flex;flex:1;min-height:0;flex-direction:column;gap:6px;border-top:1px solid #eee;padding-top:8px}.channel-chat>strong{font-size:12px}.messages.compact{max-height:185px}.inline-form{width:100%}.empty,.loading{padding:25px 12px;text-align:center;color:#6b7280;font-size:12px}.empty strong{display:block;color:#374151;margin-bottom:5px}.empty p{margin:0}
        .meeting-room-head{display:flex;flex-direction:column;gap:3px}.meeting-room-head strong{font-size:14px}.meeting-room-head span{font-size:10px;color:#64748b;overflow-wrap:anywhere}.video-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;flex:1;min-height:0;align-content:start;overflow:auto}.video-card{position:relative;min-height:110px;border-radius:12px;overflow:hidden;background:#111827}.video-card video{width:100%;height:100%;min-height:110px;object-fit:cover}.video-card>span{position:absolute;left:7px;bottom:6px;padding:3px 6px;border-radius:6px;background:#0009;color:white;font-size:10px}.meeting-controls{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}.meeting-controls button{padding:8px;font-size:10px}.meet-view .card-list{flex:1}
        button:focus-visible,input:focus-visible{outline:3px solid #c084fc;outline-offset:2px}
        @media(max-width:480px){:host{right:12px;bottom:12px}.panel{right:-4px;bottom:68px;width:calc(100vw - 16px);height:min(620px,calc(100dvh - 92px));border-radius:17px}.toggle{width:54px;height:54px}}
        @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
      </style>
      <section class="panel" data-panel hidden aria-label="Wydovibe integrado" aria-modal="false">
        <header class="head"><div class="brand"><strong>Wydovibe</strong><span>Comunicación en tu plataforma</span></div><button class="close" data-close data-action="close" type="button" aria-label="Cerrar">×</button></header>
        <nav class="tabs" aria-label="Módulos de Wydovibe" role="tablist">
          <button data-tab="chat" data-action="tab" type="button" role="tab" aria-selected="true">Chat</button>
          <button data-tab="communities" data-action="tab" type="button" role="tab" aria-selected="false">Comunidades</button>
          <button data-tab="meet" data-action="tab" type="button" role="tab" aria-selected="false">Meet</button>
        </nav>
        <main class="content" data-content></main>
        <p class="status" data-status role="status" aria-live="polite">Esperando sesión…</p>
      </section>
      <button class="toggle" data-toggle type="button" aria-expanded="false" aria-label="Abrir Wydovibe">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/></svg>
      </button>`;
  }
}

if (!customElements.get('wydovibe-chat')) customElements.define('wydovibe-chat', WydovibeChat);
