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
      'Two guides built from our country packs, with sources and review dates.',
    ],
  },
  {
    date: '2026-12-06',
    title: 'The foundation',
    items: [
      'Staff sign-in with mandatory two-factor authentication.',
      'Separation of each consultancy’s data on every database call, proved by tests against a real database.',
      'An audit log written in the same step as each change.',
      'Upload checks: real file type, size, page count and a malware scan before any file is used.',
      'Country packs for Nepal and Australia as data, each figure with its source, date and confidence.',
      'Error reporting that sends no personal data.',
      'Our own back office, which manages accounts and cannot open student data.',
    ],
  },
];
