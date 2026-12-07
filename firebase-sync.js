// Optional encrypted text-message sync. The secret code and plaintext never go to Firebase.
export async function connectCloud(config, roomId, key, cryptoHelper, onMessage, onStatus, onDisconnect = () => {}) {
  const base = 'https://www.gstatic.com/firebasejs/13.4.0/';
  const [{ initializeApp, getApps }, { getAuth, signInAnonymously, deleteUser }, firestore] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')
  ]);
  const { getFirestore, doc, collection, runTransaction, onSnapshot, setDoc, getDoc, getDocs, deleteDoc } = firestore;
  const app = getApps()[0] || initializeApp(config);
  const auth = getAuth(app);
  const user = auth.currentUser || (await signInAnonymously(auth)).user;
  const db = getFirestore(app);
  const room = doc(db, 'rooms', roomId);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(room);
    if (!snapshot.exists()) transaction.set(room, { members: [user.uid] });
    else {
      const members = snapshot.data().members;
      if (!Array.isArray(members) || !members.includes(user.uid) && members.length >= 2)
        throw new Error('This cloud room already has two devices.');
      if (!members.includes(user.uid)) transaction.update(room, { members: [...members, user.uid] });
    }
  });
  const messages = collection(room, 'messages');
  const lifetime = 24 * 60 * 60 * 1000;
  const remoteRecords = new Map();
  const deleting = new Set();
  async function deleteExpired() {
    for (const [id, time] of remoteRecords) {
      if (time > Date.now() - lifetime || deleting.has(id)) continue;
      deleting.add(id);
      try { await deleteDoc(doc(messages, id)); remoteRecords.delete(id); }
      catch (error) { onStatus(`Cloud cleanup pending: ${error.code || error.message}`); }
      finally { deleting.delete(id); }
    }
  }
  const unsubscribe = onSnapshot(messages, snapshot => {
    for (const change of snapshot.docChanges()) {
      if (change.type === 'removed') { remoteRecords.delete(change.doc.id); continue; }
      const record = change.doc.data();
      remoteRecords.set(change.doc.id, record.time);
      if (change.type !== 'added' || !Number.isFinite(record.time) || record.time <= Date.now() - lifetime) continue;
      if (record.from === user.uid) continue;
      cryptoHelper.decrypt(key, record).then(payload => {
        if (payload?.id !== change.doc.id || payload.time !== record.time) throw new Error('Message metadata mismatch');
        return onMessage(payload, change.doc.id);
      })
        .catch(() => onStatus('Cloud message could not be decrypted.'));
    }
    deleteExpired();
    onStatus('Encrypted cloud sync on');
  }, error => { onStatus(`Cloud sync interrupted: ${error.code || error.message}`); onDisconnect(error); });
  const cleanupTimer = setInterval(deleteExpired, 60 * 1000);
  return {
    uid: user.uid,
    upload: async message => {
      if (message.file || typeof message.text !== 'string' || message.time <= Date.now() - lifetime) return;
      const target = doc(messages, message.id);
      if ((await getDoc(target)).exists()) return;
      const encrypted = await cryptoHelper.encrypt(key, { id: message.id, text: message.text, time: message.time });
      await setDoc(target, { from: user.uid, ...encrypted, time: message.time });
    },
    // This deletes the shared cloud conversation for both people, then this browser's
    // anonymous Firebase identity. Do not clear local data if any cloud step fails.
    deleteAccountAndRoom: async () => {
      if ((await getDoc(room)).exists()) {
        for (;;) {
          const snapshot = await getDocs(messages);
          if (snapshot.empty) break;
          for (const message of snapshot.docs) await deleteDoc(message.ref);
        }
        await deleteDoc(room);
      }
      await deleteUser(user);
    },
    close: () => { clearInterval(cleanupTimer); unsubscribe(); }
  };
}
