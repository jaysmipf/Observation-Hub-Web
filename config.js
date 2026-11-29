// Settings for connecting to the app's iCloud container.
//
// apiToken: made in CloudKit Console (Tokens & Keys › API Tokens) for the environment below.
// It isn't a secret: it only works from the website addresses allowed on the token, and it
// can only read what a signed-in person has been given through sharing.
export const config = {
  containerIdentifier: "iCloud.com.solid.education.observationinsights",
  // "development" matches builds from Bitrig; switch to "production" (with a production
  // token) when the website is ready for real data.
  environment: "development",
  apiToken: "4fe855a38377d851ab52983ade313e1b7f231142394342e3b1fc930a34ce300a",
};
