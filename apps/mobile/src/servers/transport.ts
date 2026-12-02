import { createApiClient } from "@mdxserve/client/api";
import { createLocalApiClient } from "@mdxserve/client/local-api";
import { sampleAssetUri } from "../sample-server/assets";
import { sampleHandlers, sampleServer } from "../sample-server/controller";
import { isSampleOrigin } from "../sample-server/identity";

type ApiClient = ReturnType<typeof createApiClient>;

let sampleClient: ApiClient | undefined;

/**
 * The typed client for a server at `origin`: over HTTP for a real server, and answered on the
 * phone for the sample server's origin. Everything that reaches a server (the connection check,
 * every procedure) asks here, so a screen never knows which it has.
 */
export function apiClientFor(
	origin: string,
	options: Parameters<typeof createApiClient>[1] = {},
): ApiClient {
	if (!isSampleOrigin(origin)) return createApiClient(origin, options);
	sampleClient ??= createLocalApiClient(sampleHandlers(sampleServer));
	return sampleClient;
}

/** Whether a live update socket may open to `origin`: never to the sample, which has none. */
export function liveUpdateAllowed(origin: string): boolean {
	return !isSampleOrigin(origin);
}

const GET_ASSET = "/__mdxserve/getAsset?";

/**
 * The URL an image `src` of a document on `origin` loads from: a server path (`getAsset`) on
 * that origin, or, for the sample, the image bundled with the app. Any other `src` is kept.
 */
export function assetUrlOn(origin: string | undefined, src: string): string {
	if (origin === undefined || !src.startsWith("/") || src.startsWith("//")) return src;
	if (!isSampleOrigin(origin)) return `${origin}${src}`;
	if (!src.startsWith(GET_ASSET)) return src;
	const path = new URLSearchParams(src.slice(GET_ASSET.length).split("#")[0]).get("path");
	return (path === null ? undefined : sampleAssetUri(path)) ?? src;
}
