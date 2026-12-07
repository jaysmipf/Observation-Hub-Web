// The website's settings.
//
// Sign-in is through Supabase (account.js). The iCloud container stays null: the copied iCloud
// pages in app.js are switched off until the district's data moves to Supabase.
export const config = {
  // Observation Hub's Supabase project and its publishable key (public by design; the database's
  // row level security decides what each signed-in person reads). Never put a secret key here.
  supabaseURL: "https://isjohcfvjgxvcacdvswk.supabase.co",
  supabasePublishableKey: "sb_publishable_3wq99t0_EFaIq2VsxgmeDQ_cjQEGosK",
  containerIdentifier: null,
  // The website uses production (TestFlight and App Store data). Adding "?env=dev" to the
  // address opens development instead (builds from Bitrig), for testing.
  environment: "production",
  apiTokens: {},
  // Plans and licenses (the app's BuildFeatures.requiresLicense). While false the website shows
  // every page shared with a person, whatever the district's plan. When true, the website needs
  // the Complete plan (or the grace period after it) for the chosen district.
  requiresLicense: false,
  // Minutes without clicks, typing, scrolling, or touches before a signed-in person is signed
  // out (with a warning a minute before), so a shared computer doesn't stay signed in.
  idleSignOutMinutes: 30,
  // The public half of the license signing key (the app's LicenseText.publicKey).
  licensePublicKey: "FJc33eCUkVRfwttxD+J+j7I5/JwDK2yi+ich0cT9ZH0=",
};
