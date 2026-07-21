import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface PanelProps {
  children: ReactNode;
  className?: string;
}

// Shared framing for the stacked info panels (Overview, Statements, Dividends, Filings),
// so their width, padding and spacing can't drift as new panels are added.
export function Panel({ children, className }: PanelProps) {
  return (
    <Card className={cn('mb-4 w-full max-w-150 gap-4 py-4 text-left', className)}>
      <CardContent className="px-4">{children}</CardContent>
    </Card>
  );
}

// The loading / error states every panel shares. Keeping them here means all four
// panels announce failures the same way.
export function PanelMessage({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <p className="text-muted-foreground text-sm">{children}</p>
    </Panel>
  );
}

export function PanelError({ message }: { message: string }) {
  return (
    <Panel>
      <Alert variant="destructive">
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    </Panel>
  );
}
