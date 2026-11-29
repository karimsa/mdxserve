import { Redirect } from "expo-router";
import type { ComponentType } from "react";

/** A release build's gallery route, so a link to it opens Settings. */
function NoGallery() {
	return <Redirect href="/settings" />;
}

/**
 * Settings → Component gallery (src/gallery/), for developers only. eas.json sets
 * `EXPO_PUBLIC_APP_VARIANT` to "release" for the `preview` and `production` profiles
 * (TestFlight and the App Store) and to "development" for the `development` profile; Metro for
 * Expo Go or a development build has none. In a release build the gallery's URL goes to
 * Settings. Metro inlines the variable when it bundles for release and folds the condition, so
 * it never sees the `require`: the gallery and its checks are not in a release bundle.
 */
const Gallery: ComponentType =
	process.env.EXPO_PUBLIC_APP_VARIANT === "release"
		? NoGallery
		: (require("../../../src/gallery/Gallery") as typeof import("../../../src/gallery/Gallery"))
				.Gallery;

export default Gallery;
