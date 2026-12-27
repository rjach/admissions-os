import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { preferencesStore } from '../preferences/store';
import { InstallPrompt, type InstallPromptText } from './install-prompt';
import { installEvents, installWay, type Device } from './installable';

const TEXT: InstallPromptText = {
  title: 'Add the app to your home screen',
  description: 'It opens full screen, like an app.',
  shareSteps: 'Tap Share, then Add to Home Screen.',
  install: 'Add to home screen',
  installing: 'Adding',
  notNow: 'Not now',
};

const ANDROID: Device = { phone: true, standalone: false, iphone: false };
const IPHONE: Device = { phone: true, standalone: false, iphone: true };

/** What Chrome sends: the page keeps it and calls prompt() later. */
function sendInstallEvent(outcome: 'accepted' | 'dismissed') {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

const card = () => screen.queryByRole('region', { name: TEXT.title });

afterEach(() => {
  installEvents().take();
  preferencesStore().set({ installPromptDismissals: 0 });
});

describe('installWay', () => {
  it.each<[string, Device, boolean, 0 | 1 | 2 | 3, ReturnType<typeof installWay>]>([
    ['an Android phone with the install event', ANDROID, true, 0, 'prompt'],
    ['an Android phone without it', ANDROID, false, 0, null],
    ['an iPhone', IPHONE, false, 0, 'share-menu'],
    ['a desk computer', { ...ANDROID, phone: false }, true, 0, null],
    ['an app opened from the home screen', { ...IPHONE, standalone: true }, false, 0, null],
    ['a phone that closed the card twice', ANDROID, true, 2, 'prompt'],
    ['a phone that closed the card three times', ANDROID, true, 3, null],
  ])('on %s', (_case, device, promptReady, dismissals, expected) => {
    expect(installWay(device, promptReady, dismissals)).toBe(expected);
  });
});

describe('InstallPrompt', () => {
  it('waits before it shows, so the page comes first', () => {
    vi.useFakeTimers();
    sendInstallEvent('accepted');
    render(<InstallPrompt text={TEXT} device={ANDROID} delayMs={3000} />);
    expect(card()).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(card()).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('opens the browser’s own install dialog on Android and does not ask again once added', async () => {
    const event = sendInstallEvent('accepted');
    render(<InstallPrompt text={TEXT} device={ANDROID} delayMs={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to home screen' }));
    await waitFor(() => expect(card()).not.toBeInTheDocument());
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(preferencesStore().get().installPromptDismissals).toBe(3);
  });

  it('counts a "Not now" and stops asking after the third', () => {
    preferencesStore().set({ installPromptDismissals: 2 });
    sendInstallEvent('accepted');
    render(<InstallPrompt text={TEXT} device={ANDROID} delayMs={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(card()).not.toBeInTheDocument();
    expect(preferencesStore().get().installPromptDismissals).toBe(3);
  });

  it('tells an iPhone where to find it in Share, with no install button', () => {
    render(<InstallPrompt text={TEXT} device={IPHONE} delayMs={0} />);
    expect(card()).toHaveTextContent(TEXT.shareSteps);
    expect(screen.queryByRole('button', { name: 'Add to home screen' })).not.toBeInTheDocument();
  });

  it('shows nothing on a desk computer', () => {
    sendInstallEvent('accepted');
    render(<InstallPrompt text={TEXT} device={{ ...ANDROID, phone: false }} delayMs={0} />);
    expect(card()).not.toBeInTheDocument();
  });
});
