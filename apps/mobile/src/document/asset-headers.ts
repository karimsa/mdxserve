/**
 * The headers an image at `url` is loaded with: the session's Bearer header only when the URL's
 * origin is exactly the server's (A2), compared as parsed origins so a look-alike host, another
 * port or scheme, or a host after credentials never gets it, and the same origin written with an
 * uppercase host or its default port does.
 */
export function sessionHeadersFor(
	origin: string | undefined,
	token: string | undefined,
): (url: string) => { Authorization: string } | undefined {
	return (url) => {
		if (origin === undefined || token === undefined) return undefined;
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return undefined;
		}
		return parsed.origin === new URL(origin).origin
			? { Authorization: `Bearer ${token}` }
			: undefined;
	};
}
