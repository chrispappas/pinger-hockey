// On-screen error readout for anywhere but the live site (dev server, Cloudflare previews), so a
// problem on a phone with no devtools shows its cause: uncaught errors, rejected promises and the
// WebGL context being lost (the GPU reset; three.js restores it if the browser allows).
export function initDebug() {
  if (location.hostname === 'pingerhockey.app') return;
  let box: HTMLDivElement | null = null;
  const show = (msg: string) => {
    if (!box) {
      box = document.createElement('div');
      box.style.cssText =
        'position:fixed;left:8px;right:8px;top:70px;z-index:999;max-height:40vh;overflow:auto;' +
        'background:#b00d;color:#fff;font:12px/1.35 ui-monospace,monospace;padding:8px 10px;' +
        'border-radius:8px;white-space:pre-wrap;pointer-events:auto';
      box.onclick = () => {
        box?.remove();
        box = null;
      };
      document.body.appendChild(box);
    }
    box.textContent = `${new Date().toLocaleTimeString()} ${msg}\n` + box.textContent;
  };
  addEventListener('error', (e) =>
    show(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}\n${e.error?.stack ?? ''}`),
  );
  addEventListener('unhandledrejection', (e) => show(`Unhandled: ${String(e.reason)}`));
  document.addEventListener('webglcontextlost', () => show('WebGL context LOST (GPU reset)'), true);
  document.addEventListener('webglcontextrestored', () => show('WebGL context restored'), true);
}
