'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';

type Tone = 'ok' | 'warn' | 'plain';

interface RoleRow {
  title: string;
  detail: string;
  tag: string;
  tone: Tone;
}

interface Role {
  name: string;
  text: string;
  screen: string;
  rows: RoleRow[];
}

/** Copy from marketing/06-landing-page.md, section 5. The rows are invented examples. */
const ROLES: Role[] = [
  {
    name: 'Owner',
    text: 'Compliance, file quality and money on one screen.',
    screen: 'Office overview',
    rows: [
      {
        title: 'Compliance',
        detail: 'Agreements, receipts and staff records',
        tag: '2 to fix',
        tone: 'warn',
      },
      {
        title: 'File quality',
        detail: 'Files in review, and findings still open',
        tag: '3 open',
        tone: 'warn',
      },
      {
        title: 'Money',
        detail: 'Fees received and receipts issued',
        tag: 'Up to date',
        tone: 'ok',
      },
    ],
  },
  {
    name: 'Counsellor',
    text: 'WhatsApp, students and reminders together. No retyping for each university.',
    screen: 'My day',
    rows: [
      {
        title: 'WhatsApp inbox',
        detail: 'Chats from the office number',
        tag: '4 unread',
        tone: 'plain',
      },
      {
        title: 'My students',
        detail: 'Each with their stage and next step',
        tag: '12 active',
        tone: 'plain',
      },
      {
        title: 'Reminders',
        detail: 'Follow-ups and deadlines',
        tag: '3 due today',
        tone: 'warn',
      },
    ],
  },
  {
    name: 'Documentation officer',
    text: 'Checklists built for each student, and the mismatches found for you.',
    screen: 'Review queue',
    rows: [
      {
        title: 'Checklist for ST-0142',
        detail: 'Built from the country rules',
        tag: '7 of 8',
        tone: 'plain',
      },
      {
        title: 'Findings',
        detail: 'What differs, and between which documents',
        tag: '3 open',
        tone: 'warn',
      },
      {
        title: 'Academic transcripts',
        detail: 'Read and compared',
        tag: 'Checked',
        tone: 'ok',
      },
    ],
  },
  {
    name: 'Finance',
    text: 'Receipts, VAT invoices and commission claims.',
    screen: 'Fees and receipts',
    rows: [
      {
        title: 'Receipt R-0142',
        detail: 'Issued when the payment was recorded',
        tag: 'Issued',
        tone: 'ok',
      },
      {
        title: 'VAT invoices',
        detail: 'Waiting to be issued',
        tag: '2 to issue',
        tone: 'warn',
      },
      {
        title: 'Commission claims',
        detail: 'One line for each enrolled student',
        tag: 'Later release',
        tone: 'plain',
      },
    ],
  },
  {
    name: 'Student',
    text: 'A simple page on the phone: what to bring, what is missing, where things stand.',
    screen: 'Student portal',
    rows: [
      {
        title: 'What to bring',
        detail: 'The list for their course and country',
        tag: '8 documents',
        tone: 'plain',
      },
      {
        title: 'What is missing',
        detail: 'English translation of deed',
        tag: '1 to upload',
        tone: 'warn',
      },
      {
        title: 'Where things stand',
        detail: 'Updated by the office as the file moves',
        tag: 'Documents',
        tone: 'plain',
      },
    ],
  },
];

const TONE_CLASS: Record<Tone, string> = {
  ok: 'chip chip-ok',
  warn: 'chip chip-warn',
  plain: 'chip',
};

const NEXT_KEYS = ['ArrowDown', 'ArrowRight'];
const PREVIOUS_KEYS = ['ArrowUp', 'ArrowLeft'];

/** A folder with one tab per person in the office; the page inside shows their part. */
export function RoleTabs() {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const role = ROLES[selected] ?? ROLES[0];
  if (!role) return null;

  function onKeyDown(event: KeyboardEvent) {
    const step = NEXT_KEYS.includes(event.key) ? 1 : PREVIOUS_KEYS.includes(event.key) ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (selected + step + ROLES.length) % ROLES.length;
    setSelected(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="team-folder">
      <div className="folder-tabs" role="tablist" aria-label="Roles" onKeyDown={onKeyDown}>
        {ROLES.map((entry, index) => (
          <button
            key={entry.name}
            ref={(element) => {
              tabs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === selected}
            aria-controls={`${id}-panel`}
            tabIndex={index === selected ? 0 : -1}
            className="folder-tab"
            onClick={() => setSelected(index)}
          >
            {entry.name}
          </button>
        ))}
      </div>
      <div
        className="folder-body"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${selected}`}
      >
        {/* The key restarts the entrance animation when the role changes. */}
        <div key={role.name} className="folder-page">
          <div className="folder-page-copy">
            <p className="hand folder-page-hand">what the {role.name.toLowerCase()} sees</p>
            <p className="folder-page-text">{role.text}</p>
          </div>
          <div className="role-sheet" aria-hidden="true">
            <div className="role-sheet-head">
              <span className="role-sheet-title">{role.screen}</span>
            </div>
            <ul className="role-rows">
              {role.rows.map((row) => (
                <li key={row.title}>
                  <span className="role-row-main">
                    <b>{row.title}</b>
                    <span>{row.detail}</span>
                  </span>
                  <span className={TONE_CLASS[row.tone]}>{row.tag}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
