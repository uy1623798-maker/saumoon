// Chrome provides an install prompt when its installability requirements are met.
let installPrompt;
const installButton = document.getElementById('installButton');
const installHelp = document.getElementById('installHelp');
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
installButton.addEventListener('click', async () => {
  if (!installPrompt) { installHelp.classList.remove('hidden'); return; }
  const prompt = installPrompt;
  installPrompt = null;
  await prompt.prompt();
  await prompt.userChoice;
});
window.addEventListener('appinstalled', () => { installButton.hidden = true; installHelp.classList.add('hidden'); });
if (window.matchMedia('(display-mode: standalone)').matches) installButton.hidden = true;

// Ask the service worker to check for a fresh app shell. It claims open tabs as
// soon as the new files are cached; reloading then picks up the new version.
const updateButtons = document.querySelectorAll('[data-update-app]');
function updateError(message) {
  const chatOpen = !document.getElementById('chatScreen').classList.contains('hidden');
  const target = document.getElementById(chatOpen ? 'toast' : 'connectError');
  target.textContent = message;
  if (chatOpen) { target.classList.add('show'); setTimeout(() => target.classList.remove('show'), 4000); }
}
updateButtons.forEach(button => button.addEventListener('click', async () => {
  updateButtons.forEach(item => { item.disabled = true; item.dataset.oldText = item.textContent; item.textContent = 'Updating…'; });
  try {
    if (!navigator.onLine) throw new Error('Connect to the internet, then tap Update app again.');
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('./');
      if (registration) {
        let reloading = false;
        const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
        navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
        await registration.update();
        if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        // A normal reload also refreshes HTML and scripts if no new worker exists.
        setTimeout(reload, 1500);
        return;
      }
    }
    location.reload();
  } catch (error) {
    updateError(error.message || 'Could not check for an update. Try again.');
    updateButtons.forEach(item => { item.disabled = false; item.textContent = item.dataset.oldText; });
  }
}));
