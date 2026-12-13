import { describe, expect, it } from "vitest";
import {
  announcementLinkLabel,
  buildAnnouncementPreview,
  extractAnnouncementLinks,
  stripAnnouncementLinks,
} from "../utils/announcementPreview";

const PLAYLIST =
  "https://youtube.com/playlist?list=PLO9FGrukAqYY&si=-VbNKoVLxUFKwxE";

describe("extractAnnouncementLinks", () => {
  it("extrai playlist do YouTube do meio do texto", () => {
    const links = extractAnnouncementLinks(`Segue a play 🙏\n${PLAYLIST}`);
    expect(links).toHaveLength(1);
    expect(links[0].url).toBe(PLAYLIST);
    expect(links[0].isYoutube).toBe(true);
    expect(links[0].isPlaylist).toBe(true);
    expect(links[0].label).toBe("Abrir playlist");
  });

  it("inclui link externo formal sem duplicar", () => {
    const links = extractAnnouncementLinks(`Veja ${PLAYLIST}`, PLAYLIST);
    expect(links).toHaveLength(1);
  });

  it("remove pontuação final grudada na URL", () => {
    const links = extractAnnouncementLinks("Acesse (https://exemplo.com/pagina).");
    expect(links[0].url).toBe("https://exemplo.com/pagina");
    expect(links[0].label).toBe("Abrir link (exemplo.com)");
  });

  it("rotula vídeo do YouTube e link comum", () => {
    expect(announcementLinkLabel("https://youtu.be/abcdefghijk")).toBe(
      "Abrir no YouTube",
    );
    expect(announcementLinkLabel("https://www.google.com/forms")).toBe(
      "Abrir link (google.com)",
    );
  });
});

describe("buildAnnouncementPreview", () => {
  it("limita a prévia a 3 linhas, sem link cru e com emojis preservados", () => {
    const text = [
      "Boa noite, paz do senhor!",
      "Segue a play de domingo 🙏🎸",
      "Nada se compara (C)",
      "Até que o senhor venha (C)",
      "Encontramos às 17:30h.",
      PLAYLIST,
    ].join("\n");
    const { preview, fullText, truncated } = buildAnnouncementPreview(text);
    expect(truncated).toBe(true);
    expect(preview).toContain("Boa noite");
    expect(preview).toContain("🙏🎸");
    expect(preview).not.toContain("youtube.com");
    expect(preview).not.toContain("Até que o senhor venha");
    expect(fullText).toContain("Encontramos às 17:30h.");
    expect(fullText).not.toContain("http");
  });

  it("aviso curto não é truncado", () => {
    const { preview, truncated } = buildAnnouncementPreview("Ensaio sábado às 15h.");
    expect(preview).toBe("Ensaio sábado às 15h.");
    expect(truncated).toBe(false);
  });

  it("aviso só com link fica sem corpo e sem expansão", () => {
    const { preview, fullText, truncated } = buildAnnouncementPreview(PLAYLIST);
    expect(preview).toBe("");
    expect(fullText).toBe("");
    expect(truncated).toBe(false);
  });

  it("corta texto longo de uma linha só", () => {
    const { preview, truncated } = buildAnnouncementPreview("palavra ".repeat(80));
    expect(truncated).toBe(true);
    expect(preview.length).toBeLessThanOrEqual(245);
    expect(preview.endsWith("…")).toBe(true);
  });
});

describe("stripAnnouncementLinks", () => {
  it("preserva quebras de linha ao remover a URL", () => {
    expect(stripAnnouncementLinks(`Linha um\n${PLAYLIST}\nLinha dois`)).toBe(
      "Linha um\n\nLinha dois",
    );
  });
});
