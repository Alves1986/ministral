import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildPasswordResetLink,
  checkPasswordPolicy,
  hasPasswordRecoveryMarker,
  isSessionExpiredAuthError,
  isValidEmail,
  normalizeEmail,
  parsePasswordRecoveryLink,
  requestPasswordResetLink,
  resolvePasswordRecoveryOrigin,
  runPasswordRecoveryVerification,
  translateAuthError,
} from '../utils/passwordRecovery';
import type { SendEmailInput } from '../services/email/resend';
import {
  GENERIC_RESPONSE_MESSAGE,
  buildPasswordResetEmail,
  createPasswordResetHandler,
  readConfigFromEnv,
  type PasswordResetConfig,
} from '../api/auth/password-reset';

describe('política de senha (a mesma do Supabase Auth)', () => {
  it('aceita senha com 6+ caracteres, minúscula, maiúscula e número', () => {
    expect(checkPasswordPolicy('Senha1')).toEqual({
      minLength: true,
      hasLowercase: true,
      hasUppercase: true,
      hasNumber: true,
      isValid: true,
    });
  });

  it('rejeita cada regra faltante separadamente', () => {
    expect(checkPasswordPolicy('Se1').minLength).toBe(false);
    expect(checkPasswordPolicy('SENHA1').hasLowercase).toBe(false);
    expect(checkPasswordPolicy('senha1').hasUppercase).toBe(false);
    expect(checkPasswordPolicy('SenhaA').hasNumber).toBe(false);
    expect(checkPasswordPolicy('senha1').isValid).toBe(false);
    expect(checkPasswordPolicy('').isValid).toBe(false);
  });
});

describe('e-mail: normalização e formato', () => {
  it('normaliza trim + lowercase', () => {
    expect(normalizeEmail('  Maria@Igreja.ORG ')).toBe('maria@igreja.org');
  });

  it('valida formato sem revelar existência de conta', () => {
    expect(isValidEmail('maria@igreja.org')).toBe(true);
    expect(isValidEmail('maria@igreja')).toBe(false);
    expect(isValidEmail('sem-arroba')).toBe(false);
    expect(isValidEmail('a b@c.com')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });
});

describe('detecção do retorno do link de recuperação', () => {
  it('detecta pelo hash type=recovery do Supabase', () => {
    expect(
      hasPasswordRecoveryMarker({ hash: '#access_token=x&type=recovery' }),
    ).toBe(true);
  });

  it('detecta pela query ?recovery=1 (sobrevive à limpeza do hash)', () => {
    expect(hasPasswordRecoveryMarker({ search: '?recovery=1' })).toBe(true);
  });

  it('detecta pela flag da aba (reload depois que o hash sumiu)', () => {
    expect(hasPasswordRecoveryMarker({ storedFlag: '1' })).toBe(true);
  });

  it('não confunde abertura normal nem type diferente', () => {
    expect(hasPasswordRecoveryMarker({})).toBe(false);
    expect(hasPasswordRecoveryMarker({ hash: '#type=signup' })).toBe(false);
    expect(hasPasswordRecoveryMarker({ search: '?register=true' })).toBe(false);
    expect(hasPasswordRecoveryMarker({ storedFlag: null })).toBe(false);
  });
});

describe('tradução de erros do Supabase para pt-BR', () => {
  it('senha igual à anterior', () => {
    expect(
      translateAuthError(
        'New password should be different from the old password.',
        'same_password',
      ),
    ).toMatch(/diferente da senha atual/);
  });

  it('senha fraca cita a política real', () => {
    const msg = translateAuthError(
      'Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789.',
      'weak_password',
    );
    expect(msg).toMatch(/minúscula/);
    expect(msg).toMatch(/maiúscula/);
    expect(msg).toMatch(/número/);
  });

  it('sessão expirada pede novo link', () => {
    expect(translateAuthError('Auth session missing!')).toMatch(/novo link/);
    expect(isSessionExpiredAuthError('Auth session missing!')).toBe(true);
    expect(isSessionExpiredAuthError('JWT expired')).toBe(true);
    expect(isSessionExpiredAuthError('Invalid login credentials')).toBe(false);
  });

  it('link expirado (otp_expired)', () => {
    expect(
      translateAuthError('Email link is invalid or has expired', 'otp_expired'),
    ).toMatch(/expirou/);
  });

  it('erro desconhecido nunca vaza inglês cru para a tela', () => {
    const msg = translateAuthError('Some unexpected backend failure');
    expect(msg).not.toMatch(/unexpected/);
    expect(msg).toMatch(/Tente novamente/);
  });
});

describe('e-mail de recuperação (Resend)', () => {
  it('manda só o link, em pt-BR, com aviso de expiração e de ignorar', () => {
    const link = 'https://exemplo.supabase.co/auth/v1/verify?token=abc&type=recovery';
    const email = buildPasswordResetEmail(link);
    expect(email.subject).toMatch(/senha/i);
    expect(email.html).toContain('Criar nova senha');
    expect(email.html).toContain('tempo limitado');
    expect(email.html).toContain('ignore este e-mail');
    expect(email.text).toContain(link);
    expect(email.text).toContain('Se não foi você');
  });

  it('escapa o link no HTML', () => {
    const email = buildPasswordResetEmail('https://x.test/?a=1&b="2"');
    expect(email.html).toContain('a=1&amp;b=&quot;2&quot;');
    expect(email.html).not.toContain('b="2"');
  });
});

// --- Handler POST /api/auth/password-reset (com dependências falsas) ---

const fullConfig: PasswordResetConfig = {
  supabaseUrl: 'https://exemplo.supabase.co',
  serviceRoleKey: 'chave-de-teste',
  resendApiKey: 'resend-de-teste',
  authAppOrigin: '',
};

function mockRes() {
  const res: {
    statusCode: number;
    body: unknown;
    status: (code: number) => typeof res;
    json: (payload: unknown) => typeof res;
    end: () => typeof res;
  } = {
    statusCode: 0,
    body: undefined,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
}

function mockReq(email: unknown, ip = '203.0.113.10') {
  return {
    method: 'POST',
    body: { email },
    headers: { 'x-forwarded-for': ip },
    socket: {},
  };
}

describe('handler de redefinição de senha', () => {
  it('conta existente: envia pelo Resend e responde genérico, sem o link', async () => {
    const actionLink = 'https://exemplo.supabase.co/auth/v1/verify?token=segredo&type=recovery';
    const generateRecoveryLink = vi.fn(async () => ({ actionLink, hashedToken: 'hash-do-token', errorMessage: null }));
    const sendEmail = vi.fn(async (_input: SendEmailInput) => ({ error: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink,
      sendEmail,
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('  Maria@Igreja.ORG '), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_RESPONSE_MESSAGE });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
    // redirectTo sai da origem canônica do app (só importa no fallback)
    expect(generateRecoveryLink).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'maria@igreja.org',
        redirectTo: 'https://ministral.app/redefinir-senha',
      }),
    );
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe('maria@igreja.org');
    // O e-mail leva o link direto do app com token_hash, NUNCA o
    // action_link do Supabase (GET que consome o token antes de abrir).
    expect(sent.text).toContain(
      'https://ministral.app/redefinir-senha?token_hash=hash-do-token&type=recovery',
    );
    expect(sent.text).not.toContain(actionLink);
    expect(sent.html).not.toContain('auth/v1/verify');
  });

  it('usuário inexistente: mesma resposta genérica e nenhum e-mail enviado', async () => {
    const sendEmail = vi.fn(async () => ({ error: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink: async () => ({
        actionLink: null,
        hashedToken: null,
        errorMessage: 'User not found',
      }),
      sendEmail,
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('ninguem@igreja.org'), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_RESPONSE_MESSAGE });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sem configuração no servidor: 503 genérico igual para todos', async () => {
    const generateRecoveryLink = vi.fn(async () => ({ actionLink: 'x', hashedToken: 'h', errorMessage: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => ({ ...fullConfig, resendApiKey: '' }),
      generateRecoveryLink,
      sendEmail: async () => ({ error: null }),
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('maria@igreja.org'), res);

    expect(res.statusCode).toBe(503);
    expect(JSON.stringify(res.body)).not.toMatch(/RESEND|SUPABASE|chave/i);
    expect(generateRecoveryLink).not.toHaveBeenCalled();
  });

  it('e-mail malformado: 400 em pt-BR, sem gerar link', async () => {
    const generateRecoveryLink = vi.fn(async () => ({ actionLink: 'x', hashedToken: 'h', errorMessage: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink,
      sendEmail: async () => ({ error: null }),
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('nao-e-email'), res);

    expect(res.statusCode).toBe(400);
    expect(generateRecoveryLink).not.toHaveBeenCalled();
  });

  it('rate limit: depois do limite, continua genérico e para de gerar link', async () => {
    const generateRecoveryLink = vi.fn(async () => ({
      actionLink: 'https://exemplo.supabase.co/verify?token=x',
      hashedToken: 'hash-x',
      errorMessage: null,
    }));
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink,
      sendEmail: async () => ({ error: null }),
      logError: () => {},
    });

    for (let i = 0; i < 5; i += 1) {
      const res = mockRes();
      await handler(mockReq('maria@igreja.org'), res);
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ message: GENERIC_RESPONSE_MESSAGE });
    }
    // Limite de 3 pedidos por e-mail+IP na janela; os demais nem geram link.
    expect(generateRecoveryLink).toHaveBeenCalledTimes(3);
  });

  it('método diferente de POST: 405', async () => {
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink: async () => ({ actionLink: null, hashedToken: null, errorMessage: null }),
      sendEmail: async () => ({ error: null }),
      logError: () => {},
    });
    const res = mockRes();
    await handler({ method: 'GET', body: {}, headers: {}, socket: {} }, res);
    expect(res.statusCode).toBe(405);
  });
});


describe('link novo /redefinir-senha?token_hash (falha real de 22/12)', () => {
  it('monta o link direto do app a partir do hashed_token', () => {
    expect(buildPasswordResetLink('https://ministral.app/', 'abc123')).toBe(
      'https://ministral.app/redefinir-senha?token_hash=abc123&type=recovery',
    );
  });

  it('interpreta a rota nova e extrai o token_hash', () => {
    const link = parsePasswordRecoveryLink({
      pathname: '/redefinir-senha',
      search: '?token_hash=abc123&type=recovery',
    });
    expect(link).toEqual({ isRecovery: true, tokenHash: 'abc123', type: 'recovery' });
    expect(hasPasswordRecoveryMarker({ pathname: '/redefinir-senha' })).toBe(true);
  });

  it('mantém compatibilidade com o legado ?recovery=1 e hash', () => {
    expect(parsePasswordRecoveryLink({ pathname: '/', search: '?recovery=1' })).toEqual({
      isRecovery: true,
      tokenHash: null,
      type: null,
    });
    expect(
      parsePasswordRecoveryLink({ pathname: '/', hash: '#access_token=x&type=recovery' })
        .isRecovery,
    ).toBe(true);
    expect(parsePasswordRecoveryLink({ pathname: '/' }).isRecovery).toBe(false);
  });

  it('encerra a sessão antiga (local) ANTES de validar o token, uma vez só', async () => {
    const order: string[] = [];
    const signOutLocal = vi.fn(async () => {
      order.push('signOutLocal');
    });
    const verifyOtp = vi.fn(async () => {
      order.push('verifyOtp');
      return { data: { user: { email: 'suporte@ministral.app' } }, error: null };
    });

    // StrictMode/remount: duas chamadas, uma validação.
    const [first, second] = await Promise.all([
      runPasswordRecoveryVerification('token-unico-1', { signOutLocal, verifyOtp }),
      runPasswordRecoveryVerification('token-unico-1', { signOutLocal, verifyOtp }),
    ]);
    const third = await runPasswordRecoveryVerification('token-unico-1', {
      signOutLocal,
      verifyOtp,
    });

    expect(order).toEqual(['signOutLocal', 'verifyOtp']);
    expect(signOutLocal).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'token-unico-1', type: 'recovery' });
    expect(first).toEqual({
      ok: true,
      email: 'suporte@ministral.app',
      errorMessage: null,
      errorCode: null,
    });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it('token expirado: resultado de erro traduzível, sem sessão nova', async () => {
    const result = await runPasswordRecoveryVerification('token-expirado-1', {
      signOutLocal: async () => {},
      verifyOtp: async () => ({
        data: null,
        error: { message: 'Email link is invalid or has expired', code: 'otp_expired' },
      }),
    });
    expect(result.ok).toBe(false);
    expect(translateAuthError(result.errorMessage, result.errorCode || undefined)).toMatch(
      /expirou/,
    );
  });

  it('expirado oferece pedir novo link pelo endpoint, com resposta genérica', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: GENERIC_RESPONSE_MESSAGE }),
    }));
    const result = await requestPasswordResetLink(
      '  Suporte@Ministral.APP ',
      fetchFn as unknown as typeof fetch,
    );
    expect(result.ok).toBe(true);
    expect(result.message).toBe(GENERIC_RESPONSE_MESSAGE);
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/auth/password-reset',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'suporte@ministral.app' }),
      }),
    );
  });

  it('fallback: sem hashed_token, usa o action_link legado e loga sem segredo', async () => {
    const actionLink = 'https://exemplo.supabase.co/auth/v1/verify?token=segredo-do-token&type=recovery';
    const logs: string[] = [];
    const sendEmail = vi.fn(async (_input: SendEmailInput) => ({ error: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => fullConfig,
      generateRecoveryLink: async () => ({ actionLink, hashedToken: null, errorMessage: null }),
      sendEmail,
      logError: (message: string) => logs.push(message),
    });
    const res = mockRes();
    await handler(mockReq('maria@igreja.org'), res);
    expect(res.statusCode).toBe(200);
    expect(sendEmail.mock.calls[0][0].text).toContain(actionLink);
    expect(logs.join(' ')).toMatch(/hashed_token ausente/);
    expect(logs.join(' ')).not.toContain('segredo-do-token');
    expect(logs.join(' ')).not.toContain('maria@igreja.org');
  });
});

describe('origem do link de recuperação (APP_ORIGIN de vendas não vaza)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('APP_ORIGIN/APP_DOMAIN de vendas são ignorados: vale o canônico', () => {
    expect(
      resolvePasswordRecoveryOrigin({
        appOrigin: 'https://vendas.ministral.app',
        appDomain: 'vendas.ministral.app',
      }),
    ).toBe('https://ministral.app');
    expect(resolvePasswordRecoveryOrigin()).toBe('https://ministral.app');
    expect(resolvePasswordRecoveryOrigin({ authAppOrigin: '' })).toBe(
      'https://ministral.app',
    );
  });

  it('override AUTH_APP_ORIGIN https válido é respeitado (só a origem)', () => {
    expect(
      resolvePasswordRecoveryOrigin({ authAppOrigin: 'https://app.exemplo.com/' }),
    ).toBe('https://app.exemplo.com');
    expect(
      resolvePasswordRecoveryOrigin({
        authAppOrigin: 'https://app.exemplo.com:8443/caminho?x=1#frag',
      }),
    ).toBe('https://app.exemplo.com:8443');
  });

  it('override inválido, http ou com credenciais cai no canônico', () => {
    for (const bad of [
      'http://ministral.app',
      'ministral.app',
      'não é url',
      'https://usuario:senha@app.exemplo.com',
      'javascript:alert(1)',
    ]) {
      expect(resolvePasswordRecoveryOrigin({ authAppOrigin: bad })).toBe(
        'https://ministral.app',
      );
    }
  });

  it('com APP_ORIGIN de vendas no ambiente, o link continua ministral.app', async () => {
    vi.stubEnv('APP_ORIGIN', 'https://vendas.ministral.app');
    vi.stubEnv('APP_DOMAIN', 'vendas.ministral.app');
    vi.stubEnv('AUTH_APP_ORIGIN', '');
    const config = {
      ...readConfigFromEnv(),
      supabaseUrl: 'https://exemplo.supabase.co',
      serviceRoleKey: 'chave-de-teste',
      resendApiKey: 'resend-de-teste',
    };
    const generateRecoveryLink = vi.fn(async () => ({
      actionLink: 'https://exemplo.supabase.co/auth/v1/verify?token=x&type=recovery',
      hashedToken: 'hash-do-token',
      errorMessage: null,
    }));
    const sendEmail = vi.fn(async (_input: SendEmailInput) => ({ error: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => config,
      generateRecoveryLink,
      sendEmail,
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('maria@igreja.org'), res);

    expect(res.statusCode).toBe(200);
    expect(generateRecoveryLink).toHaveBeenCalledWith(
      expect.objectContaining({
        redirectTo: 'https://ministral.app/redefinir-senha',
      }),
    );
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.text).toContain(
      'https://ministral.app/redefinir-senha?token_hash=hash-do-token&type=recovery',
    );
    expect(sent.text).not.toContain('vendas.ministral.app');
    expect(sent.html).not.toContain('vendas.ministral.app');
  });

  it('AUTH_APP_ORIGIN válido no ambiente troca a origem do link', async () => {
    vi.stubEnv('APP_ORIGIN', 'https://vendas.ministral.app');
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://app.exemplo.com');
    const config = {
      ...readConfigFromEnv(),
      supabaseUrl: 'https://exemplo.supabase.co',
      serviceRoleKey: 'chave-de-teste',
      resendApiKey: 'resend-de-teste',
    };
    const generateRecoveryLink = vi.fn(async () => ({
      actionLink: null,
      hashedToken: 'hash-do-token',
      errorMessage: null,
    }));
    const sendEmail = vi.fn(async (_input: SendEmailInput) => ({ error: null }));
    const handler = createPasswordResetHandler({
      getConfig: () => config,
      generateRecoveryLink,
      sendEmail,
      logError: () => {},
    });

    const res = mockRes();
    await handler(mockReq('maria@igreja.org'), res);

    expect(generateRecoveryLink).toHaveBeenCalledWith(
      expect.objectContaining({
        redirectTo: 'https://app.exemplo.com/redefinir-senha',
      }),
    );
    expect(sendEmail.mock.calls[0][0].text).toContain(
      'https://app.exemplo.com/redefinir-senha?token_hash=hash-do-token&type=recovery',
    );
  });
});
