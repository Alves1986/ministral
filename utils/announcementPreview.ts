/**
 * Utilitários puros para exibir avisos no dashboard sem despejar o texto cru:
 * links saem do corpo e viram botões, e a prévia fica em poucas linhas.
 */

export interface AnnouncementLink {
  url: string;
  label: string;
  isYoutube: boolean;
  isPlaylist: boolean;
}

const URL_REGEX = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[),.!?;:]+$/;

function cleanUrl(raw: string): string {
  return raw.replace(TRAILING_PUNCTUATION, "");
}

export function isYoutubeUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be" || host === "music.youtube.com";
  } catch {
    return false;
  }
}

export function isYoutubePlaylistUrl(url: string): boolean {
  if (!isYoutubeUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.pathname.includes("/playlist") || parsed.searchParams.has("list");
  } catch {
    return false;
  }
}

export function announcementLinkLabel(url: string): string {
  if (isYoutubePlaylistUrl(url)) return "Abrir playlist";
  if (isYoutubeUrl(url)) return "Abrir no YouTube";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return `Abrir link (${host})`;
  } catch {
    return "Abrir link";
  }
}

/** Extrai links únicos do texto (e o link externo formal, se houver). */
export function extractAnnouncementLinks(
  text: string,
  externalLink?: string | null,
): AnnouncementLink[] {
  const found: string[] = [];
  const push = (raw?: string | null) => {
    if (!raw) return;
    const url = cleanUrl(raw.trim());
    if (/^https?:\/\//i.test(url) && !found.includes(url)) found.push(url);
  };

  push(externalLink);
  for (const match of (text || "").match(URL_REGEX) || []) push(match);

  return found.map((url) => ({
    url,
    label: announcementLinkLabel(url),
    isYoutube: isYoutubeUrl(url),
    isPlaylist: isYoutubePlaylistUrl(url),
  }));
}

/** Remove URLs do corpo do texto, preservando quebras e emojis. */
export function stripAnnouncementLinks(text: string): string {
  return (text || "")
    .replace(URL_REGEX, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface AnnouncementPreview {
  preview: string;
  fullText: string;
  truncated: boolean;
}

/**
 * Prévia limpa do aviso: sem links crus, no máximo `maxLines` linhas
 * não vazias e `maxChars` caracteres. `truncated` indica se há mais texto
 * para expandir.
 */
export function buildAnnouncementPreview(
  text: string,
  maxLines = 3,
  maxChars = 240,
): AnnouncementPreview {
  const fullText = stripAnnouncementLinks(text);
  if (!fullText) return { preview: "", fullText, truncated: false };

  const lines = fullText.split("\n");
  const nonEmptyIndexes = lines
    .map((line, index) => (line.trim() ? index : -1))
    .filter((index) => index >= 0);

  let previewLines = lines;
  let truncated = false;
  if (nonEmptyIndexes.length > maxLines) {
    previewLines = lines.slice(0, nonEmptyIndexes[maxLines - 1] + 1);
    truncated = true;
  }

  let preview = previewLines.join("\n").trim();
  if (preview.length > maxChars) {
    const cut = preview.slice(0, maxChars);
    const lastSpace = cut.lastIndexOf(" ");
    preview = `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
    truncated = true;
  } else if (truncated) {
    preview = `${preview}…`;
  }

  return { preview, fullText, truncated };
}
