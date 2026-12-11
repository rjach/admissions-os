/** What shipped, newest first. Entries describe work that exists in the repository. */

export interface ChangelogEntry {
  date: string;
  title: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-06',
    title: 'This website',
    items: [
      'Pages for the product, pricing, security and the 2083 regulations.',
      'Five free tools that run in your browser and send nothing to us.',
      'Two guides built from official sources, each with its source and the date we checked it.',
    ],
  },
  {
    date: '2026-12-06',
    title: 'Security and records',
    items: [
      'Staff sign in with a password and a one-time code.',
      'Each consultancy’s data is kept apart. One office can never see another’s students.',
      'Every change is written to a log of who did what, and when.',
      'Every upload is checked before anyone can open it: file type, size, page count and a virus scan.',
      'Nepal and Australia rules, each figure with its source and the date we checked it.',
      'Error reports that carry no student details.',
      'Our own staff manage accounts without being able to open student files.',
    ],
  },
];
