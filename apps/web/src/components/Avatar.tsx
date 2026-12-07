import { getInitials } from '../lib/api';

interface AvatarProps {
  name: string;
  color: string;
  url?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
}

const SIZES = {
  xs: 'h-4 w-4 text-[9px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
};

export function Avatar({ name, color, url, size = 'md', online }: AvatarProps) {
  return (
    <div className="relative inline-flex shrink-0">
      {url ? (
        <img
          src={url}
          alt={name}
          className={`${SIZES[size]} rounded-full object-cover ring-2 ring-white dark:ring-slate-900`}
        />
      ) : (
        <div
          className={`${SIZES[size]} flex items-center justify-center rounded-full font-semibold text-white ring-2 ring-white dark:ring-slate-900`}
          style={{ backgroundColor: color || '#0084ff' }}
        >
          {getInitials(name)}
        </div>
      )}
      {online && (
        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900" />
      )}
    </div>
  );
}
