import * as React from 'react';
import { Star } from 'lucide-react';
import { toggleFavorite, useFavoriteTools } from '@/features/home/favoriteTools';
import { cn } from '@/lib/utils';

export interface FavoriteButtonProps {
  toolId: string;
  toolName: string;
  className?: string;
}

/** Star a tool. Favorites are kept only in this browser. */
export const FavoriteButton: React.FC<FavoriteButtonProps> = ({ toolId, toolName, className }) => {
  const starred = useFavoriteTools().includes(toolId);
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `Remove ${toolName} from favorites` : `Add ${toolName} to favorites`}
      title={starred ? 'Remove from favorites' : 'Add to favorites'}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFavorite(toolId);
      }}
      className={cn(
        'inline-flex h-7 w-7 items-center justify-center rounded-btn transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        starred ? 'text-primary hover:bg-muted' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        className
      )}
    >
      <Star className={cn('h-4 w-4 stroke-[1.75]', starred && 'fill-current')} />
    </button>
  );
};
