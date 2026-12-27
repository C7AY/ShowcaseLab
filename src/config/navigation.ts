import {
  BookOpen,
  Eye,
  ImagePlus,
  LayoutGrid,
  Minimize2,
  Scissors,
  Type,
  Wrench,
} from 'lucide-react';
import { isNavGroup, type NavItem, type NavLeafItem, type PageId } from '../types/navigation';

export const NAVIGATION_ITEMS: NavItem[] = [
  {
    id: 'builder',
    label: 'Конструктор',
    description: 'Главный редактор витрин Steam',
    icon: LayoutGrid,
  },
  {
    id: 'gif-workshop',
    label: 'Нарезка медиа',
    description: 'Нарезка видео, GIF и картинок без фона',
    icon: Scissors,
  },
  {
    id: 'gif-compressor',
    label: 'Сжатие GIF',
    description: 'Оптимизация размера под лимит 5 МБ',
    icon: Minimize2,
  },
  {
    id: 'tools',
    label: 'Инструменты',
    icon: Wrench,
    children: [
      {
        id: 'tool-text',
        label: 'Текстовые витрины',
        description: 'BB-код, рамки и ASCII-блоки',
        icon: Type,
        section: 'Инструменты',
      },
    ],
  },
  {
    id: 'preview',
    label: 'Предпросмотр профиля',
    description: 'Полноэкранный макет профиля Steam',
    icon: Eye,
  },
  {
    id: 'gallery',
    label: 'Примеры работ',
    description: 'Готовые макеты из репозитория и импорт .zip',
    icon: ImagePlus,
  },
  {
    id: 'guide',
    label: 'Инструкция',
    description: 'Пошаговый гайд по загрузке в Steam',
    icon: BookOpen,
  },
];

export const DEFAULT_PAGE_ID: PageId = 'builder';

export function getAllNavLeaves(): NavLeafItem[] {
  const leaves: NavLeafItem[] = [];
  for (const item of NAVIGATION_ITEMS) {
    if (isNavGroup(item)) {
      leaves.push(...item.children);
    } else {
      leaves.push(item);
    }
  }
  return leaves;
}

export function findNavLeafById(id: PageId): NavLeafItem {
  const leaves = getAllNavLeaves();
  return leaves.find((leaf) => leaf.id === id) ?? leaves[0];
}

export function isValidPageId(value: string): value is PageId {
  return getAllNavLeaves().some((leaf) => leaf.id === value);
}
