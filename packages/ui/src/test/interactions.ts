import { fireEvent, screen } from '@testing-library/react';

/**
 * How a person uses the custom controls, for screen tests. Each helper drives
 * the control the way a pointer or keyboard would and finds options by their
 * visible name, so a test reads as what the person does.
 */

/** Opens a Select by its trigger and chooses the option with this name. */
export async function chooseOption(
  trigger: HTMLElement,
  optionName: string | RegExp,
): Promise<void> {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: optionName }));
}

/**
 * Opens a Combobox, optionally types into its search box, and picks the option
 * with this name.
 */
export async function pickFromCombobox(
  trigger: HTMLElement,
  optionName: string | RegExp,
  search?: string,
): Promise<void> {
  fireEvent.click(trigger);
  if (search !== undefined) {
    const searchBox = (await screen.findAllByRole('combobox')).find(
      (element) => element instanceof HTMLInputElement,
    );
    if (!searchBox) throw new Error('The combobox opened without a search box');
    fireEvent.change(searchBox, { target: { value: search } });
  }
  fireEvent.click(await screen.findByRole('option', { name: optionName }));
}

/** Opens a dropdown menu from its trigger button. Radix opens menus on pointer down. */
export function openMenu(trigger: HTMLElement): void {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
}

/** Chooses one option of a segmented control by its label. */
export function chooseSegment(name: string | RegExp): void {
  fireEvent.click(screen.getByRole('radio', { name }));
}

/** Opens a DatePicker and chooses one of its presets, such as "In 30 days". */
export async function chooseDatePreset(trigger: HTMLElement, presetName: string): Promise<void> {
  fireEvent.click(trigger);
  // A preset's accessible name also carries the date it stands for, so match its start.
  fireEvent.click(
    await screen.findByRole('button', { name: (name) => name.startsWith(presetName) }),
  );
}
