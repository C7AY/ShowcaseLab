import { useMemo, useRef, useState } from 'react';
import { AlignCenter, Check, Copy, Trash2, Type } from 'lucide-react';
import {
  ASCII_DIVIDERS,
  INVISIBLE_SPACE,
  TEXT_TEMPLATES,
  UNICODE_FONTS,
  centerLineWithBraille,
  type UnicodeFontId,
} from '../utils/unicodeFonts';

const STEAM_INFO_LIMIT = 8000;

/**
 * Safe React renderer for basic Steam BBCode tags (no raw HTML injection!).
 */
function SteamBbCodePreview({ text }: { text: string }) {
  const lines = text.split('\n');

  const renderInline = (line: string, keyPrefix: string) => {
    const tokens = line.split(
      /(\[b\].*?\[\/b\]|\[i\].*?\[\/i\]|\[u\].*?\[\/u\]|\[h1\].*?\[\/h1\]|\[strike\].*?\[\/strike\]|\[spoiler\].*?\[\/spoiler\]|\[url=[^\]]+\].*?\[\/url\])/gi
    );
    return tokens.map((tok, i) => {
      const k = `${keyPrefix}-${i}`;
      let m: RegExpMatchArray | null;
      if ((m = tok.match(/^\[b\]([\s\S]*?)\[\/b\]$/i))) {
        return <strong key={k} className="font-semibold text-white">{m[1]}</strong>;
      }
      if ((m = tok.match(/^\[i\]([\s\S]*?)\[\/i\]$/i))) {
        return <em key={k} className="italic">{m[1]}</em>;
      }
      if ((m = tok.match(/^\[u\]([\s\S]*?)\[\/u\]$/i))) {
        return <span key={k} className="underline">{m[1]}</span>;
      }
      if ((m = tok.match(/^\[strike\]([\s\S]*?)\[\/strike\]$/i))) {
        return <span key={k} className="line-through text-[#6f7b8a]">{m[1]}</span>;
      }
      if ((m = tok.match(/^\[h1\]([\s\S]*?)\[\/h1\]$/i))) {
        return (
          <span key={k} className="text-base font-semibold text-[#66c0f4]">
            {m[1]}
          </span>
        );
      }
      if ((m = tok.match(/^\[spoiler\]([\s\S]*?)\[\/spoiler\]$/i))) {
        return (
          <span
            key={k}
            className="rounded bg-[#0b0e14] px-1 text-[#0b0e14] hover:text-[#e2e8f0] transition-colors cursor-help"
            title="Наведите, чтобы открыть спойлер"
          >
            {m[1]}
          </span>
        );
      }
      if ((m = tok.match(/^\[url=([^\]]+)\]([\s\S]*?)\[\/url\]$/i))) {
        const href = /^https?:\/\//i.test(m[1]) ? m[1] : '#';
        return (
          <a
            key={k}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#66c0f4] hover:underline"
          >
            {m[2]}
          </a>
        );
      }
      return <span key={k}>{tok}</span>;
    });
  };

  return (
    <div className="space-y-0.5 text-[13px] leading-relaxed text-[#c6d4df] break-words whitespace-pre-wrap">
      {lines.map((line, i) => (
        <div key={i} className="min-h-[1.25em]">
          {renderInline(line, `l-${i}`)}
        </div>
      ))}
    </div>
  );
}

export function TextShowcasePage() {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [boxTitle, setBoxTitle] = useState('О себе');
  const [text, setText] = useState(TEXT_TEMPLATES[1].content);
  const [fontSource, setFontSource] = useState('Steam Profile');
  const [activeFont, setActiveFont] = useState<UnicodeFontId>('bold-gothic');
  const [centerWidth, setCenterWidth] = useState(32);
  const [copied, setCopied] = useState(false);

  const selectedFontDef = useMemo(
    () => UNICODE_FONTS.find((f) => f.id === activeFont) ?? UNICODE_FONTS[0],
    [activeFont]
  );

  const convertedPreview = useMemo(
    () => selectedFontDef.transform(fontSource),
    [selectedFontDef, fontSource]
  );

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => (prev ? `${prev}\n${snippet}` : snippet));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + snippet + text.slice(end);
    setText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleCenterAll = () => {
    setText((prev) =>
      prev
        .split('\n')
        .map((line) => centerLineWithBraille(line, centerWidth))
        .join('\n')
    );
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = textareaRef.current;
      if (ta) {
        ta.select();
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  const overLimit = text.length > STEAM_INFO_LIMIT;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-white/[0.08] pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#9aa5b4]">
            <Type className="h-4 w-4 text-[#66c0f4]" aria-hidden="true" />
            <span>Инструменты · Custom Info Box · До 8 000 символов</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Генератор текстовых витрин
          </h1>
          <p className="text-sm text-[#9aa5b4] max-w-2xl">
            Unicode-шрифты, ASCII-разделители и невидимые пробелы (⠀) для аккуратного центрирования текста в Steam.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleCopyText()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#66c0f4] px-4 py-2.5 text-sm font-semibold text-[#0b0e14] hover:bg-[#8fd3fa] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" />
              <span>Скопировано!</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              <span>Скопировать текст</span>
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left: Editor + tools */}
        <div className="xl:col-span-7 space-y-4">
          {/* Quick templates */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#6f7b8a]">Шаблоны:</span>
            {TEXT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => setText(tpl.content)}
                className="rounded-lg border border-white/[0.1] bg-[#151922] px-3 py-1.5 text-xs text-[#e2e8f0] hover:border-[#66c0f4]/40 cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          {/* Unicode font converter */}
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-white">
                Unicode-шрифты (латиница и цифры)
              </h2>
              <button
                type="button"
                onClick={() => insertAtCursor(convertedPreview)}
                className="rounded-md bg-[#66c0f4]/15 border border-[#66c0f4]/35 px-2.5 py-1 text-xs font-medium text-[#66c0f4] hover:bg-[#66c0f4]/25 cursor-pointer"
              >
                Вставить в текст
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={fontSource}
                onChange={(e) => setFontSource(e.target.value)}
                placeholder="Введите текст (латиница)..."
                className="rounded-lg border border-white/[0.1] bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-[#66c0f4] focus:outline-none"
              />
              <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#0b0e14] px-3 py-2 text-sm text-[#66c0f4] overflow-x-auto whitespace-nowrap">
                {convertedPreview}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {UNICODE_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFont(f.id)}
                  className={`rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    activeFont === f.id
                      ? 'border-[#66c0f4] bg-[#66c0f4]/12 text-[#66c0f4]'
                      : 'border-white/[0.06] bg-[#0b0e14] text-[#9aa5b4] hover:text-white'
                  }`}
                >
                  <span className="block text-[10px] opacity-80">{f.label}</span>
                  <span className="block text-xs truncate">{f.sample}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Main editor textarea */}
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={boxTitle}
                onChange={(e) => setBoxTitle(e.target.value)}
                aria-label="Заголовок витрины"
                className="rounded-md border border-white/[0.1] bg-[#0b0e14] px-2.5 py-1 text-xs font-medium text-white focus:border-[#66c0f4] focus:outline-none"
              />
              <span
                className={`font-mono text-xs tabular-nums ${
                  overLimit ? 'text-[#f43f5e]' : 'text-[#9aa5b4]'
                }`}
              >
                {text.length} / {STEAM_INFO_LIMIT}
              </span>
            </div>

            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              className="w-full rounded-lg border border-white/[0.1] bg-[#0b0e14] p-3 font-mono text-xs leading-relaxed text-white focus:border-[#66c0f4] focus:outline-none"
            />

            {/* Quick BBCode & Invisible space toolbar */}
            <div className="flex flex-wrap items-center gap-1.5">
              {['[b][/b]', '[i][/i]', '[u][/u]', '[h1][/h1]', '[spoiler][/spoiler]'].map(
                (tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertAtCursor(tag)}
                    className="rounded border border-white/[0.08] bg-[#1e2430] px-2 py-1 font-mono text-[11px] text-[#e2e8f0] hover:border-[#66c0f4]/40 cursor-pointer"
                  >
                    {tag.replace(/\[\/.*\]/, '')}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => insertAtCursor(INVISIBLE_SPACE)}
                className="rounded border border-[#66c0f4]/35 bg-[#66c0f4]/10 px-2.5 py-1 text-[11px] font-medium text-[#66c0f4] hover:bg-[#66c0f4]/20 cursor-pointer"
              >
                Вставить «⠀»
              </button>
              <button
                type="button"
                onClick={handleCenterAll}
                className="inline-flex items-center gap-1 rounded border border-white/[0.12] bg-[#1e2430] px-2.5 py-1 text-[11px] font-medium text-white hover:border-[#66c0f4]/40 cursor-pointer"
              >
                <AlignCenter className="h-3 w-3" />
                Центрировать
              </button>
              <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[#9aa5b4]">
                Ширина:
                <input
                  type="number"
                  min={16}
                  max={64}
                  value={centerWidth}
                  onChange={(e) => setCenterWidth(Number(e.target.value) || 32)}
                  className="w-12 rounded border border-white/[0.1] bg-[#0b0e14] px-1.5 py-0.5 text-center font-mono text-white"
                />
              </label>
              <button
                type="button"
                aria-label="Очистить текст"
                onClick={() => setText('')}
                className="flex h-7 w-7 items-center justify-center rounded border border-white/[0.08] bg-[#1e2430] text-[#9aa5b4] hover:text-[#f43f5e] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* ASCII dividers */}
          <div className="rounded-xl border border-white/[0.08] bg-[#151922] p-4 space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-white">
              ASCII-разделители и рамки
            </h2>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {ASCII_DIVIDERS.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => insertAtCursor(`\n${d.value}\n`)}
                  className="rounded-lg border border-white/[0.06] bg-[#0b0e14] px-3 py-2 text-left hover:border-[#66c0f4]/40 cursor-pointer"
                >
                  <span className="block text-[10px] text-[#6f7b8a]">{d.label}</span>
                  <span className="block font-mono text-xs text-[#e2e8f0] truncate">
                    {d.value}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Steam Custom Info Box preview */}
        <div className="xl:col-span-5 xl:sticky xl:top-24 space-y-3">
          <p className="text-xs font-medium text-[#9aa5b4]">
            Предпросмотр в профиле Steam (630 px)
          </p>
          <div className="overflow-hidden rounded-lg border border-white/[0.1] bg-[#10141c] shadow-xl">
            <div className="bg-gradient-to-r from-[#223447] via-[#1b2838] to-[#16202d] px-4 py-2.5 border-b border-white/[0.06]">
              <h3 className="text-sm font-normal text-white tracking-wide">
                {boxTitle || 'Своя информация'}
              </h3>
            </div>
            <div className="p-4 min-h-[260px] bg-[#0f131a]/80">
              <SteamBbCodePreview text={text} />
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-[#6f7b8a]">
            Подсказка: в Steam символ «⠀» (U+2800) не удаляется как обычный пробел, поэтому строки остаются выровненными по центру.
          </p>
        </div>
      </div>
    </div>
  );
}
