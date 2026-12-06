import { Input, useDebouncedValue } from '@aos/ui';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';

/**
 * A search field that keeps its own text, so a keystroke re-renders only the
 * field and not the list under it. The list hears the text once the person
 * pauses. The text stays in memory: it is never put in the address.
 */
export function SearchBox({
  label,
  placeholder,
  onSettle,
}: {
  label: string;
  placeholder: string;
  onSettle: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const settled = useDebouncedValue(text.trim());
  useEffect(() => onSettle(settled), [settled, onSettle]);
  return (
    <Input
      type="search"
      aria-label={label}
      placeholder={placeholder}
      autoComplete="off"
      leading={<Search aria-hidden="true" />}
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}
