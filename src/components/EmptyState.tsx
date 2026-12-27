import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function EmptyState({
  icon = 'sparkles',
  title,
  body,
  action,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-8 py-14 text-center animate-fade-up">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-hairline bg-charcoal text-ash">
        <Icon name={icon} size={26} />
      </span>
      <h3 className="font-display text-lg font-bold text-white">{title}</h3>
      {body ? <p className="max-w-xs text-sm leading-relaxed text-ash">{body}</p> : null}
      {action}
    </div>
  );
}
