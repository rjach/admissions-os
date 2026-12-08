/*
  Meta's connect dialog opens in a popup, without Meta's JavaScript SDK (no
  third-party script on the staff app; release-1 plan, area 9). The popup is
  opened blank on the click itself, before the API answers, because browsers
  block a window opened later from an async callback.
*/

const POPUP_NAME = 'aos-whatsapp-connect';
const POPUP_FEATURES = 'popup,width=640,height=760';

/**
 * Opens an empty popup on the person's click. The new window cannot reach
 * back to this one: Meta's page must not be able to navigate the staff app.
 *
 * @returns The popup, or null when the browser blocked it
 */
export function openConnectPopup(): Window | null {
  const popup = window.open('', POPUP_NAME, POPUP_FEATURES);
  if (popup) popup.opener = null;
  return popup;
}

/**
 * Whether an address from the API is one to send the person to: Meta's dialog
 * over HTTPS, or this app's own callback (the development gateway).
 */
export function isConnectDialogUrl(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' || url.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Sends the popup to Meta's dialog. When the popup was blocked, this window
 * goes there instead; the callback page works in either.
 *
 * @returns false when the address is not one to follow
 */
export function goToConnectDialog(popup: Window | null, dialogUrl: string): boolean {
  if (!isConnectDialogUrl(dialogUrl)) {
    popup?.close();
    return false;
  }
  if (popup && !popup.closed) {
    popup.location.href = dialogUrl;
    return true;
  }
  window.location.assign(dialogUrl);
  return true;
}
