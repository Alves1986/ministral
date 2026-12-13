import React from "react";
import {
  AudioWaveform,
  Blocks,
  BookOpen,
  Car,
  ChefHat,
  ClipboardList,
  DoorOpen,
  Drama,
  Flame,
  Flower2,
  Footprints,
  Glasses,
  Globe,
  HandHeart,
  Heart,
  HeartHandshake,
  HeartPulse,
  Home,
  Lightbulb,
  Music,
  Projector,
  Shield,
  ShieldCheck,
  SprayCan,
  Users,
  Video,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  ministryMonogram,
  resolveMinistryIconKey,
  type MinistryIconKey,
} from "../utils/ministryIcon";

export const MINISTRY_ICON_COMPONENTS: Record<MinistryIconKey, LucideIcon> = {
  louvor: Music,
  midia: Video,
  projecao: Projector,
  som: AudioWaveform,
  iluminacao: Lightbulb,
  danca: Footprints,
  teatro: Drama,
  infantil: Blocks,
  adolescentes: Zap,
  jovens: Flame,
  mulheres: Flower2,
  homens: Shield,
  casais: Heart,
  idosos: Glasses,
  intercessao: HandHeart,
  recepcao: DoorOpen,
  diaconato: HeartHandshake,
  ensino: BookOpen,
  missoes: Globe,
  estacionamento: Car,
  limpeza: SprayCan,
  cozinha: ChefHat,
  celula: Home,
  secretaria: ClipboardList,
  tesouraria: Wallet,
  seguranca: ShieldCheck,
  visitacao: HeartPulse,
};

interface MinistryLike {
  label?: string | null;
  code?: string | null;
  icon?: string | null;
}

interface Props {
  ministry: MinistryLike;
  /** Tamanho do glifo em px. O tile acompanha proporcionalmente. */
  size?: number;
  /** Tile navy com ícone dourado (identidade Ministral) ou só o glifo. */
  tile?: boolean;
  className?: string;
}

/**
 * Ícone que representa o ministério: escolha manual, automático pelo
 * nome ou monograma com as iniciais. Tile navy + dourado nos cards;
 * sem tile no seletor compacto.
 */
export const MinistryIcon: React.FC<Props> = ({
  ministry,
  size = 22,
  tile = true,
  className = "",
}) => {
  const key = resolveMinistryIconKey(ministry);
  const Icon = key ? MINISTRY_ICON_COMPONENTS[key] : null;
  const label = ministry.label || "Ministério";

  const glyph = Icon ? (
    <Icon size={size} strokeWidth={2} aria-hidden="true" />
  ) : (
    <span
      aria-hidden="true"
      className="font-black tracking-wide leading-none"
      style={{ fontSize: Math.max(11, Math.round(size * 0.62)) }}
    >
      {ministryMonogram(ministry.label, ministry.code)}
    </span>
  );

  if (!tile) {
    return (
      <span role="img" aria-label={`Ícone do ministério ${label}`} className={`inline-flex items-center justify-center shrink-0 ${className}`}>
        {glyph}
      </span>
    );
  }

  const tileSize = Math.round(size * 2.1);
  return (
    <span
      role="img"
      aria-label={`Ícone do ministério ${label}`}
      className={`inline-flex items-center justify-center shrink-0 rounded-2xl bg-ministral-900 text-ministral-gold ring-1 ring-ministral-gold/30 shadow-sm ${className}`}
      style={{ width: tileSize, height: tileSize }}
    >
      {glyph}
    </span>
  );
};

/** Ícone solto por chave, para o seletor manual. */
export const MinistryIconGlyph: React.FC<{ iconKey: MinistryIconKey; size?: number }> = ({
  iconKey,
  size = 20,
}) => {
  const Icon = MINISTRY_ICON_COMPONENTS[iconKey] || Users;
  return <Icon size={size} strokeWidth={2} aria-hidden="true" />;
};
