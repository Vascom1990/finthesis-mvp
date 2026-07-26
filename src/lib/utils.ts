import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// Merges conditional class names and resolves conflicting Tailwind utilities
// (the later class wins), so component props can override base styles.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
