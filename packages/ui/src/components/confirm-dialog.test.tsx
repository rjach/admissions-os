import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';

function renderDialog(props: { pending?: boolean } = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title="Sign out?"
      description="You will leave Synthetic Consultancy on this device."
      confirmLabel="Sign out"
      pendingLabel="Signing out"
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onConfirm, onOpenChange };
}

describe('ConfirmDialog', () => {
  it('puts focus on the safe choice first', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('runs the action only when it is confirmed', () => {
    const { onConfirm } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('cannot be dismissed while the action runs', () => {
    const { onOpenChange } = renderDialog({ pending: true });
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Signing out' })).toBeDisabled();
  });
});

/**
 * A row whose action button is replaced once the change lands, as a list does
 * after its query is read again: `later` lands it after the dialog has closed.
 */
function SwappingRow({ later = false }: { later?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <section aria-labelledby="row-heading">
      <h2 id="row-heading">Synthetic request</h2>
      {done ? (
        <button key="end" type="button">
          End access
        </button>
      ) : (
        <button key="approve" type="button" onClick={() => setAsking(true)}>
          Approve
        </button>
      )}
      {asking ? (
        <ConfirmDialog
          open
          onOpenChange={setAsking}
          title="Approve?"
          description="Synthetic."
          confirmLabel="Approve now"
          onConfirm={() => {
            setAsking(false);
            if (later) setTimeout(() => setDone(true), 20);
            else setDone(true);
          }}
        />
      ) : null}
    </section>
  );
}

function WithdrawnRow() {
  const [asking, setAsking] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  return (
    <section aria-labelledby="list-heading">
      <h2 id="list-heading">Requests</h2>
      <div>
        {withdrawn ? (
          <p>Withdrawn</p>
        ) : (
          <button type="button" onClick={() => setAsking(true)}>
            Withdraw
          </button>
        )}
      </div>
      {asking ? (
        <ConfirmDialog
          open
          onOpenChange={setAsking}
          title="Withdraw?"
          description="Synthetic."
          confirmLabel="Withdraw now"
          onConfirm={() => {
            setAsking(false);
            setWithdrawn(true);
          }}
        />
      ) : null}
    </section>
  );
}

/** A section whose only button is disabled once its action is asked for, as an export is. */
function DisablingSection({ later = false }: { later?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [requested, setRequested] = useState(false);
  return (
    <section aria-labelledby="export-heading">
      <h2 id="export-heading">Export everything</h2>
      <button type="button" disabled={requested} onClick={() => setAsking(true)}>
        Request an export
      </button>
      {asking ? (
        <ConfirmDialog
          open
          onOpenChange={setAsking}
          title="Request?"
          description="Synthetic."
          confirmLabel="Request now"
          onConfirm={() => {
            setAsking(false);
            if (later) setTimeout(() => setRequested(true), 20);
            else setRequested(true);
          }}
        />
      ) : null}
    </section>
  );
}

/** A keyboard press focuses the button first; `fireEvent.click` alone would not. */
function pressWithKeyboardFocus(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

describe('ConfirmDialog focus after the action', () => {
  it('returns focus to the button that replaced the one that opened it', async () => {
    render(<SwappingRow />);
    pressWithKeyboardFocus(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve now' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'End access' })).toHaveFocus());
  });

  it('returns focus to the button that opened it when the person cancels', async () => {
    render(<SwappingRow />);
    pressWithKeyboardFocus(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toHaveFocus());
  });

  it('follows the opener when it is replaced after the dialog has closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<SwappingRow later />);
    pressWithKeyboardFocus(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve now' }));
    await act(() => vi.advanceTimersByTimeAsync(50));
    await waitFor(() => expect(screen.getByRole('button', { name: 'End access' })).toHaveFocus());
    vi.useRealTimers();
  });

  it('moves focus to the section heading when nothing in it can take focus', async () => {
    render(<WithdrawnRow />);
    pressWithKeyboardFocus(screen.getByRole('button', { name: 'Withdraw' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw now' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Requests' })).toHaveFocus());
  });

  it.each([
    ['as the dialog closes', false],
    ['after the dialog has closed', true],
  ])('moves focus to the section heading when the opener is disabled %s', async (_case, later) => {
    render(<DisablingSection later={later} />);
    pressWithKeyboardFocus(screen.getByRole('button', { name: 'Request an export' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Request now' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Export everything' })).toHaveFocus(),
    );
  });
});
