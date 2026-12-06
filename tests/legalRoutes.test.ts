import React from 'react';
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import * as LegalModule from '../components/LegalDocuments';

describe('Rotas Públicas Diretas: /privacidade e /termos', () => {
  describe('resolveLegalDocFromUrl', () => {
    it('deve resolver /privacidade e variações para privacy', () => {
      const resolveLegalDocFromUrl = (LegalModule as any).resolveLegalDocFromUrl;
      expect(typeof resolveLegalDocFromUrl).toBe('function');
      expect(resolveLegalDocFromUrl('/privacidade', '')).toBe('privacy');
      expect(resolveLegalDocFromUrl('/privacidade/', '')).toBe('privacy');
      expect(resolveLegalDocFromUrl('/privacy', '')).toBe('privacy');
      expect(resolveLegalDocFromUrl('/', '?doc=privacy')).toBe('privacy');
      expect(resolveLegalDocFromUrl('/', '?doc=privacidade')).toBe('privacy');
    });

    it('deve resolver /termos e variações para terms', () => {
      const resolveLegalDocFromUrl = (LegalModule as any).resolveLegalDocFromUrl;
      expect(typeof resolveLegalDocFromUrl).toBe('function');
      expect(resolveLegalDocFromUrl('/termos', '')).toBe('terms');
      expect(resolveLegalDocFromUrl('/termos/', '')).toBe('terms');
      expect(resolveLegalDocFromUrl('/terms', '')).toBe('terms');
      expect(resolveLegalDocFromUrl('/', '?doc=terms')).toBe('terms');
      expect(resolveLegalDocFromUrl('/', '?doc=termos')).toBe('terms');
    });

    it('deve retornar null para rotas comuns do aplicativo', () => {
      const resolveLegalDocFromUrl = (LegalModule as any).resolveLegalDocFromUrl;
      expect(typeof resolveLegalDocFromUrl).toBe('function');
      expect(resolveLegalDocFromUrl('/', '')).toBeNull();
      expect(resolveLegalDocFromUrl('/', '?invite=abc-123')).toBeNull();
    });
  });

  describe('LegalStandalonePage (Renderização React)', () => {
    it('deve renderizar a Política de Privacidade com cláusula Google Limited Use e alternar para Termos', () => {
      const LegalStandalonePage = (LegalModule as any).LegalStandalonePage;
      expect(typeof LegalStandalonePage).toBe('function');

      render(React.createElement(LegalStandalonePage, { initialType: 'privacy' }));

      expect(screen.getByRole('heading', { name: /Política de Privacidade/i })).toBeInTheDocument();
      expect(screen.getByText(/Dados do Google \(Limited Use Policy\)/i)).toBeInTheDocument();

      const termsTab = screen.getByRole('button', { name: /Termos de Uso/i });
      fireEvent.click(termsTab);

      expect(screen.getByRole('heading', { name: /Termos de Uso/i })).toBeInTheDocument();
      expect(screen.getByText(/1\. Aceitação dos Termos/i)).toBeInTheDocument();
    });
  });

  describe('Arquivos Estáticos e Rewrites Vercel (Compatibilidade Google OAuth Crawler)', () => {
    it('deve possuir páginas HTML públicas /privacidade.html e /termos.html e rewrites no vercel.json', () => {
      const rootDir = path.resolve(__dirname, '..');
      const privHtml = fs.readFileSync(path.join(rootDir, 'public', 'privacidade.html'), 'utf8');
      const termsHtml = fs.readFileSync(path.join(rootDir, 'public', 'termos.html'), 'utf8');
      const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
      const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

      expect(privHtml).toContain('Política de Privacidade');
      expect(privHtml).toContain('developers.google.com/terms/api-services-user-data-policy');
      expect(termsHtml).toContain('Termos de Uso');

      expect(indexHtml).toContain('https://ministral.app/privacidade');
      expect(indexHtml).toContain('https://ministral.app/termos');

      const sources = (vercelJson.rewrites || []).map((r: any) => r.source);
      expect(sources).toContain('/privacidade');
      expect(sources).toContain('/termos');
    });
  });
});
