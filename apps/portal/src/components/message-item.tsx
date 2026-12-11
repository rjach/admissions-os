import type { PortalMessage } from '@aos/shared';
import { cn } from '@aos/ui';
import { t } from '@/i18n/t';
import { formatDateTime } from '@/lib/format';

/** One message. Plain text, never markup; line breaks kept as written. */
export function MessageItem({ message }: { message: PortalMessage }) {
  const fromStudent = message.direction === 'from_student';
  const author = fromStudent ? t('help.you') : (message.authorName ?? t('help.consultancy'));
  return (
    <li className={cn('flex', fromStudent ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'grid max-w-[85%] gap-1 rounded-lg px-3 py-2',
          fromStudent ? 'bg-primary-soft' : 'bg-card shadow-raised',
        )}
      >
        <p className="text-muted-foreground text-xs">
          <span className="text-foreground font-medium">{author}</span>
          {' · '}
          <time dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
        </p>
        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
      </div>
    </li>
  );
}
