/**
 * A janela é persistida no formato ISO com `Z` para manter o horário digitado
 * como horário de parede em America/Sao_Paulo (ex.: 21:00 digitado é 21:00
 * em Brasília, independente do fuso do navegador do membro).
 * Por isso, não usamos `new Date(iso)` diretamente: isso converteria
 * 21:00Z para 18:00 no horário de Brasília.
 */
export const AVAILABILITY_TIME_ZONE = 'America/Sao_Paulo';

export interface AvailabilityWallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Extrai data+hora de parede do valor salvo, sem conversão de fuso. */
export function parseAvailabilityWallTime(
  value?: string | null,
): AvailabilityWallTime | null {
  if (!value || value.includes('1970')) return null;

  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour ?? 0),
    minute: Number(minute ?? 0),
  };
}

/** Offset (ms) de um fuso em um instante: parede = UTC + offset. */
function timeZoneOffsetMs(timeZone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Converte horário de parede em America/Sao_Paulo para o instante real. */
export function availabilityWallTimeToInstant(wall: AvailabilityWallTime): Date {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  const offset = timeZoneOffsetMs(AVAILABILITY_TIME_ZONE, new Date(guess));
  return new Date(guess - offset);
}

/**
 * Instante real correspondente ao valor salvo (horário de parede em
 * America/Sao_Paulo). Comparar com `new Date()` funciona em qualquer fuso.
 */
export function parseAvailabilityWindowDate(value?: string | null): Date | null {
  const wall = parseAvailabilityWallTime(value);
  if (wall) return availabilityWallTimeToInstant(wall);
  if (!value || value.includes('1970')) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Valor salvo -> valor do input datetime-local, preservando a hora digitada. */
export function toAvailabilityWindowInput(value?: string | null): string {
  const wall = parseAvailabilityWallTime(value);
  if (!wall) return '';
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}`;
}

/** Input datetime-local -> valor salvo (horário de parede, sem conversão). */
export function fromAvailabilityWindowInput(localString: string): string {
  if (!localString) return '';
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localString)
    ? `${localString}:00.000Z`
    : localString;
}

/** "14/12" e "23:59" do horário de parede salvo, em qualquer fuso. */
export function formatAvailabilityWallDate(value?: string | null): string | null {
  const wall = parseAvailabilityWallTime(value);
  return wall ? `${pad(wall.day)}/${pad(wall.month)}` : null;
}

export function formatAvailabilityWallTime(value?: string | null): string | null {
  const wall = parseAvailabilityWallTime(value);
  return wall ? `${pad(wall.hour)}:${pad(wall.minute)}` : null;
}

function wallDateKey(wall: AvailabilityWallTime): string {
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}`;
}

/** Data de parede (America/Sao_Paulo) de um instante, deslocada em dias. */
function saoPauloDateKey(instant: Date, addDays = 0): string {
  const shifted = new Date(instant.getTime() + addDays * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: AVAILABILITY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export interface AvailabilityDeadlineInfo {
  expired: boolean;
  isUrgent: boolean;
  text: string;
}

/**
 * Texto do prazo da aba de ausências. "Hoje"/"amanhã" saem da data de
 * fechamento comparada ao dia atual em America/Sao_Paulo — nunca de
 * "faltam menos de 24h" (fechar amanhã às 21h não é "encerra hoje").
 */
export function getAvailabilityDeadlineInfo(
  end?: string | null,
  now = new Date(),
): AvailabilityDeadlineInfo | null {
  const wall = parseAvailabilityWallTime(end);
  const endInstant = parseAvailabilityWindowDate(end);
  if (!wall || !endInstant) return null;

  const diffMs = endInstant.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { expired: true, isUrgent: false, text: 'Prazo encerrado' };
  }

  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);
  const time = formatAvailabilityWallTime(end);
  const endKey = wallDateKey(wall);

  let text: string;
  if (endKey === saoPauloDateKey(now)) {
    text = `Atenção: o prazo encerra hoje às ${time}!`;
  } else if (endKey === saoPauloDateKey(now, 1)) {
    text = `Atenção: o prazo encerra amanhã às ${time}!`;
  } else {
    text = `Prazo para envio: encerra em ${formatAvailabilityWallDate(end)} às ${time} (${diffDays}d ${diffHours % 24}h restantes)`;
  }

  return { expired: false, isUrgent: diffHours <= 48, text };
}

export function isAvailabilityWindowOpen(
  start?: string | null,
  end?: string | null,
  now = new Date(),
): boolean {
  return getAvailabilityWindowState(start, end, now) === 'open';
}

export type AvailabilityWindowState = 'not_started' | 'open' | 'closed';

export function getAvailabilityWindowState(
  start?: string | null,
  end?: string | null,
  now = new Date(),
): AvailabilityWindowState {
  if (start?.includes('1970') || end?.includes('1970')) return 'closed';

  const startDate = parseAvailabilityWindowDate(start);
  const endDate = parseAvailabilityWindowDate(end);

  if (startDate && now < startDate) return 'not_started';
  if (endDate && now > endDate) return 'closed';
  return 'open';
}
