// The website's settings.
//
// Sign-in and data come from Observation Hub's Supabase project (account.js, remote.js).
export const config = {
  // Sign in with Apple on the website: Services ID com.solid.education.observationhub.web, first in
  // Supabase's Apple Client IDs (web sign-in uses the first). Its secret key lasts 6 months.
  appleWebSignIn: true,
  // Observation Hub's Supabase project and its publishable key (public by design; the database's
  // row level security decides what each signed-in person reads). Never put a secret key here.
  supabaseURL: "https://isjohcfvjgxvcacdvswk.supabase.co",
  supabasePublishableKey: "sb_publishable_3wq99t0_EFaIq2VsxgmeDQ_cjQEGosK",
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
