// Central place for configuration. See .env.example for what each value is.
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
};

/** Without Supabase settings the app runs in demo mode: no login, sample data kept in memory. */
export const isDemoMode = !env.supabaseUrl || !env.supabaseKey;
export const isAiEnabled = Boolean(env.anthropicKey);
