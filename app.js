/* DuoChat application logic. PeerJS only brokers the initial WebRTC connection. */
(() => {
  const $ = id => document.getElementById(id);
  document.querySelectorAll('[data-draft]').forEach(button => {
    button.addEventListener('click', () => {
      const input = $('messageInput');
      const draft = [input.value, button.dataset.draft].filter(Boolean).join(' ');
      if (draft.length > input.maxLength) return toast('Message is full.');
      input.value = draft;
      button.closest('details').open = false;
      input.focus();
      input.dispatchEvent(new Event('input'));
    });
  });
  const el = { connect: $('connectScreen'), chat: $('chatScreen'), myId: $('myId'), friendId: $('friendId'), pass: $('passphrase'), connectBtn: $('connectButton'), error: $('connectError'), peerState: $('peerState'), status: $('connectionStatus'), typing: $('typingStatus'), messages: $('messages'), input: $('messageInput'), composer: $('composer'), file: $('fileInput'), preview: $('filePreview'), fileName: $('fileName'), toast: $('toast') };
  $('generateCode').addEventListener('click', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const code = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    el.pass.value = code;
    el.pass.type = 'text';
    $('showCode').textContent = 'Hide code';
    $('showCode').setAttribute('aria-pressed', 'true');
    showError('Share this code privately. Both people must use the same code.');
  });
  $('showCode').addEventListener('click', () => {
    const visible = el.pass.type === 'password';
    el.pass.type = visible ? 'text' : 'password';
    $('showCode').textContent = visible ? 'Hide code' : 'Show code';
    $('showCode').setAttribute('aria-pressed', String(visible));
  });
  $('copyCode').addEventListener('click', async () => {
    if (!el.pass.value) return showError('Generate or enter a code first.');
    try { await navigator.clipboard.writeText(el.pass.value); showError('Code copied. Share it privately and clear the clipboard afterward.'); }
    catch { showError('Could not copy. Use Show code to copy it manually.'); }
  });
  let peer, conn, key, typingTimer, selectedFile, lastTypingSent = 0, receivedFiles = Object.create(null), reconnectTimer, signalRetryTimer, flushing = false, roomBase, peerSlot = 0, preferredSlot = 0, cloud;
  let cloudRetryTimer, cloudGeneration = 0, cloudAttempt = 0, cloudConnected = false;
  let mediaCall, localStream, pendingCall, callToken, callVideo = false, callReady;
  let outgoingStream, filterSource, filterFrame, activeFilter = 'natural';
  let faceTracker, faceTrackerLoading, faceMeshScriptLoading, faceLandmarks, faceSeenAt = 0, faceBusy = false, lastFaceCheck = 0;
  const FACE_EFFECTS = new Set(['crown', 'hearts', 'glasses']);
  const FILTERS = {
    natural: 'none',
    glow: 'brightness(1.13) contrast(1.05) saturate(1.22)',
    dream: 'brightness(1.08) sepia(0.25) saturate(1.35)',
    mono: 'grayscale(1) contrast(1.12)',
    crown: 'none', hearts: 'none', glasses: 'none'
  };
  const SESSION_DB = 'saumoon-session-db';
  let activeDbName = 'duochat-local';
  const MAX_FILE = 5 * 1024 * 1024, CHUNK_SIZE = 42 * 1024, MESSAGE_LIFETIME = 24 * 60 * 60 * 1000;
  const expired = time => Number.isFinite(time) && time <= Date.now() - MESSAGE_LIFETIME;

  const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#039;' })[c]);
  const starters = [
    'What tiny thing made you smile today? ✨',
    'If we could teleport anywhere tonight, where? 🌙',
    'Pick a song for our mood right now 🎶',
    'What should our next little adventure be? 💫'
  ];
  let starterIndex = Math.floor(Math.random() * starters.length);
  function toast(text) { el.toast.textContent = text; el.toast.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.toast.classList.remove('show'), 2600); }
  // Cloud text sync and the direct WebRTC link have independent availability.
  function setStatus(text, online = false) {
    el.status.textContent = online ? 'Calls connected' : cloudConnected && /Offline|Waiting|interrupted|timed out|connecting/i.test(text) ? 'Text sync on · calls connecting' : text;
    el.status.style.color = online || cloudConnected ? '#169c5a' : '';
  }
  function canSend() { return conn?.open && conn.ready && key; }
  function showError(message) { el.error.textContent = message; }
  function formatTime(time) { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(time)); }
  function stateTick(state) { return state === 'read' ? '<span class="ticks read">✓✓</span>' : state === 'delivered' ? '<span class="ticks">✓✓</span>' : state === 'sent' ? '<span class="ticks">✓</span>' : '<span class="ticks">◷</span>'; }
  function attachmentMarkup(file) { const url = file.data ? URL.createObjectURL(new Blob([base64ToBytes(file.data)], { type: 'application/octet-stream' })) : ''; return `<a class="attachment" href="${url || '#'}" ${url ? `download="${escape(file.name)}"` : ''}><span class="file-icon">${file.type?.startsWith('image/') ? '▧' : '▣'}</span><span>${escape(file.name)}<br><small>${Math.ceil(file.size / 1024)} KB</small></span></a>`; }
  function messageNode(msg) { const node = document.createElement('article'); node.className = `bubble ${msg.mine ? 'mine' : ''}`; node.dataset.id = msg.id; node.innerHTML = `${msg.text ? `<div class="body">${escape(msg.text)}</div>` : ''}${msg.file ? attachmentMarkup(msg.file) : ''}<div class="meta"><span>${formatTime(msg.time)}</span>${msg.mine ? stateTick(msg.state) : ''}</div>`; return node; }
  async function renderMessages() {
    await DuoDB.pruneExpired();
    const messages = await DuoDB.getMessages();
    el.messages.innerHTML = '';
    if (!messages.length) {
      el.messages.innerHTML = `<div class="empty"><div class="empty-art" aria-hidden="true">♥<span>✦</span></div><h2>The story starts here</h2><p>Need a little spark? Try this:</p><blockquote id="starterText">${escape(starters[starterIndex])}</blockquote><div class="empty-actions"><button type="button" data-empty-action="next">Another idea ↻</button><button type="button" data-empty-action="use">Use this →</button></div><small>Messages disappear after 24 hours.</small></div>`;
    } else messages.forEach(m => el.messages.append(messageNode(m)));
    scrollBottom();
  }
  el.messages.addEventListener('click', event => {
    const button = event.target.closest('[data-empty-action]');
    if (!button) return;
    if (button.dataset.emptyAction === 'next') {
      starterIndex = (starterIndex + 1) % starters.length;
      $('starterText').textContent = starters[starterIndex];
    } else {
      el.input.value = starters[starterIndex];
      el.input.dispatchEvent(new Event('input'));
      el.input.focus();
    }
  });
  function scrollBottom() { requestAnimationFrame(() => { el.messages.scrollTop = el.messages.scrollHeight; }); }
  async function saveAndRender(message) { await DuoDB.putMessage(message); const empty = el.messages.querySelector('.empty'); if (empty) empty.remove(); el.messages.append(messageNode(message)); scrollBottom(); }
  async function replaceMessage(id) { const msg = (await DuoDB.getMessages()).find(m => m.id === id); const old = el.messages.querySelector(`[data-id="${CSS.escape(id)}"]`); if (msg && old) old.replaceWith(messageNode(msg)); }

  async function startCloudSync() {
    clearTimeout(cloudRetryTimer);
    const generation = ++cloudGeneration;
    cloud?.close(); cloud = null; cloudConnected = false;
    const config = window.SauMoonFirebaseConfig;
    if (!config?.projectId || !config?.apiKey || !config?.appId) return;
    const currentRoom = roomBase;
    $('cloudStatus').textContent = 'Connecting encrypted cloud sync…';
    try {
      const { connectCloud } = await import('./firebase-sync.js?v=3');
      const session = await connectCloud(config, currentRoom, key, DuoCrypto, async (payload, id) => {
        if (roomBase !== currentRoom || !payload || payload.id !== id || typeof payload.text !== 'string' || payload.text.length > 4000 || !Number.isFinite(payload.time) || expired(payload.time)) return;
        if ((await DuoDB.getMessages()).some(message => message.id === id)) return;
        const message = { id, text: payload.text, time: payload.time, mine: false, state: 'delivered', room: currentRoom };
        await saveAndRender(message);
        notify(message);
      }, status => { if (roomBase === currentRoom && generation === cloudGeneration) { cloudConnected = status === 'Encrypted cloud sync on'; $('cloudStatus').textContent = status; if (!canSend()) setStatus('Calls connecting…'); } },
      () => { if (generation === cloudGeneration) { cloud?.close(); cloud = null; cloudConnected = false; setStatus('Calls connecting…'); scheduleCloudRetry(); } });
      if (roomBase !== currentRoom || generation !== cloudGeneration) { session.close(); return; }
      cloud = session;
      cloudAttempt = 0;
      for (const message of await DuoDB.getMessages()) {
        if (message.mine && message.room === currentRoom && !message.file) {
          try { await cloud.upload(message); } catch (error) { console.warn('Cloud backup:', error); $('cloudStatus').textContent = 'Cloud backup pending — retrying…'; cloud.close(); cloud = null; cloudConnected = false; scheduleCloudRetry(); break; }
        }
      }
    } catch (error) {
      console.warn('Cloud sync:', error);
      if (generation !== cloudGeneration) return;
      cloudConnected = false;
      if (error.message === 'This cloud room already has two devices.') {
        $('cloudStatus').textContent = error.message;
      } else {
        $('cloudStatus').textContent = 'Cloud sync interrupted — retrying…';
        scheduleCloudRetry();
      }
    }
  }
  function scheduleCloudRetry() {
    clearTimeout(cloudRetryTimer);
    if (!key || !roomBase) return;
    const delay = Math.min(60000, 2000 * 2 ** Math.min(cloudAttempt++, 5));
    cloudRetryTimer = setTimeout(() => { if (navigator.onLine) startCloudSync(); else scheduleCloudRetry(); }, delay);
  }
  window.addEventListener('online', () => { if (key && !cloud) startCloudSync(); if (key && (!peer || peer.destroyed)) initPeer(); else if (key && !conn) scheduleReconnect(); });

  let relayConfig;
  function configureRelay() {
    const value = $('relayUrls').value.trim();
    if (!value) { relayConfig = undefined; return; }
    const urls = value.split(/\s+/);
    if (urls.some(url => !/^turns?:[\w.\-]+(?::\d+)?(?:\?transport=(?:udp|tcp))?$/i.test(url)) ||
        !$('relayUser').value.trim() || !$('relayPassword').value) throw new Error('Check the TURN URLs, username and password.');
    relayConfig = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' },
      { urls, username: $('relayUser').value.trim(), credential: $('relayPassword').value }] };
  }
  function initPeer(slot = preferredSlot) {
    if (!window.Peer) { showError('The PeerJS library could not load. Check your internet connection and refresh.'); return; }
    peerSlot = slot;
    // Bundled PeerJS removes the CDN dependency. Multiple STUN servers improve
    // direct connections; restrictive networks still need an optional TURN relay.
    const iceServers = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
    peer = new Peer(`${roomBase}-${slot}`, { config: relayConfig || { iceServers }, debug: 1 });
    peer.on('open', () => { if (endpoint !== peer) return; clearTimeout(signalRetryTimer); if (!canSend()) setStatus('Waiting for your friend…'); if (slot === 1) scheduleReconnect(); });
    peer.on('connection', async incoming => {
      if (!key && el.pass.value.length >= 6) { try { await prepareKey(); } catch (_) {} }
      if (!key) { incoming.on('open', () => incoming.close()); toast('Incoming connection refused: enter your shared secret first.'); return; }
      if (conn?.ready) { incoming.on('open', () => incoming.close()); return; }
      if (conn) {
        // Both people may press Connect at once. Keep the same connection on both ends.
        if (peer.id < incoming.peer) { incoming.on('open', () => incoming.close()); return; }
        conn.close();
      }
      attachConnection(incoming);
    });
    peer.on('call', incoming => {
      if (!canSend() || incoming.peer !== conn.peer || !callToken || incoming.metadata?.token !== callToken || mediaCall || pendingCall) { incoming.close(); return; }
      callToken = null; pendingCall = incoming; callVideo = incoming.metadata.video === true;
      $('callPanel').classList.remove('hidden'); $('callStatus').textContent = `Incoming ${callVideo ? 'video' : 'voice'} call`;
      $('acceptCall').classList.remove('hidden');
      incoming.on('close', () => endCall(false)); incoming.on('error', () => endCall(false));
    });
    const endpoint = peer;
    let signalTimer;
    function restoreSignaling() {
      clearTimeout(signalTimer);
      if (endpoint !== peer || endpoint.destroyed || !endpoint.disconnected) return;
      if (navigator.onLine) {
        try { endpoint.reconnect(); } catch { /* Retry when the network settles. */ }
      }
      signalTimer = setTimeout(restoreSignaling, 5000);
    }
    endpoint.on('disconnected', () => {
      if (!canSend()) setStatus('Network interrupted — reconnecting…');
      clearTimeout(signalTimer);
      signalTimer = setTimeout(restoreSignaling, 2000);
    });
    window.addEventListener('online', restoreSignaling);
    endpoint.on('close', () => {
      clearTimeout(signalTimer);
      window.removeEventListener('online', restoreSignaling);
    });
    peer.on('error', err => {
      if (endpoint !== peer) return;
      console.warn('PeerJS:', err);
      if (err.type === 'unavailable-id' && slot === preferredSlot) { peer.destroy(); initPeer(1 - slot); return; }
      if (err.type === 'unavailable-id') { failConnection('Both connection slots are busy. Close extra SauMoon tabs on both phones and tap Reconnect calls.'); return; }
      if (err.type === 'peer-unavailable') {
        if (!canSend()) {
          // PeerJS may not emit close for a connection that never opened.
          const pending = conn; conn = null; pending?.close();
          setStatus('Waiting for your friend…'); scheduleReconnect();
        }
        return;
      }
      // Signaling can drop while the existing WebRTC data channel still works.
      // Rebuilding the peer in that case would disconnect an active conversation.
      if (canSend()) { restoreSignaling(); return; }
      // The public signaling service can be briefly unreachable. Keep the chat
      // open for encrypted cloud text sync, and retry signaling automatically.
      setStatus('P2P network interrupted — retrying…');
      clearTimeout(signalRetryTimer);
      signalRetryTimer = setTimeout(() => {
        if (!key || peer !== endpoint || conn?.open) return;
        const pending = conn; conn = null; pending?.close();
        endpoint.destroy();
        initPeer(slot);
      }, 5000);
    });
  }
  async function prepareKey() {
    const pass = el.pass.value;
    if (pass.length < 12) throw new Error('Secret code needs at least 12 characters.');
    if (!window.crypto?.subtle || !navigator.locks?.request) throw new Error('Open the HTTPS SauMoon link directly in Chrome to unlock chats.');
    try {
      const store = createChatStore('duochat-local');
      try {
        await store.unlock(pass);
        DuoDB = store;
        activeDbName = 'duochat-local';
      } catch (error) {
        if (error.name !== 'OperationError' && error.message !== 'Wrong local history code') throw error;
        const name = await DuoCrypto.roomId(pass, 'separate-local-history');
        if (!allowSeparate && !localStorage.getItem(name)) throw error;
        const separate = createChatStore(name);
        await separate.unlock(pass);
        localStorage.setItem(name, '1');
        DuoDB = separate;
        activeDbName = name;
      }
    } catch (error) {
      if (error.name === 'OperationError' || error.message === 'Wrong local history code') {
        $('freshChat').hidden = false;
        throw new Error('Enter the original code for saved messages, or use this code with separate history below. Your previous chats are kept.');
      }
      if (error.name === 'QuotaExceededError') throw new Error('Device storage is full. Free some space without clearing SauMoon data, then retry.');
      throw new Error('Browser storage is unavailable. Open SauMoon directly in Chrome and retry.');
    }
    key = await DuoCrypto.makeKey(pass);
  }
  async function startConnection() {
    try { configureRelay(); } catch (error) { showError(error.message); return false; }
    showError('');
    try {
      if (!window.Peer) throw new Error('Connection code could not load. Refresh SauMoon.');
      const normalize = value => { let digits = value.replace(/\D/g, ''); if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2); return digits; };
      const own = normalize($('ownNumber').value), friend = normalize($('friendNumber').value);
      if (!/^[6-9]\d{9}$/.test(own) || !/^[6-9]\d{9}$/.test(friend) || own === friend) throw new Error('Enter two different valid 10-digit Indian phone numbers.');
      preferredSlot = own < friend ? 0 : 1;
      await prepareKey();
      roomBase = await DuoCrypto.roomId(el.pass.value, [own, friend].sort().join(':'));
      if (peer) peer.destroy();
      clearTimeout(reconnectTimer); clearTimeout(signalRetryTimer); conn = null;
      try {
        await DuoDB.rememberSession({ roomBase, own, friend }, key);
        localStorage.setItem(SESSION_DB, activeDbName);
      } catch (error) { console.warn('Remember session:', error); toast('This browser could not remember the session.'); }
      el.pass.value = '';
      setStatus('Connecting…'); initPeer();
    }
    catch (err) { showError(err.message || 'Could not prepare secure connection.'); return false; }
    return true;
  }
  function attachConnection(connection) {
    if (conn && conn !== connection) conn.close(); conn = connection; conn.ready = false;
    // Retry stalled ICE negotiation after switching Wi-Fi or mobile networks.
    const deadline = setTimeout(() => {
      if (conn !== connection || connection.ready) return;
      conn = null;
      connection.close();
      setStatus('Connection timed out — waiting for your friend…');
      scheduleReconnect();
    }, 30000);
    connection.on('close', () => clearTimeout(deadline));
    conn.on('open', async () => { setStatus('Checking shared secret…'); try { connection.challenge = uid(); await sendEncrypted({ type: 'hello', version: 2, nonce: connection.challenge }); } catch (err) { failConnection('Could not start encrypted connection.'); } });
    let incomingQueue = Promise.resolve();
    conn.on('data', packet => { incomingQueue = incomingQueue.then(() => conn === connection ? receivePacket(packet) : undefined).catch(err => console.error('Packet error:', err)); });
    conn.on('close', () => { if (conn === connection) { endCall(false); conn = null; setStatus('Offline — messages will queue'); scheduleReconnect(); } });
    conn.on('error', error => {
      console.warn('Data channel:', error);
      if (conn !== connection) return;
      connection.close();
      conn = null;
      setStatus('Connection interrupted — reconnecting…');
      scheduleReconnect();
    });
  }
  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    if (!key || !peer || peer.destroyed || peerSlot !== 1 || conn?.open) return;
    reconnectTimer = setTimeout(() => {
      if (conn || !peer?.open) { if (!conn) scheduleReconnect(); return; }
      try { attachConnection(peer.connect(`${roomBase}-0`, { reliable: true, serialization: 'json' })); }
      catch (error) { console.warn('Reconnect:', error); scheduleReconnect(); }
    }, 2500);
  }
  function failConnection(message) { if (message.includes('secrets do not match')) { key = null; clearTimeout(reconnectTimer); } if (conn) conn.close(); setStatus('Offline'); showError(message); toast(message); }
  async function sendEncrypted(payload) { if (!conn?.open || !key) throw new Error('Not connected'); conn.send(await DuoCrypto.encrypt(key, payload)); }
  async function receivePacket(packet) {
    let data; try { data = await DuoCrypto.decrypt(key, packet); } catch (_) { return failConnection('Shared secrets do not match. Connection rejected.'); }
    if (data.type === 'hello' && data.version === 2 && typeof data.nonce === 'string' && data.nonce.length <= 100) { await sendEncrypted({ type: 'hello-ok', nonce: data.nonce }); return; }
    if (data.type === 'hello-ok' && conn.challenge && data.nonce === conn.challenge) { conn.challenge = null; conn.ready = true; showError(''); setStatus('Online', true); await flushQueue(); return; }
    if (!conn.ready) return;
    if (data.type === 'call-offer' && typeof data.token === 'string' && !mediaCall && !pendingCall) { callToken = data.token; await sendEncrypted({ type: 'call-ready', token: data.token }); setTimeout(() => { if (callToken === data.token) callToken = null; }, 30000); }
    if (data.type === 'call-ready' && callReady?.token === data.token) callReady.resolve();
    if (data.type === 'call-end') endCall(false);
    if (data.type === 'message') { const input = data.message; if (!input || typeof input.id !== 'string' || input.id.length > 100 || typeof input.text !== 'string' || input.text.length > 4000 || !Number.isFinite(input.time) || expired(input.time) || Math.abs(input.time - Date.now()) > 31536000000) return; const msg = { id: input.id, text: input.text, time: input.time, mine: false, state: 'delivered' }; if (!(await DuoDB.getMessages()).some(m => m.id === msg.id)) { await saveAndRender(msg); notify(msg); } await sendEncrypted({ type: 'receipt', id: msg.id, state: document.visibilityState === 'visible' ? 'read' : 'delivered' }); }
    if (data.type === 'receipt' && ['delivered', 'read'].includes(data.state)) { const current = (await DuoDB.getMessages()).find(m => m.id === data.id && m.mine); if (current && !(current.state === 'read' && data.state === 'delivered')) { await DuoDB.updateState(data.id, data.state); await replaceMessage(data.id); } }
    if (data.type === 'typing') { el.typing.textContent = 'typing…'; clearTimeout(typingTimer); typingTimer = setTimeout(() => el.typing.textContent = '', 1400); }
    if (data.type === 'file-start' && typeof data.id === 'string' && data.id.length <= 100 && typeof data.name === 'string' && data.name.length <= 255 && typeof data.mime === 'string' && data.mime.length <= 100 && Number.isInteger(data.size) && data.size >= 0 && data.size <= MAX_FILE && Number.isFinite(data.time) && Math.abs(data.time - Date.now()) < 31536000000 && Object.keys(receivedFiles).length < 2) receivedFiles[data.id] = { ...data, chunks: [] };
    if (data.type === 'file-chunk' && Object.hasOwn(receivedFiles, data.id)) { const f = receivedFiles[data.id]; if (Number.isInteger(data.index) && data.index >= 0 && data.index < Math.ceil((MAX_FILE * 4 / 3 + 4) / CHUNK_SIZE) && typeof data.chunk === 'string' && data.chunk.length <= CHUNK_SIZE && data.index === f.chunks.length) f.chunks.push(data.chunk); }
    if (data.type === 'file-end' && Object.hasOwn(receivedFiles, data.id)) { const f = receivedFiles[data.id]; delete receivedFiles[data.id]; const data64 = f.chunks.join(''); const bytes = base64ToBytes(data64); if (bytes.length !== f.size || bytes.length > MAX_FILE || expired(f.time)) return; const file = { name: f.name, size: f.size, type: f.mime, data: data64 }; const msg = { id: f.id, time: f.time, mine: false, state: 'delivered', file }; if (!(await DuoDB.getMessages()).some(m => m.id === msg.id)) { await saveAndRender(msg); notify(msg); } await sendEncrypted({ type: 'receipt', id: msg.id, state: document.visibilityState === 'visible' ? 'read' : 'delivered' }); }
  }
  async function flushQueue() { if (!canSend() || flushing) return; flushing = true; try { for (const msg of await DuoDB.getPending()) { if (msg.room !== roomBase) continue; try { await transmit(msg); } catch { break; } } } finally { flushing = false; } }
  async function transmit(msg) { if (msg.file?.data) return sendFile(msg); await sendEncrypted({ type: 'message', message: { ...msg, state: 'sent' } }); }
  async function sendText(text) { const msg = { id: uid(), text, time: Date.now(), mine: true, state: 'queued', room: roomBase }; await saveAndRender(msg); const session = cloud; if (session) session.upload(msg).catch(error => { console.warn('Cloud backup:', error); if (cloud !== session) return; $('cloudStatus').textContent = 'Cloud backup pending — retrying…'; session.close(); cloud = null; scheduleCloudRetry(); }); if (canSend()) try { await transmit(msg); } catch { toast('Message queued until reconnection.'); } }
  const bytesToBase64 = bytes => { let out = ''; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(out); };
  const base64ToBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  async function queueFile(file) { const data = bytesToBase64(new Uint8Array(await file.arrayBuffer())); const msg = { id: uid(), time: Date.now(), mine: true, state: 'queued', room: roomBase, file: { name: file.name, size: file.size, type: file.type || 'application/octet-stream', data } }; await saveAndRender(msg); if (canSend()) try { await transmit(msg); } catch { toast('File queued until reconnection.'); } }
  async function sendFile(msg) { const f = msg.file; await sendEncrypted({ type: 'file-start', id: msg.id, messageId: msg.id, name: f.name, size: f.size, mime: f.type, time: msg.time }); for (let i = 0, n = 0; i < f.data.length; i += CHUNK_SIZE, n++) await sendEncrypted({ type: 'file-chunk', id: msg.id, index: n, chunk: f.data.slice(i, i + CHUNK_SIZE) }); await sendEncrypted({ type: 'file-end', id: msg.id, messageId: msg.id, time: msg.time }); }
  // Keep message text and attachment names out of OS notification history.
  function notify() { if (document.hidden && Notification.permission === 'granted') new Notification('SauMoon', { body: 'New private message' }); }
  async function openMedia(video) { return navigator.mediaDevices.getUserMedia({ audio: true, video }); }
  function drawFaceEffect(context, width, height) {
    if (!FACE_EFFECTS.has(activeFilter) || !faceLandmarks || Date.now() - faceSeenAt > 700) return;
    const points = faceLandmarks;
    const xs = points.map(point => point.x * width), ys = points.map(point => point.y * height);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const size = right - left, middle = (left + right) / 2;
    const eyeA = points[33], eyeB = points[263];
    const angle = Math.atan2((eyeB.y - eyeA.y) * height, (eyeB.x - eyeA.x) * width);
    context.save(); context.filter = 'none'; context.translate(middle, (top + bottom) / 2); context.rotate(angle);
    context.textAlign = 'center'; context.textBaseline = 'middle';
    if (activeFilter === 'crown') {
      context.font = `${Math.round(size * .72)}px system-ui`;
      context.fillText('👑', 0, -(bottom - top) * .55);
    } else if (activeFilter === 'hearts') {
      context.font = `${Math.round(size * .25)}px system-ui`;
      context.fillText('💗', -size * .42, size * .08);
      context.fillText('💗', size * .42, size * .08);
    } else if (activeFilter === 'glasses') {
      const eyeY = ((eyeA.y + eyeB.y) * height / 2) - (top + bottom) / 2;
      context.fillStyle = '#252036dc'; context.strokeStyle = '#f7c6d9'; context.lineWidth = Math.max(2, size * .018);
      for (const x of [-size * .2, size * .2]) {
        context.beginPath(); context.ellipse(x, eyeY, size * .19, size * .13, 0, 0, Math.PI * 2); context.fill(); context.stroke();
      }
      context.beginPath(); context.moveTo(-size * .02, eyeY); context.lineTo(size * .02, eyeY); context.stroke();
    }
    context.restore();
  }
  async function loadFaceTracker() {
    if (faceTracker) return faceTracker;
    if (!faceTrackerLoading) faceTrackerLoading = (async () => {
      if (!faceMeshScriptLoading) faceMeshScriptLoading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = './vendor/face-mesh/face_mesh.js';
        script.onload = resolve; script.onerror = () => reject(new Error('Face tracking could not load'));
        document.head.append(script);
      });
      try { await faceMeshScriptLoading; }
      catch (error) { faceMeshScriptLoading = null; throw error; }
      if (!filterSource) return null;
      const tracker = new window.FaceMesh({ locateFile: file => `./vendor/face-mesh/${file}` });
      tracker.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: .55, minTrackingConfidence: .55 });
      tracker.onResults(result => { if (faceTracker === tracker) { faceLandmarks = result.multiFaceLandmarks?.[0] || null; faceSeenAt = Date.now(); } });
      faceTracker = tracker;
      return tracker;
    })().finally(() => { faceTrackerLoading = null; });
    return faceTrackerLoading;
  }
  // Draw the camera onto a canvas so the filtered frames go over WebRTC too.
  // The original microphone track is reused; it is never saved or processed.
  async function prepareCallStream(video) {
    if (!video) return localStream;
    try {
      filterSource = document.createElement('video');
      filterSource.muted = true;
      filterSource.playsInline = true;
      filterSource.srcObject = localStream;
      await filterSource.play();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(filterSource.videoWidth || 640, 640);
      canvas.height = Math.round(canvas.width * (filterSource.videoHeight || 480) / (filterSource.videoWidth || 640));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context || !canvas.captureStream) throw new Error('Canvas video unavailable');
      const draw = () => {
        if (!filterSource) return;
        context.filter = FILTERS[activeFilter];
        if (filterSource.readyState >= 2) {
          context.drawImage(filterSource, 0, 0, canvas.width, canvas.height);
          drawFaceEffect(context, canvas.width, canvas.height);
          if (FACE_EFFECTS.has(activeFilter) && faceTracker && !faceBusy && Date.now() - lastFaceCheck > 120) {
            faceBusy = true; lastFaceCheck = Date.now();
            faceTracker.send({ image: filterSource }).catch(error => {
              console.warn('Face tracking:', error); faceLandmarks = null;
              const failedTracker = faceTracker; faceTracker = null;
              if (failedTracker) Promise.resolve(failedTracker.close()).catch(console.warn);
              activeFilter = 'natural';
              $('videoFilters').querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.filter === 'natural')));
              $('filterHint').textContent = 'Face tracking unavailable on this device.';
            })
              .finally(() => { faceBusy = false; });
          }
        }
        filterFrame = requestAnimationFrame(draw);
      };
      draw();
      const canvasStream = canvas.captureStream(20);
      outgoingStream = new MediaStream([...canvasStream.getVideoTracks(), ...localStream.getAudioTracks()]);
      $('videoFilters').classList.remove('hidden');
      $('filterHint').classList.remove('hidden');
      return outgoingStream;
    } catch (error) {
      console.warn('Video filters unavailable:', error);
      filterSource?.pause(); filterSource = null;
      $('videoFilters').classList.add('hidden');
      $('filterHint').classList.add('hidden');
      return localStream;
    }
  }
  $('videoFilters').addEventListener('click', async event => {
    const button = event.target.closest('[data-filter]');
    if (!button || !Object.hasOwn(FILTERS, button.dataset.filter)) return;
    activeFilter = button.dataset.filter;
    $('videoFilters').querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    if (FACE_EFFECTS.has(activeFilter) && !faceTracker) {
      $('filterHint').textContent = 'Loading face effect on this device…';
      try {
        await loadFaceTracker();
        if (filterSource) $('filterHint').textContent = 'Your friend sees this face effect too.';
      } catch (error) {
        console.warn('Face effect unavailable:', error);
        activeFilter = 'natural';
        $('videoFilters').querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.filter === 'natural')));
        $('filterHint').textContent = 'Face effects need an internet connection the first time.';
      }
    } else $('filterHint').textContent = 'Your friend sees this filter too.';
  });
  function wireCall(call) {
    mediaCall = call;
    const timeout = setTimeout(() => { if (mediaCall === call && !$('remoteVideo').srcObject) { toast('Call could not connect. Try a TURN relay in Connection settings.'); endCall(false); } }, 30000);
    call.on('stream', stream => { clearTimeout(timeout); $('remoteVideo').srcObject = stream; $('callStatus').textContent = 'Connected'; });
    call.on('close', () => { clearTimeout(timeout); endCall(false); });
    call.on('error', error => { clearTimeout(timeout); console.warn('Call:', error); toast('Call failed. Try a TURN relay in Connection settings.'); endCall(false); });
  }
  async function startCall(video) {
    if (!canSend()) return toast('Calls need a direct link. Tap Reconnect calls, then try again.');
    if (mediaCall || pendingCall) return;
    $('callPanel').classList.remove('hidden'); $('callStatus').textContent = 'Allow microphone' + (video ? ' and camera' : '') + ' access…';
    try { localStream = await openMedia(video); const stream = await prepareCallStream(video); $('localVideo').srcObject = stream; $('localVideo').hidden = !video; $('muteCall').classList.remove('hidden'); const token = uid(); const ready = new Promise((resolve, reject) => { callReady = { token, resolve }; setTimeout(() => reject(new Error('Call timed out')), 20000); }); await sendEncrypted({ type: 'call-offer', token }); await ready; callReady = null; if (!localStream || !canSend()) return; wireCall(peer.call(conn.peer, stream, { metadata: { token, video } })); $('callStatus').textContent = 'Calling…'; }
    catch (error) { console.warn('Start call:', error); toast(error.name === 'NotAllowedError' ? 'Allow camera and microphone access in Chrome.' : 'Call could not connect. Reconnect calls or set up TURN.'); endCall(true); }
  }
  function endCall(tellFriend = true) { if (tellFriend && canSend()) sendEncrypted({ type: 'call-end' }).catch(() => {}); const call = mediaCall || pendingCall; mediaCall = null; pendingCall = null; callToken = null; callReady = null; if (call) call.close(); if (filterFrame) cancelAnimationFrame(filterFrame); filterFrame = null; filterSource?.pause(); filterSource = null; const tracker = faceTracker; faceTracker = null; faceLandmarks = null; faceBusy = false; if (tracker) Promise.resolve(tracker.close()).catch(console.warn); outgoingStream?.getVideoTracks().forEach(track => track.stop()); outgoingStream = null; if (localStream) localStream.getTracks().forEach(track => track.stop()); localStream = null; $('localVideo').srcObject = null; $('remoteVideo').srcObject = null; $('videoFilters').classList.add('hidden'); $('filterHint').classList.add('hidden'); $('filterHint').textContent = 'Your friend sees this filter too.'; activeFilter = 'natural'; $('videoFilters').querySelectorAll('[data-filter]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.filter === 'natural'))); $('callPanel').classList.add('hidden'); $('acceptCall').classList.add('hidden'); $('muteCall').classList.add('hidden'); $('muteCall').textContent = 'Mute'; }
  $('voiceCall').addEventListener('click', () => startCall(false)); $('videoCall').addEventListener('click', () => startCall(true));
  $('reconnectCalls').addEventListener('click', () => {
    if (!key || !roomBase) return;
    endCall(false);
    clearTimeout(reconnectTimer); clearTimeout(signalRetryTimer);
    const old = peer; peer = null; conn = null; old?.destroy();
    setStatus('Connecting calls…'); initPeer();
    toast('Reconnecting direct link. Both people should keep SauMoon open.');
  });
  $('endCall').addEventListener('click', () => endCall(true));
  $('muteCall').addEventListener('click', () => { const track = localStream?.getAudioTracks()[0]; if (track) { track.enabled = !track.enabled; $('muteCall').textContent = track.enabled ? 'Mute' : 'Unmute'; } });
  $('acceptCall').addEventListener('click', async () => { const call = pendingCall; if (!call) return; $('acceptCall').classList.add('hidden'); try { localStream = await openMedia(callVideo); if (pendingCall !== call) { localStream.getTracks().forEach(track => track.stop()); localStream = null; return; } const stream = await prepareCallStream(callVideo); $('localVideo').srcObject = stream; $('localVideo').hidden = !callVideo; $('muteCall').classList.remove('hidden'); pendingCall = null; wireCall(call); call.answer(stream); $('callStatus').textContent = 'Connecting…'; } catch (_) { toast('Microphone or camera permission was denied.'); endCall(true); } });
  function setFile(file) { if (!file) return; if (file.size > MAX_FILE) return toast('Files must be 5 MB or smaller.'); selectedFile = file; el.fileName.textContent = `${file.name} (${Math.ceil(file.size / 1024)} KB)`; el.preview.classList.remove('hidden'); }
  function openChat() { el.connect.classList.add('hidden'); el.chat.classList.remove('hidden'); renderMessages(); }
  setInterval(() => { if (key) renderMessages().catch(console.warn); }, 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !key) return;
    renderMessages().catch(console.warn);
    if (!conn) scheduleReconnect();
    if (peer?.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch (error) { console.warn('Signaling reconnect:', error); } }
  });
  async function importChat(file) { try { const pass = el.pass.value || prompt('Enter the secret code used for this backup:'); if (!pass) return; await DuoDB.restoreBackup(JSON.parse(await file.text()), pass); await renderMessages(); toast('Chat restored.'); } catch { toast('Cannot restore backup. Check the file and secret code.'); } }

  let allowSeparate = false;
  async function join(separate) {
    allowSeparate = separate;
    el.connectBtn.disabled = $('freshChat').disabled = true;
    $('freshChat').hidden = true;
    try { if (await startConnection()) { openChat(); startCloudSync(); } }
    finally { allowSeparate = false; el.connectBtn.disabled = $('freshChat').disabled = false; }
  }
  el.connectBtn.addEventListener('click', () => join(false));
  $('freshChat').addEventListener('click', () => join(true));
  $('backButton').addEventListener('click', () => { el.chat.classList.add('hidden'); el.connect.classList.remove('hidden'); $('returnChat').hidden = false; });
  $('returnChat').addEventListener('click', () => openChat());
  $('signOut').addEventListener('click', async () => {
    ++cloudGeneration; clearTimeout(cloudRetryTimer);
    cloud?.close(); peer?.destroy(); clearTimeout(reconnectTimer); clearTimeout(signalRetryTimer);
    await DuoDB.forgetSession(); localStorage.removeItem(SESSION_DB);
    location.reload();
  });
  const dataMenu = $('dataMenu');
  $('moreButton').addEventListener('click', () => {
    const showing = dataMenu.classList.toggle('hidden') === false;
    dataMenu.open = showing;
    $('moreButton').setAttribute('aria-expanded', String(showing));
  });
  $('themeButton').addEventListener('click', () => { document.body.classList.toggle('dark'); $('themeButton').textContent = document.body.classList.contains('dark') ? '☀ Light mode' : '☾ Dark mode'; });
  el.composer.addEventListener('submit', async event => { event.preventDefault(); const text = el.input.value.trim(); if (!text && !selectedFile) return; if (text) { await sendText(text); el.input.value = ''; } if (selectedFile) { const file = selectedFile; selectedFile = null; el.preview.classList.add('hidden'); await queueFile(file); } });
  el.input.addEventListener('input', () => { el.input.style.height = 'auto'; el.input.style.height = `${Math.min(el.input.scrollHeight, 120)}px`; if (canSend() && Date.now() - lastTypingSent > 700) { lastTypingSent = Date.now(); sendEncrypted({ type: 'typing' }).catch(() => {}); } });
  $('attachButton').addEventListener('click', () => el.file.click()); el.file.addEventListener('change', () => setFile(el.file.files[0])); $('removeFile').addEventListener('click', () => { selectedFile = null; el.file.value = ''; el.preview.classList.add('hidden'); });
  $('exportButton').addEventListener('click', async () => { try { const backup = await DuoDB.exportBackup(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' })); a.download = 'saumoon-encrypted-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } catch { toast('Backup could not be created.'); } });
  $('importButton').addEventListener('click', () => $('importFile').click()); $('importFile').addEventListener('change', () => importChat($('importFile').files[0]));
  $('clearButton').addEventListener('click', async () => { if (confirm('Delete local chat history from this device? Cloud copies will sync back while cloud sync is enabled.')) { await DuoDB.clearMessages(); await renderMessages(); toast('Local chat cleared.'); } });
  $('enableNotifications').addEventListener('click', async () => {
    if (!('Notification' in window)) return toast('Notifications are not supported here.');
    const permission = await Notification.requestPermission();
    toast(permission === 'granted' ? 'Notifications enabled while SauMoon is open.' : 'Notifications were not enabled.');
  });
  $('deleteAccount').addEventListener('click', async () => {
    if (!cloud) return toast('Connect to encrypted cloud sync first.');
    if (!confirm('Permanently delete this Firebase account, the shared cloud chat for BOTH people, and all chat history on this device? This cannot be undone.')) return;
    const button = $('deleteAccount'); button.disabled = true;
    try {
      await cloud.deleteAccountAndRoom();
      cloud.close(); cloud = null;
      await DuoDB.clearAllData();
      peer?.destroy();
      location.reload();
    } catch (error) {
      console.warn('Account deletion:', error);
      toast('Deletion could not finish. Check internet and retry, or use Delete data for help.');
      button.disabled = false;
    }
  });
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && canSend()) { for (const m of (await DuoDB.getMessages()).filter(m => !m.mine && m.state === 'delivered')) await sendEncrypted({ type: 'receipt', id: m.id, state: 'read' }); } });
  (async () => {
    const savedDb = localStorage.getItem(SESSION_DB);
    if (savedDb && window.Peer) {
      try {
        DuoDB = createChatStore(savedDb);
        const saved = await DuoDB.restoreSession();
        if (saved) {
          activeDbName = savedDb;
          roomBase = saved.roomBase; key = saved.networkKey;
          preferredSlot = saved.own < saved.friend ? 0 : 1;
          $('ownNumber').value = saved.own || '';
          $('friendNumber').value = saved.friend || '';
          openChat(); setStatus('Connecting…'); initPeer(); startCloudSync();
          return;
        }
      } catch (error) { console.warn('Restore session:', error); }
      localStorage.removeItem(SESSION_DB);
      DuoDB = createChatStore('duochat-local');
    }
    $('ownNumber').value = await DuoDB.getMeta('ownNumber') || '';
    $('friendNumber').value = await DuoDB.getMeta('friendNumber') || '';
    await renderMessages();
  })();
})();
