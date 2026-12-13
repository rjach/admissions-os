import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type SubmitEvent } from 'react';
import { describe, expect, it } from 'vitest';
import { Input } from '../components/input';
import { useLiveErrors } from './use-live-errors';

interface NameErrors {
  name?: string;
}

function NameForm({ serverRefusal }: { serverRefusal?: string }) {
  const [name, setName] = useState('');
  const [errors, setErrors] = useLiveErrors<NameErrors>(
    {},
    () => (name.trim() ? {} : { name: 'Enter a name' }),
    [name],
  );
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: NameErrors = name.trim() ? {} : { name: 'Enter a name' };
    if (!next.name && serverRefusal) {
      setErrors({ name: serverRefusal });
      return;
    }
    setErrors(next);
  }
  return (
    <form onSubmit={submit}>
      <label>
        Name
        <Input placeholder="Asha" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {errors.name ? <p role="alert">{errors.name}</p> : null}
      <button type="submit">Save</button>
    </form>
  );
}

const nameBox = () => screen.getByRole('textbox', { name: 'Name' });

describe('useLiveErrors', () => {
  it('shows nothing before the first submit', () => {
    render(<NameForm />);
    fireEvent.change(nameBox(), { target: { value: 'a' } });
    fireEvent.change(nameBox(), { target: { value: '' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('removes the message the moment the field is fixed, and brings it back if emptied', () => {
    render(<NameForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name');
    fireEvent.change(nameBox(), { target: { value: 'Synthetic Student' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(nameBox(), { target: { value: '' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name');
  });

  it('keeps a message the checks cannot repeat until the person edits the form', () => {
    render(<NameForm serverRefusal="This name is taken" />);
    fireEvent.change(nameBox(), { target: { value: 'Synthetic Student' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('This name is taken');
    fireEvent.change(nameBox(), { target: { value: 'Synthetic Student B' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
