import { type PackCode } from '@/lib/packs';

/**
 * Guides and blog posts as typed content. An article ships only when its facts exist in
 * research/ or a country pack. Rule and figure blocks render straight from the pack, with
 * their sources, so a pack update changes the page.
 */

export type ArticleBlock =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'rule'; pack: PackCode; code: string }
  | { type: 'figure'; pack: PackCode; code: string }
  | { type: 'note'; text: string };

export interface Article {
  slug: string;
  kind: 'guide' | 'blog';
  title: string;
  description: string;
  /** Who the article is for (marketing/04-seo-and-content.md). */
  audience: string;
  publishedOn: string;
  /** The pack the facts come from; its review date is shown. */
  pack: PackCode;
  body: ArticleBlock[];
}

export const ARTICLES: Article[] = [
  {
    slug: 'australia-student-visa-changes-october-2026',
    kind: 'guide',
    title: 'Australia’s student visa changes of 2 October 2026',
    description:
      'Where a current student must apply from, who can include family members, and which applications the old rules still cover.',
    audience: 'Counsellors and documentation officers',
    publishedOn: '2026-12-06',
    pack: 'au',
    body: [
      {
        type: 'p',
        text: 'From 2 October 2026, a current student visa holder applying for another student visa must generally apply from outside Australia, and family members can be included only in listed exceptions. Applications made before that date are decided under the old rules. Each rule is set out below as our sources report it, with those sources.',
      },
      {
        type: 'note',
        text: 'The Department of Home Affairs factsheet on these changes could not be read when this guide was written. The rules below come from two Australian law firms’ summaries. Check the official site before acting on them.',
      },
      { type: 'h2', text: 'Where to apply from' },
      { type: 'rule', pack: 'au', code: 'au.apply.location' },
      { type: 'rule', pack: 'au', code: 'au.apply.onshore_exemptions' },
      { type: 'h2', text: 'Family members' },
      { type: 'rule', pack: 'au', code: 'au.family.include' },
      { type: 'rule', pack: 'au', code: 'au.family.subsequent' },
      { type: 'h2', text: 'Applications already made' },
      { type: 'rule', pack: 'au', code: 'au.apply.transition' },
      { type: 'h2', text: 'What this means in the office' },
      {
        type: 'list',
        items: [
          'Whether an exemption applies to a student is a judgement for a person, and in Australia for a registered migration agent. A checklist can list the exemptions; it cannot decide them.',
          'Do not tell a student that a partner can follow later. Family apply at the same time and place, or not at all.',
          'Record the lodgement date on each file, because it decides which rules apply.',
        ],
      },
    ],
  },
  {
    slug: 'onshore-transfer-commission-ban',
    kind: 'guide',
    title: 'The onshore transfer commission ban, for agents outside Australia',
    description:
      'Australian providers may no longer pay commission for recruiting a student already studying in Australia. What the rule says and what is still unknown.',
    audience: 'Owners and finance staff',
    publishedOn: '2026-12-06',
    pack: 'au',
    body: [
      {
        type: 'p',
        text: 'Under National Code Standard 4.7, registered on 20 January 2026, an Australian provider may not pay an education agent commission for recruiting a student who is already studying in Australia. The ban covers students whose acceptance came after the date below.',
      },
      { type: 'figure', pack: 'au', code: 'au.commission.onshore_transfer_ban_from' },
      {
        type: 'p',
        text: 'Three exceptions exist under Standard 4.8. We have not yet read their wording, so they are not listed here. Ask the provider, or read the Department of Education page linked in the sources.',
      },
      { type: 'h2', text: 'Why it matters to an office in Nepal' },
      {
        type: 'list',
        items: [
          'A student who moves between Australian providers after arriving can no longer earn you commission from the new provider, unless an exception applies.',
          'Sending a claim the provider cannot pay costs time and goodwill. Check where the student was studying before the new acceptance.',
          'Providers now report on the agents they use. Clean records of each student’s history help when they ask.',
        ],
      },
      {
        type: 'p',
        text: 'In Admissions OS, a commission line for a student who transferred onshore after the cut-off is marked as not payable, with the rule shown, so the claim is never sent by mistake. Commission tracking is planned for a later release.',
      },
    ],
  },
];

/** @returns the articles of one kind, newest first */
export function articlesOfKind(kind: Article['kind']): Article[] {
  return ARTICLES.filter((article) => article.kind === kind).sort((a, b) =>
    b.publishedOn.localeCompare(a.publishedOn),
  );
}

/** @returns the article, or undefined for an unknown slug or the wrong kind */
export function articleBySlug(kind: Article['kind'], slug: string): Article | undefined {
  return ARTICLES.find((article) => article.kind === kind && article.slug === slug);
}
