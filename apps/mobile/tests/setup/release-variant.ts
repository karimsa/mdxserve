// A release bundle's variant: eas.json sets EXPO_PUBLIC_APP_VARIANT for the preview and
// production profiles, and Metro inlines it. A test imports this first, so it is set before any
// of the app's modules read it.
export const VARIANT = "release";
process.env.EXPO_PUBLIC_APP_VARIANT = VARIANT;
