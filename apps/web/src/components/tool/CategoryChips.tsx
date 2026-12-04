import * as React from 'react';
import { TOOLS } from '@/features/registry/tools';
import { categoriesWithTools } from '@/features/registry/categories';
import { cn } from '@/lib/utils';

export interface CategoryChipsProps {
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  className?: string;
}

/** "All" plus every category that has a tool, so empty ones appear once tools land. */
const CHIPS = [{ id: 'all', label: 'All' }, ...categoriesWithTools(TOOLS)];

export const CategoryChips: React.FC<CategoryChipsProps> = ({
  selectedCategory,
  onSelectCategory,
  className,
}) => {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} role="group" aria-label="Category">
      {CHIPS.map((cat) => {
        const isSelected = selectedCategory === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelectCategory(cat.id)}
            className={cn(
              'rounded-chip px-3 py-1.5 text-xs font-medium transition-colors',
              isSelected
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {cat.label}
          </button>
        );
      })}
    </div>
  );
};
