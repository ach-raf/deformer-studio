export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      console.info('[deformer-studio] Copied text to clipboard.', { length: text.length });
      return true;
    }
  } catch (error) {
    console.warn('[deformer-studio] navigator.clipboard failed; trying the legacy copy path.', error);
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) console.warn('[deformer-studio] Legacy copy command returned false.');
    return ok;
  } catch (error) {
    console.error('[deformer-studio] Clipboard copy failed.', error);
    return false;
  }
}
