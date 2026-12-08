// Central place for configuration. See .env.example for what each value is.
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  resendKey: process.env.RESEND_API_KEY ?? "",
  // Placeholder sender until SMB verifies a sending domain (docs/DECISIONS.md, P0-7).
  emailFrom: process.env.EMAIL_FROM || "Start My Business <no-reply@example.com>",
  staffEmail: process.env.SMB_STAFF_EMAIL ?? "",
};

/** Without Supabase settings the app runs in demo mode: no login, sample data kept in memory. */
export const isDemoMode = !env.supabaseUrl || !env.supabaseKey;
export const isAiEnabled = Boolean(env.anthropicKey);
/** Without a Resend key, emails are written to the server log and the staff outbox instead. */
export const isEmailEnabled = Boolean(env.resendKey);
