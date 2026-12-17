import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import styles from './GlassPanel.module.css';

interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  children: ReactNode;
}

export function GlassPanel({
  elevated = false,
  className,
  children,
  ...props
}: GlassPanelProps) {
  return (
    <div
      className={cn(styles.panel, elevated && styles.elevated, className)}
      {...props}
    >
      {children}
    </div>
  );
}
