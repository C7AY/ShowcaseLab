import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Frame,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  UserSquare2,
} from 'lucide-react';
import type { BackgroundState, CanvasLayer, ImageLayer } from '../../types/builder';
import {
  MAIN_LAYER_META,
  type LayerGroupFlagsMap,
  type MainLayerGroupId,
} from '../../types/studio';

interface StudioLayersPanelProps {
  background: BackgroundState;
  layerOrder: MainLayerGroupId[];
  groupFlags: LayerGroupFlagsMap;
  onMoveGroup: (id: MainLayerGroupId, direction: 'up' | 'down') => void;
  onReorderGroups?: (fromId: MainLayerGroupId, toId: MainLayerGroupId) => void;
  onToggleGroupVisible: (id: MainLayerGroupId) => void;
  onToggleGroupLocked: (id: MainLayerGroupId) => void;
  onSelectGroupTab: (id: MainLayerGroupId) => void;
  layers: CanvasLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onReorderLayers?: (fromId: string, toId: string) => void;
  onToggleLayerVisible: (id: string) => void;
  onToggleLayerLocked: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onQuickAddImage: () => void;
  onQuickAddText: () => void;
}

const GROUP_ICONS: Record<MainLayerGroupId, typeof ImageIcon> = {
  background: ImageIcon,
  character: UserSquare2,
  effects: Sparkles,
  frame: Frame,
};

export function StudioLayersPanel({
  background,
  layerOrder,
  groupFlags,
  onMoveGroup,
  onReorderGroups,
  onToggleGroupVisible,
  onToggleGroupLocked,
  onSelectGroupTab,
  layers,
  selectedLayerId,
  onSelectLayer,
  onMoveLayer,
  onReorderLayers,
  onToggleLayerVisible,
  onToggleLayerLocked,
  onDeleteLayer,
  onQuickAddImage,
  onQuickAddText,
}: StudioLayersPanelProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [draggedGroupId, setDraggedGroupId] = useState<MainLayerGroupId | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<MainLayerGroupId | null>(null);
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
  const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null);

  const reversedGroups = [...layerOrder].reverse();
  const reversedSubLayers = [...layers].reverse();
  const firstCharImg = [...layers]
    .reverse()
    .find((l) => l.type === 'image') as ImageLayer | undefined;

  return (
    <section
      aria-label="Слои"
      className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#141416] overflow-hidden"
    >
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3.5">
        <h2 className="font-display text-base font-semibold tracking-tight text-white">
          Слои
        </h2>
        <Layers className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
      </div>

      {/* Main 4 scene layers stack */}
      <div className="p-3 space-y-2">
        {reversedGroups.map((groupId, revIdx) => {
          const meta = MAIN_LAYER_META[groupId];
          const Icon = GROUP_ICONS[groupId];
          const flags = groupFlags[groupId];
          const isTop = revIdx === 0;
          const isBottom = revIdx === reversedGroups.length - 1;

          const thumbSrc =
            groupId === 'background' && !background.isVideo && background.url
              ? background.url
              : groupId === 'character' && firstCharImg?.src
                ? firstCharImg.src
                : null;

          const isDraggingGroup = draggedGroupId === groupId;
          const isDropTargetGroup =
            dragOverGroupId === groupId && draggedGroupId !== null && draggedGroupId !== groupId;

          return (
            <div
              key={groupId}
              draggable
              onDragStart={(e) => {
                setDraggedGroupId(groupId);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `group:${groupId}`);
              }}
              onDragOver={(e) => {
                if (!draggedGroupId || draggedGroupId === groupId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDragOverGroupId(groupId);
              }}
              onDragLeave={() => {
                if (dragOverGroupId === groupId) setDragOverGroupId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggedGroupId && draggedGroupId !== groupId) {
                  onReorderGroups?.(draggedGroupId, groupId);
                }
                setDraggedGroupId(null);
                setDragOverGroupId(null);
              }}
              onDragEnd={() => {
                setDraggedGroupId(null);
                setDragOverGroupId(null);
              }}
              onClick={() => onSelectGroupTab(groupId)}
              className={`group relative rounded-xl border bg-[#1c1c1f] px-2.5 py-2 transition-colors cursor-pointer ${
                isDraggingGroup
                  ? 'opacity-45 border-white/40'
                  : isDropTargetGroup
                    ? 'border-t-2 border-t-white border-white/30 bg-[#26262a]'
                    : 'border-white/[0.08] hover:border-white/25'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  title="Перетащите для изменения порядка"
                  className="text-[#52525b] group-hover:text-[#a1a1aa] shrink-0 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </span>

                <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.1] bg-[#0d0d0f]">
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={meta.label}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        flags.visible ? 'text-white' : 'text-[#52525b]'
                      }`}
                    />
                  )}
                </div>

                <span
                  className={`flex-1 truncate text-xs font-medium ${
                    flags.visible ? 'text-white' : 'text-[#71717a] line-through'
                  }`}
                >
                  {meta.label}
                </span>

                <div
                  className="flex items-center gap-0.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={isTop}
                    onClick={() => onMoveGroup(groupId, 'up')}
                    title="Выше"
                    aria-label={`${meta.label} выше`}
                    className="hidden group-hover:flex h-6 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white disabled:opacity-20 cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={isBottom}
                    onClick={() => onMoveGroup(groupId, 'down')}
                    title="Ниже"
                    aria-label={`${meta.label} ниже`}
                    className="hidden group-hover:flex h-6 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white disabled:opacity-20 cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleGroupVisible(groupId)}
                    title={flags.visible ? 'Скрыть' : 'Показать'}
                    className={`flex h-6 w-6 items-center justify-center rounded hover:bg-white/[0.08] cursor-pointer ${
                      flags.visible ? 'text-[#71717a] hover:text-white' : 'text-white'
                    }`}
                  >
                    {flags.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleGroupLocked(groupId)}
                    title={flags.locked ? 'Разблокировать' : 'Заблокировать'}
                    className={`flex h-6 w-6 items-center justify-center rounded hover:bg-white/[0.08] cursor-pointer ${
                      flags.locked ? 'text-white' : 'text-[#71717a] hover:text-white'
                    }`}
                  >
                    {flags.locked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {/* Sub-layers inside Персонаж / Текст */}
        {reversedSubLayers.length > 0 && (
          <div className="pt-2 mt-2 border-t border-white/[0.06] space-y-1.5 max-h-[260px] overflow-y-auto">
            {reversedSubLayers.map((layer, revIdx) => {
              const isSelected = layer.id === selectedLayerId;
              const isTop = revIdx === 0;
              const isBottom = revIdx === reversedSubLayers.length - 1;
              const isDraggingLayer = draggedLayerId === layer.id;
              const isDropTargetLayer =
                dragOverLayerId === layer.id &&
                draggedLayerId !== null &&
                draggedLayerId !== layer.id;
              return (
                <div
                  key={layer.id}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDraggedLayerId(layer.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', `layer:${layer.id}`);
                  }}
                  onDragOver={(e) => {
                    if (!draggedLayerId || draggedLayerId === layer.id) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDragOverLayerId(layer.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverLayerId === layer.id) setDragOverLayerId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggedLayerId && draggedLayerId !== layer.id) {
                      onReorderLayers?.(draggedLayerId, layer.id);
                    }
                    setDraggedLayerId(null);
                    setDragOverLayerId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedLayerId(null);
                    setDragOverLayerId(null);
                  }}
                  onClick={() => onSelectLayer(layer.id)}
                  className={`rounded-xl border px-2.5 py-2 transition-colors cursor-pointer ${
                    isDraggingLayer
                      ? 'opacity-45 border-white/40 bg-[#1c1c1f]'
                      : isDropTargetLayer
                        ? 'border-t-2 border-t-white border-white/30 bg-[#26262a]'
                        : isSelected
                          ? 'border-white bg-[#26262a]'
                          : 'border-white/[0.06] bg-[#0d0d0f] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      title="Перетащите для изменения порядка"
                      className="text-[#52525b] hover:text-[#a1a1aa] shrink-0 cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="h-3 w-3" />
                    </span>
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#1c1c1f] border border-white/[0.08]">
                      {layer.type === 'image' ? (
                        <img
                          src={layer.src}
                          alt={layer.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Type className="h-3 w-3 text-white" />
                      )}
                    </div>
                    <span
                      className={`flex-1 truncate text-[11px] font-medium ${
                        layer.visible ? 'text-white' : 'text-[#71717a] line-through'
                      }`}
                    >
                      {layer.name}
                    </span>
                  </div>

                  <div
                    className="mt-1.5 flex items-center justify-between border-t border-white/[0.05] pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex gap-0.5">
                      <button
                        type="button"
                        disabled={isTop}
                        onClick={() => onMoveLayer(layer.id, 'up')}
                        className="flex h-5 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white disabled:opacity-20 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isBottom}
                        onClick={() => onMoveLayer(layer.id, 'down')}
                        className="flex h-5 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white disabled:opacity-20 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex gap-0.5">
                      <button
                        type="button"
                        onClick={() => onToggleLayerVisible(layer.id)}
                        className="flex h-5 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white cursor-pointer"
                      >
                        {layer.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLayerLocked(layer.id)}
                        className="flex h-5 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-white cursor-pointer"
                      >
                        {layer.locked ? <Lock className="h-3 w-3 text-white" /> : <Unlock className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteLayer(layer.id)}
                        className="flex h-5 w-5 items-center justify-center rounded text-[#a1a1aa] hover:text-[#f43f5e] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Reference "+ Добавить новый слой" button */}
        <div className="relative pt-1">
          <button
            type="button"
            onClick={() => setAddMenuOpen((o) => !o)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#1c1c1f] py-2.5 text-xs font-medium text-[#e4e4e7] hover:border-white/25 hover:text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить новый слой</span>
          </button>

          {addMenuOpen && (
            <div className="mt-1.5 rounded-xl border border-white/[0.1] bg-[#0d0d0f] p-1 space-y-0.5 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  onQuickAddImage();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <UserSquare2 className="h-3.5 w-3.5 text-[#a1a1aa]" />
                <span>Персонаж (PNG / JPG)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  onQuickAddText();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <Type className="h-3.5 w-3.5 text-[#a1a1aa]" />
                <span>Текстовый слой</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
