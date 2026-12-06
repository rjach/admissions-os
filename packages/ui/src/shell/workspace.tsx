import { Check, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Spinner } from '../components/button';
import { Avatar } from '../components/display';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../components/overlays';
import { cn } from '../lib/cn';
import { useSidebarCollapsed } from './shell-context';
import { sidebarItemClass } from './sidebar';

interface Workspace {
  id: string;
  name: string;
}

/**
 * The top of the sidebar: which organisation this is, and, for a person in
 * more than one, the way to switch. With one organisation it is a plain label.
 */
export function WorkspaceSwitcher({
  current,
  workspaces,
  detail,
  onSwitch,
  switchingTo,
  badge,
}: {
  current: Workspace;
  workspaces: readonly Workspace[];
  /** A second line, such as the person's role. */
  detail: string;
  onSwitch: (id: string) => void;
  switchingTo: string | null;
  badge?: ReactNode;
}) {
  const collapsed = useSidebarCollapsed();
  const canSwitch = workspaces.length > 1;
  const content = (
    <>
      <Avatar name={current.name} size="md" shape="square" />
      <span className={cn('grid min-w-0 flex-1 text-left leading-tight', collapsed && 'sr-only')}>
        <span className="text-foreground flex items-center gap-1.5 truncate text-[13px] font-semibold">
          <span className="truncate">{current.name}</span>
          {badge}
        </span>
        <span className="text-faint-foreground truncate text-xs font-normal">{detail}</span>
      </span>
      {canSwitch && !collapsed ? <ChevronsUpDown aria-hidden="true" className="size-3.5!" /> : null}
    </>
  );
  if (!canSwitch) {
    return (
      <div className={cn(sidebarItemClass, 'h-11 px-1.5 hover:bg-transparent')}>{content}</div>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Organisation: ${current.name}. Switch organisation`}
        className={cn(sidebarItemClass, 'h-11 px-1.5 data-[state=open]:bg-sidebar-active')}
      >
        {content}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Switch organisation</DropdownMenuLabel>
        {workspaces.map((workspace) => (
          <DropdownMenuItem
            key={workspace.id}
            disabled={switchingTo !== null}
            onSelect={() => {
              if (workspace.id !== current.id) onSwitch(workspace.id);
            }}
          >
            <Avatar name={workspace.name} size="sm" shape="square" />
            <span className="truncate">{workspace.name}</span>
            <span className="ml-auto flex">
              {switchingTo === workspace.id ? <Spinner /> : null}
              {workspace.id === current.id ? (
                <Check role="img" aria-label="Current" className="text-foreground! size-3.5" />
              ) : null}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
