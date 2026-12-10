(() => {
  const status = document.getElementById('offline-status');
  const update = () => {
    status.hidden = navigator.onLine;
    status.textContent = navigator.onLine ? '' : 'Sin conexión · modo local';
  };
  addEventListener('online', update);
  addEventListener('offline', update);
  update();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
      status.hidden = false;
      status.textContent = 'El navegador no pudo preparar el modo sin conexión.';
    });
  }
})();
