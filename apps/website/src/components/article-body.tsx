import { type ArticleBlock } from '@/content/articles';
import { packFigure, packRule } from '@/lib/packs';
import { FigureFact, RuleFact } from './pack-facts';
import { Notice } from './ui';

/** Renders an article's typed blocks. Rule and figure blocks come straight from the pack. */
export function ArticleBody({ blocks }: { blocks: ArticleBlock[] }) {
  return (
    <div className="prose">
      {blocks.map((block, index) => {
        const key = `${block.type}-${String(index)}`;
        switch (block.type) {
          case 'p':
            return <p key={key}>{block.text}</p>;
          case 'h2':
            return <h2 key={key}>{block.text}</h2>;
          case 'list':
            return (
              <ul key={key}>
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            );
          case 'note':
            return (
              <Notice key={key} title="Note">
                <p>{block.text}</p>
              </Notice>
            );
          case 'rule':
            return <RuleFact key={key} rule={packRule(block.pack, block.code)} />;
          case 'figure':
            return <FigureFact key={key} figure={packFigure(block.pack, block.code)} />;
        }
      })}
    </div>
  );
}
