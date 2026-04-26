import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Conditionally joins Tailwind CSS classes and resolves conflicts.
 * Combines clsx for conditional class names with tailwind-merge for deduplication.
 * @param inputs - Class values to merge
 * @returns Merged class string with Tailwind conflicts resolved
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
