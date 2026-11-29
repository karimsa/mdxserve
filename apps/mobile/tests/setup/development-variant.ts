// A development build's variant: eas.json sets EXPO_PUBLIC_APP_VARIANT for the development
// profile. A test imports this first, so it is set before any of the app's modules read it.
export const VARIANT = "development";
process.env.EXPO_PUBLIC_APP_VARIANT = VARIANT;
