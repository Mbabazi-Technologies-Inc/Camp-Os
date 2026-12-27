// Which credentials the app has. Referenced statically so Next can inline the
// NEXT_PUBLIC_* values into the client bundle.

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function isOpenAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

// Camps can forward email in once there's an inbound domain, the mail provider's
// password, and server access to the database.
export function isInboundConfigured(): boolean {
  return Boolean(
    process.env.INBOUND_DOMAIN &&
      process.env.INBOUND_SECRET &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      isSupabaseConfigured()
  );
}

// Server access to the real database, for jobs that run with nobody signed in.
export function isServerStoreConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY && isSupabaseConfigured());
}

// Notifications with the app closed. The two keys are free and made once (see .env.example).
export function isPushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && isServerStoreConfigured());
}

// Billing is on only when Stripe is fully set up. Without it (demo mode, CI,
// a fresh deploy) the billing page says so and nothing is gated.
export function isStripeConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      process.env.STRIPE_PRICE_ID &&
      process.env.STRIPE_WEBHOOK_SECRET &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      isSupabaseConfigured()
  );
}
