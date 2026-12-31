export interface SignUpInput {
  displayName: string;
  email: string;
  password: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateDisplayName(rawName: string): ValidationResult<string> {
  const cleaned = (rawName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { ok: false, error: 'يرجى كتابة الاسم الكامل.' };
  }
  if (cleaned.length < 2) {
    return { ok: false, error: 'يجب أن يتكون الاسم من حرفين على الأقل.' };
  }
  if (cleaned.length > 80) {
    return { ok: false, error: 'الاسم طويل جداً (الحد الأقصى ٨٠ حرفاً).' };
  }
  return { ok: true, data: cleaned };
}

export function validateEmailAddress(rawEmail: string): ValidationResult<string> {
  const cleaned = (rawEmail || '').trim().toLowerCase();
  if (!cleaned) {
    return { ok: false, error: 'يرجى إدخال البريد الإلكتروني.' };
  }
  if (cleaned.length > 160 || !EMAIL_REGEX.test(cleaned)) {
    return { ok: false, error: 'صيغة البريد الإلكتروني غير صحيحة.' };
  }
  return { ok: true, data: cleaned };
}

export function validatePassword(rawPassword: string): ValidationResult<string> {
  const password = rawPassword || '';
  if (!password.trim()) {
    return { ok: false, error: 'يرجى إدخال كلمة المرور.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'يجب أن تتكون كلمة المرور من ٦ أحرف على الأقل.' };
  }
  if (password.length > 128) {
    return { ok: false, error: 'كلمة المرور طويلة جداً.' };
  }
  return { ok: true, data: password };
}

export function validateSignUpInput(input: SignUpInput): ValidationResult<SignUpInput> {
  const nameRes = validateDisplayName(input.displayName);
  if (!nameRes.ok) return nameRes;

  const emailRes = validateEmailAddress(input.email);
  if (!emailRes.ok) return emailRes;

  const passRes = validatePassword(input.password);
  if (!passRes.ok) return passRes;

  return {
    ok: true,
    data: {
      displayName: nameRes.data,
      email: emailRes.data,
      password: passRes.data,
    },
  };
}

export function validateSignInInput(input: SignInInput): ValidationResult<SignInInput> {
  const emailRes = validateEmailAddress(input.email);
  if (!emailRes.ok) return emailRes;

  if (!input.password) {
    return { ok: false, error: 'يرجى إدخال كلمة المرور.' };
  }

  return {
    ok: true,
    data: {
      email: emailRes.data,
      password: input.password,
    },
  };
}

export function mapFirebaseAuthErrorArabic(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const hay = `${code} ${msg}`.toLowerCase();

  if (hay.includes('email-already-in-use')) {
    return 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول بدلاً من ذلك.';
  }
  if (hay.includes('invalid-email')) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (hay.includes('weak-password')) {
    return 'كلمة المرور ضعيفة، يجب أن تحتوي على ٦ أحرف على الأقل.';
  }
  if (
    hay.includes('invalid-credential') ||
    hay.includes('wrong-password') ||
    hay.includes('user-not-found')
  ) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (hay.includes('too-many-requests')) {
    return 'تم إجراء محاولات كثيرة مؤخراً، يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
  }
  if (hay.includes('operation-not-allowed') || hay.includes('admin-restricted-operation')) {
    return 'ميزة التسجيل بالبريد الإلكتروني وكلمة المرور غير مفعّلة بعد في إعدادات Firebase Authentication.';
  }
  if (hay.includes('network-request-failed')) {
    return 'تعذّر الاتصال بالإنترنت، يرجى التحقق من الشبكة والمحاولة مجدداً.';
  }
  if (hay.includes('popup-closed-by-user') || hay.includes('cancelled-popup-request')) {
    return 'تم إلغاء نافذة تسجيل الدخول.';
  }
  if (hay.includes('user-disabled')) {
    return 'تم تعطيل هذا الحساب مؤقتاً.';
  }
  return 'تعذّر إتمام العملية حالياً، يرجى المحاولة مرة أخرى.';
}
