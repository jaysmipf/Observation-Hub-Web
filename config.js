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
  // The public sample (/sample) opens after a 6-digit access code; this is the code's SHA-256 (hex),
  // so the code itself isn't in the page. It only keeps casual visitors out: the sample's data is
  // fictional and its file is public. To change the code, put the output of
  //   printf "%s" 123456 | shasum -a 256
  // here (with your code in place of 123456). Set to null to open the sample without a code.
  sampleAccessCodeHash: "0e1f3aeed112fe598f476b4d3b16b2241747f931c72568fa4717e05e6e6ecb88",
  licensePublicKey: "FJc33eCUkVRfwttxD+J+j7I5/JwDK2yi+ich0cT9ZH0=",
};
