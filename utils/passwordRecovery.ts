// utils/passwordRecovery.ts
// Regras compartilhadas do fluxo de redefinição de senha (cliente e servidor).
// A política abaixo espelha a configurada no Supabase Auth do Ministral:
// mínimo de 6 caracteres, com letra minúscula, letra maiúscula e número.
// Se a política mudar no painel do Supabase, atualize aqui também —
// é este arquivo que alimenta o checklist da tela de nova senha.

export const PASSWORD_MIN_LENGTH = 6;

/** Flag (sessionStorage) que mantém a tela de nova senha aberta em reload. */
export const PASSWORD_RECOVERY_FLAG_KEY = 'ministral:password-recovery';

export interface PasswordPolicyResult {
  minLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  isValid: boolean;
}

export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  const minLength = password.length >= PASSWORD_MIN_LENGTH;
  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  return {
    minLength,
    hasLowercase,
    hasUppercase,
    hasNumber,
    isValid: minLength && hasLowercase && hasUppercase && hasNumber,
  };
}

/** Itens do checklist exibido na tela de nova senha, na ordem de exibição. */
export const PASSWORD_POLICY_RULES: ReadonlyArray<{
  key: keyof Omit<PasswordPolicyResult, 'isValid'>;
  label: string;
}> = [
  { key: 'minLength', label: `Pelo menos ${PASSWORD_MIN_LENGTH} caracteres` },
  { key: 'hasLowercase', label: 'Uma letra minúscula (a-z)' },
  { key: 'hasUppercase', label: 'Uma letra maiúscula (A-Z)' },
  { key: 'hasNumber', label: 'Um número (0-9)' },
];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  // Validação de formato (não de existência): algo@dominio.tld, sem espaços.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

/**
 * Detecta se a abertura atual é um retorno de link de recuperação de senha.
 * Cobre o hash do Supabase (type=recovery), a query que nós mesmos colocamos
 * no redirectTo (?recovery=1, que sobrevive à limpeza do hash pelo cliente
 * do Supabase) e a flag persistida na aba (reload depois que o hash sumiu).
 */
export function hasPasswordRecoveryMarker(input: {
  hash?: string;
  search?: string;
  storedFlag?: string | null;
}): boolean {
  if (input.storedFlag === '1') return true;
  const hash = input.hash || '';
  if (/(^|[#&])type=recovery(&|$)/.test(hash)) return true;
  const search = input.search || '';
  try {
    return new URLSearchParams(search).get('recovery') === '1';
  } catch {
    return false;
  }
}

/** Erros de sessão expirada/ausente pedem um novo link, não nova tentativa. */
export function isSessionExpiredAuthError(message: string, code?: string): boolean {
  const haystack = `${code || ''} ${message || ''}`.toLowerCase();
  return (
    haystack.includes('session_not_found') ||
    haystack.includes('auth session missing') ||
    haystack.includes('session missing') ||
    haystack.includes('jwt expired') ||
    haystack.includes('token has expired') ||
    haystack.includes('refresh_token_not_found') ||
    haystack.includes('invalid refresh token')
  );
}

/**
 * Traduz os erros conhecidos do Supabase Auth para pt-BR.
 * Nunca devolve a mensagem crua em inglês para a tela: o que não for
 * reconhecido vira uma mensagem genérica em português.
 */
export function translateAuthError(
  message: string | undefined | null,
  code?: string,
): string {
  const raw = (message || '').trim();
  const haystack = `${code || ''} ${raw}`.toLowerCase();

  if (
    haystack.includes('same_password') ||
    haystack.includes('different from the old password') ||
    haystack.includes('should be different')
  ) {
    return 'A nova senha precisa ser diferente da senha atual. Escolha outra senha.';
  }

  if (
    haystack.includes('weak_password') ||
    haystack.includes('password should contain') ||
    haystack.includes('password should be at least') ||
    haystack.includes('password is too weak')
  ) {
    return `Senha fraca: use pelo menos ${PASSWORD_MIN_LENGTH} caracteres, com letra minúscula, letra maiúscula e número.`;
  }

  if (isSessionExpiredAuthError(raw, code)) {
    return 'Sua sessão de recuperação expirou. Peça um novo link de redefinição de senha.';
  }

  if (
    haystack.includes('otp_expired') ||
    haystack.includes('email link is invalid or has expired') ||
    haystack.includes('link is invalid or has expired')
  ) {
    return 'Este link de recuperação expirou ou já foi usado. Peça um novo link.';
  }

  if (
    haystack.includes('over_email_send_rate_limit') ||
    haystack.includes('email rate limit') ||
    haystack.includes('rate limit') ||
    haystack.includes('you can only request this after')
  ) {
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
  }

  if (
    haystack.includes('invalid login credentials') ||
    haystack.includes('invalid_credentials')
  ) {
    return 'E-mail ou senha incorretos. Confira os dados e tente novamente.';
  }

  if (haystack.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada.';
  }

  if (
    haystack.includes('failed to fetch') ||
    haystack.includes('network') ||
    haystack.includes('fetch failed')
  ) {
    return 'Erro de conexão. Verifique sua internet e tente novamente.';
  }

  return 'Não foi possível concluir agora. Tente novamente em instantes.';
}
