import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  Square,
  Terminal,
} from 'lucide-react';

const CHECKLIST_STORAGE_KEY = 'steamcraft-guide-checklist-v1';

const CONSOLE_COMMANDS = [
  {
    id: 'featured',
    title: 'Избранная / Адаптивная иллюстрация (630 px)',
    pageHint: 'steamcommunity.com/sharedfiles/edititem/767/3/',
    code: `$J('#image_width').val(1000).attr('id',''),$J('#image_height').val(1).attr('id','');`,
    note: 'Для витрины «Избранные иллюстрации» (Featured Artwork Showcase) — убирает обрезку высоты у одного широкого слота 630 px.',
  },
  {
    id: 'artwork',
    title: 'Витрина иллюстраций / Тройная (506+100 / 100+414+100)',
    pageHint: 'steamcommunity.com/sharedfiles/edititem/767/3/',
    code: `$J('#image_width').val(1000).attr('id',''),$J('#image_height').val(1).attr('id','');`,
    note: 'Подходит для «Витрины иллюстраций» (Artwork Showcase): основной + правый слот (506+100 px) или тройная раскладка (100+414+100 px).',
  },
  {
    id: 'workshop',
    title: 'Моя мастерская (5 × 119 px)',
    pageHint: 'steamcommunity.com/sharedfiles/edititem/767/3/',
    code: `$J('[name=consumer_app_id]').val(480);$J('[name=file_type]').val(0);$J('[name=visibility]').val(0);`,
    note: 'Переключает загрузку в формат предмета Мастерской для всех 5 вертикальных полос (119 px в ряд, от 1 до 3 рядов).',
  },
];

const SUPPORTED_SHOWCASES = [
  {
    name: 'Избранные иллюстрации (×2)',
    steamName: 'Featured Artwork Showcase',
    modes: 'Режимы в Конструкторе: «Избранная» и «Адаптивная»',
    spec: '1 слот · 630 px',
    detail: 'Вторая копия витрины покупается в Магазине очков Steam.',
  },
  {
    name: 'Витрина иллюстраций (×2)',
    steamName: 'Artwork Showcase',
    modes: 'Режимы в Конструкторе: «Иллюстрации» и «Тройная»',
    spec: '506 + 100 px / 100 + 414 + 100 px',
    detail: 'Поддерживаются 2 слота или 3 слота (с добавлением второго слота за очки Steam).',
  },
  {
    name: 'Моя мастерская (×2)',
    steamName: 'My Workshop Showcase',
    modes: 'Режим в Конструкторе: «Мастерская»',
    spec: '5 × 119 px (1–3 ряда)',
    detail: 'Загружайте полосы строго слева направо, сверху вниз. Второй слот доступен за очки Steam.',
  },
];

const GUIDE_STEPS = [
  {
    id: 'step-1',
    title: 'Подготовьте файлы в Конструкторе',
    description:
      'Экспортируйте архив PNG/GIF или нарежьте анимацию в «Нарезке медиа». Проверьте, что каждый файл весит меньше 5 МБ (при необходимости откройте «Сжатие GIF»).',
    diagram: (
      <svg viewBox="0 0 280 96" className="w-full h-24 rounded-lg bg-[#0b0e14] border border-white/[0.06]" aria-hidden="true">
        <rect x="20" y="16" width="128" height="64" rx="4" fill="#151922" stroke="#66c0f4" strokeWidth="1.5" strokeDasharray="4 3" />
        <rect x="156" y="16" width="32" height="64" rx="4" fill="#151922" stroke="#66c0f4" strokeWidth="1.2" strokeDasharray="4 3" />
        <text x="84" y="52" textAnchor="middle" fill="#66c0f4" fontSize="11" fontFamily="monospace">506 px</text>
        <text x="172" y="52" textAnchor="middle" fill="#9aa5b4" fontSize="9" fontFamily="monospace">100</text>
        <text x="234" y="46" textAnchor="middle" fill="#22c55e" fontSize="11" fontFamily="monospace">&lt; 5 МБ</text>
        <text x="234" y="61" textAnchor="middle" fill="#6f7b8a" fontSize="9" fontFamily="sans-serif">PNG / GIF</text>
      </svg>
    ),
  },
  {
    id: 'step-2',
    title: 'Откройте Steam в браузере и перейдите на страницу загрузки',
    description:
      'Авторизуйтесь на steamcommunity.com в Chrome, Edge, Vivaldi или Firefox (в клиенте Steam нет консоли DevTools). Затем откройте страницу загрузки иллюстраций.',
    diagram: (
      <svg viewBox="0 0 280 96" className="w-full h-24 rounded-lg bg-[#0b0e14] border border-white/[0.06]" aria-hidden="true">
        <rect x="14" y="14" width="252" height="22" rx="4" fill="#151922" stroke="rgba(255,255,255,0.12)" />
        <text x="24" y="29" fill="#66c0f4" fontSize="9.5" fontFamily="monospace">steamcommunity.com/sharedfiles/edititem/767/3/</text>
        <rect x="14" y="46" width="120" height="34" rx="4" fill="#151922" stroke="rgba(255,255,255,0.08)" />
        <text x="74" y="67" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="sans-serif">Выбрать файл</text>
        <rect x="146" y="46" width="120" height="34" rx="4" fill="#1e2430" stroke="#66c0f4" strokeOpacity="0.4" />
        <text x="206" y="67" textAnchor="middle" fill="#9aa5b4" fontSize="10" fontFamily="sans-serif">Указать название</text>
      </svg>
    ),
  },
  {
    id: 'step-3',
    title: 'Откройте консоль разработчика (F12) и вставьте команду',
    description:
      'После выбора файла (но до нажатия «Сохранить») нажмите F12 → вкладка Console (в Firefox: Ctrl+Shift+K), вставьте нужный код из блока ниже и нажмите Enter.',
    diagram: (
      <svg viewBox="0 0 280 96" className="w-full h-24 rounded-lg bg-[#0b0e14] border border-white/[0.06]" aria-hidden="true">
        <rect x="14" y="14" width="252" height="68" rx="4" fill="#10141c" stroke="rgba(255,255,255,0.1)" />
        <text x="26" y="32" fill="#9aa5b4" fontSize="9" fontFamily="monospace">DevTools · Console (F12)</text>
        <line x1="14" y1="40" x2="266" y2="40" stroke="rgba(255,255,255,0.08)" />
        <text x="26" y="59" fill="#66c0f4" fontSize="9.5" fontFamily="monospace">&gt; $J('#image_width').val(1000)...</text>
        <text x="26" y="73" fill="#22c55e" fontSize="9" fontFamily="monospace">&lt; Enter — высота разблокирована</text>
      </svg>
    ),
  },
  {
    id: 'step-4',
    title: 'Сохраните и добавьте витрину в настройках профиля',
    description:
      'Поставьте галочку подтверждения авторства и сохраните файл. Повторите для остальных полос, затем выберите загруженные работы в «Редактировать профиль → Витрины».',
    diagram: (
      <svg viewBox="0 0 280 96" className="w-full h-24 rounded-lg bg-[#0b0e14] border border-white/[0.06]" aria-hidden="true">
        <rect x="14" y="16" width="252" height="64" rx="4" fill="#151922" stroke="rgba(255,255,255,0.08)" />
        <rect x="26" y="28" width="40" height="40" rx="3" fill="#1e2430" stroke="#66c0f4" strokeWidth="1.2" />
        <rect x="78" y="28" width="90" height="8" rx="2" fill="#e2e8f0" fillOpacity="0.8" />
        <rect x="78" y="42" width="174" height="26" rx="3" fill="#0b0e14" stroke="#66c0f4" strokeOpacity="0.5" />
        <text x="165" y="59" textAnchor="middle" fill="#66c0f4" fontSize="9.5" fontFamily="sans-serif">Витрина активна в профиле</text>
      </svg>
    ),
  },
];

export function GuidePage() {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checked));
    } catch {
      /* ignore */
    }
  }, [checked]);

  const handleCopy = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      /* fallback ignored */
    }
  };

  const toggleStep = (id: string) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <BookOpen className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Руководство · От 10-го уровня Steam · До 6 витрин в профиле</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Инструкция по установке в Steam
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            Пошаговый гайд по загрузке всех 6 поддерживаемых витрин Steam: 2× Избранные иллюстрации, 2× Витрина иллюстраций и 2× Моя мастерская.
          </p>
        </div>

        <a
          href="https://steamcommunity.com/sharedfiles/edititem/767/3/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] whitespace-nowrap shrink-0"
        >
          <span>Страница загрузки Steam</span>
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      {/* Supported 6 uploadable showcases mapping */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-white">
            Какие 6 витрин можно загрузить в Steam
          </h2>
          <a
            href="https://store.steampowered.com/points/shop/c/showcases"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-[#66c0f4] hover:text-white"
          >
            <span>Дополнительные слоты за очки Steam</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {SUPPORTED_SHOWCASES.map((item) => (
            <div
              key={item.name}
              className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    {item.name}
                  </h3>
                  <p className="text-[11px] text-[#66c0f4]">{item.steamName}</p>
                </div>
                <span className="shrink-0 rounded-md border border-white/[0.08] bg-[#0b0e14] px-2 py-0.5 font-mono text-[10px] text-[#e2e8f0]">
                  {item.spec}
                </span>
              </div>
              <p className="text-xs font-medium text-[#e2e8f0]">{item.modes}</p>
              <p className="text-xs leading-relaxed text-[#9aa5b4]">{item.detail}</p>
            </div>
          ))}
        </div>

        <p className="text-xs text-[#9aa5b4]">
          Высота витрины: через консоль Steam не ограничивает высоту жёстко в пикселях, однако действует лимит{' '}
          <span className="font-mono text-white">5.00 МБ</span> на каждый загружаемый файл. Практичный максимум для GIF — около{' '}
          <span className="font-mono text-white">900–1000 px</span> по высоте (для статичных PNG можно больше).
        </p>
      </section>

      {/* Quick copyable console commands */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-white">
            Консольные команды Steam
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {CONSOLE_COMMANDS.map((cmd) => (
            <div
              key={cmd.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#151922] p-4"
            >
              <div className="space-y-2">
                <h3 className="font-display text-sm font-semibold text-white">
                  {cmd.title}
                </h3>
                <p className="text-xs leading-relaxed text-[#9aa5b4]">{cmd.note}</p>
                <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0b0e14] p-3">
                  <code className="font-mono text-xs text-[#66c0f4] break-all">
                    {cmd.code}
                  </code>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCopy(cmd.id, cmd.code)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#1e2430] px-3 py-2 text-xs font-medium text-white hover:border-[#66c0f4]/50 cursor-pointer"
              >
                {copiedId === cmd.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                    <span>Скопировано</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Скопировать код</span>
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Step-by-step illustrated guide + interactive checklist */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">
          Пошаговый порядок действий
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {GUIDE_STEPS.map((step, index) => {
            const isDone = checked[step.id] ?? false;
            return (
              <div
                key={step.id}
                className={`rounded-xl border p-5 space-y-3 transition-colors ${
                  isDone
                    ? 'border-[#22c55e]/35 bg-[#151922]'
                    : 'border-white/[0.08] bg-[#151922]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className="font-mono text-xs text-[#66c0f4]">
                      Шаг {index + 1}
                    </span>
                    <h3 className="font-display text-base font-semibold text-white">
                      {step.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleStep(step.id)}
                    aria-label={isDone ? 'Снять отметку' : 'Отметить выполненным'}
                    className={`shrink-0 cursor-pointer ${
                      isDone ? 'text-[#22c55e]' : 'text-[#6f7b8a] hover:text-white'
                    }`}
                  >
                    {isDone ? (
                      <CheckSquare className="h-5 w-5" />
                    ) : (
                      <Square className="h-5 w-5" />
                    )}
                  </button>
                </div>

                {step.diagram}

                <p className="text-xs leading-relaxed text-[#9aa5b4]">
                  {step.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Troubleshooting */}
      <section className="rounded-xl border border-white/[0.08] bg-[#151922] p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-white">
          Частые ошибки и решения
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs leading-relaxed">
          <div className="space-y-1">
            <p className="font-semibold text-white">Картинка обрезалась по высоте</p>
            <p className="text-[#9aa5b4]">
              Команда в консоли была выполнена до выбора файла или после сохранения. Выполните её строго после прикрепления файла и до отправки формы.
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-white">Ошибка «Файл слишком большой»</p>
            <p className="text-[#9aa5b4]">
              Steam отклоняет файлы тяжелее 5.00 МБ. Откройте раздел «Сжатие GIF», уменьшите палитру до 128–64 цветов или слегка поднимите lossy.
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-white">Не видна полоса в Мастерской</p>
            <p className="text-[#9aa5b4]">
              Убедитесь, что у всех 5 файлов указан одинаковый режим видимости (<span className="font-mono text-[#66c0f4]">visibility = 0</span> — «Для всех»).
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
