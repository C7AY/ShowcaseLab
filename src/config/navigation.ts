import {
  BookOpen,
  Eye,
  ImagePlus,
  LayoutGrid,
  Minimize2,
  Scissors,
  Type,
  UserSquare2,
  Video,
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
    label: 'GIF Мастерская',
    description: 'Нарезка видео и GIF на слоты',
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
        id: 'tool-avatar',
        label: 'Аватарка с ником',
        description: 'Генерация аватара и рамки профиля',
        icon: UserSquare2,
        section: 'Инструменты',
      },
      {
        id: 'tool-video',
        label: 'Витрина видео',
        description: 'Оформление превью и сетки роликов',
        icon: Video,
        section: 'Инструменты',
      },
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
    label: 'Превью профиля',
    description: 'Полноэкранный макет профиля Steam',
    icon: Eye,
  },
  {
    id: 'gallery',
    label: 'Галерея работ',
    description: 'Лента пресетов из GitHub Issues',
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
