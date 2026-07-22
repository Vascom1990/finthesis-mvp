import { Button } from '@/components/ui/button';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onSelect: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}

// A button-group toggle shared by the period/statement selectors.
//
// These are toggle buttons (role="button" + aria-pressed), not tabs: picking one filters
// the panel in place rather than swapping panels, and none of them owns a tabpanel.
// Generic over the option value so callers keep their narrow union (e.g. Period) instead
// of widening to string.
function SegmentedControl<T extends string>({
  options,
  value,
  onSelect,
  ariaLabel,
  disabled = false,
}: SegmentedControlProps<T>) {
  return (
    <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label={ariaLabel}>
      {options.map(option => {
        const active = option.value === value;
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active ? 'default' : 'outline'}
            className={active ? undefined : 'text-muted-foreground'}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}

export default SegmentedControl;
