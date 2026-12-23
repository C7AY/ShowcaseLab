import type { LucideIcon } from 'lucide-react';

export type PageId =
  | 'builder'
  | 'gif-workshop'
  | 'gif-compressor'
  | 'tool-avatar'
  | 'tool-video'
  | 'tool-text'
  | 'preview'
  | 'gallery'
  | 'guide';

export interface NavLeafItem {
  id: PageId;
  label: string;
  description: string;
  icon: LucideIcon;
  section?: string;
}

export interface NavGroupItem {
  id: string;
  label: string;
  icon: LucideIcon;
  children: NavLeafItem[];
}

export type NavItem = NavLeafItem | NavGroupItem;

export function isNavGroup(item: NavItem): item is NavGroupItem {
  return 'children' in item;
}
