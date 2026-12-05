// Settings for connecting to the app's iCloud container.
//
// Web keys (API tokens) are made in CloudKit Console › Tokens & Keys › API Tokens, one per
// environment. They aren't secrets: each only works from the website addresses allowed on it,
// and can only read what a signed-in person has been given through sharing.
export const config = {
  containerIdentifier: "iCloud.com.solid.education.observationinsights",
  // The website uses production (TestFlight and App Store data). Adding "?env=dev" to the
  // address opens development instead (builds from Bitrig), for testing.
  environment: "production",
  apiTokens: {
    development: "4fe855a38377d851ab52983ade313e1b7f231142394342e3b1fc930a34ce300a",
    production: "5e6e75f3724a35d7f366a0e1cd8d9ac3bc17bb42672cde30d5860411ecae3c91",
  },
  // Plans and licenses (the app's BuildFeatures.requiresLicense). While false the website shows
  // every page shared with a person, whatever the district's plan. When true, the website needs
  // the Complete plan (or the grace period after it) for the chosen district.
  requiresLicense: false,
  // Minutes without clicks, typing, scrolling, or touches before a signed-in person is signed
  // out (with a warning a minute before), so a shared computer doesn't stay signed in.
  idleSignOutMinutes: 30,
  // The public half of the license signing key (the app's LicenseText.publicKey).
  licensePublicKey: "n85N9hUOF17qNZfp3RNFfTxuaFJyjsCgbWmJT1qswSM=",
};
