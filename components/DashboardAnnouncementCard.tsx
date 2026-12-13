import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Megaphone,
  Youtube,
} from "lucide-react";
import type { Announcement } from "../types";
import { sanitizeMessagePreview } from "../utils/joinRequestUtils";
import {
  buildAnnouncementPreview,
  extractAnnouncementLinks,
} from "../utils/announcementPreview";

interface Props {
  announcement: Announcement;
  unreadCount?: number;
  onOpenAll: () => void;
}

function formatAnnouncementDate(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(date);
  const time = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(date);
  return `${day} às ${time}`;
}

/**
 * Último aviso no dashboard: prévia limpa em poucas linhas, texto completo
 * expansível no lugar e links como botões (playlist do YouTube inclusive),
 * sem URL crua quebrando o layout.
 */
export const DashboardAnnouncementCard: React.FC<Props> = ({
  announcement,
  unreadCount = 0,
  onOpenAll,
}) => {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [announcement.id]);

  const cleanText = useMemo(
    () => sanitizeMessagePreview(announcement.message || ""),
    [announcement.message],
  );
  const links = useMemo(
    () => extractAnnouncementLinks(cleanText, announcement.externalLink),
    [cleanText, announcement.externalLink],
  );
  const { preview, fullText, truncated } = useMemo(
    () => buildAnnouncementPreview(cleanText),
    [cleanText],
  );
  const dateLabel = formatAnnouncementDate(announcement.timestamp);
  const bodyText = expanded ? fullText : preview;

  return (
    <section
      aria-label="Último aviso"
      className="animate-slide-up rounded-2xl border border-ministral-gold/30 bg-ministral-gold/10 p-4 shadow-sm dark:bg-ministral-900/70 lg:p-5"
      style={{ animationDelay: "0.25s" }}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-ministral-900 text-ministral-gold dark:bg-ministral-gold/15">
          <Megaphone size={20} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] font-black uppercase tracking-wider text-ministral-700 dark:text-ministral-gold">
              Último aviso
            </span>
            {dateLabel && (
              <span className="whitespace-nowrap text-[13px] font-medium text-zinc-600 dark:text-zinc-300">
                {dateLabel}
              </span>
            )}
            {unreadCount > 0 && (
              <span className="whitespace-nowrap rounded-full bg-ministral-gold px-2 py-0.5 text-[13px] font-bold text-ministral-900">
                {unreadCount} não {unreadCount === 1 ? "lido" : "lidos"}
              </span>
            )}
          </div>
          <h3 className="mt-1 break-words text-base font-bold leading-snug text-zinc-900 dark:text-white lg:text-lg">
            {announcement.title}
          </h3>
          {announcement.author && (
            <p className="mt-0.5 text-[13px] font-medium text-zinc-600 dark:text-zinc-300">
              Por {announcement.author}
            </p>
          )}
        </div>
      </div>

      {bodyText && (
        <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-zinc-800 dark:text-zinc-100">
          {bodyText}
        </p>
      )}

      {links.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ministral-gold px-4 py-2 text-sm font-bold text-ministral-900 shadow-sm transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold focus-visible:ring-offset-2 dark:focus-visible:ring-offset-ministral-900"
            >
              {link.isYoutube ? (
                <Youtube size={18} aria-hidden="true" />
              ) : (
                <ExternalLink size={18} aria-hidden="true" />
              )}
              {link.label}
            </a>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ministral-gold/20 pt-3">
        {truncated && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold text-ministral-700 transition hover:bg-ministral-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold dark:text-ministral-gold"
          >
            {expanded ? (
              <>
                Mostrar menos <ChevronUp size={16} aria-hidden="true" />
              </>
            ) : (
              <>
                Ler aviso completo <ChevronDown size={16} aria-hidden="true" />
              </>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenAll}
          className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold text-ministral-700 transition hover:bg-ministral-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold dark:text-ministral-gold"
        >
          Ver todos os avisos <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};

/** Estado vazio compacto quando não há aviso ativo. */
export const DashboardAnnouncementEmpty: React.FC<{ onOpenAll: () => void }> = ({
  onOpenAll,
}) => (
  <section
    aria-label="Avisos"
    className="animate-slide-up flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-800"
    style={{ animationDelay: "0.25s" }}
  >
    <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-ministral-900 text-ministral-gold dark:bg-ministral-gold/15">
      <Megaphone size={20} aria-hidden="true" />
    </div>
    <div className="min-w-0 flex-1">
      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
        Nenhum aviso ativo
      </h3>
      <p className="text-[13px] text-zinc-600 dark:text-zinc-300">
        Quando houver um aviso novo, ele aparece aqui.
      </p>
    </div>
    <button
      type="button"
      onClick={onOpenAll}
      className="inline-flex min-h-11 flex-shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold text-ministral-700 transition hover:bg-ministral-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ministral-gold dark:text-ministral-gold"
    >
      Ver avisos <ArrowRight size={16} aria-hidden="true" />
    </button>
  </section>
);
