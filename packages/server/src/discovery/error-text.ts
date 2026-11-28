/**
 * What went wrong, in words, for any thrown value: an `Error`'s message, else its string form,
 * and a fixed text when even that throws (an object with no `toString`).
 */
export function errorText(error: unknown): string {
	if (error instanceof Error) return error.message;
	try {
		return String(error);
	} catch {
		return "an unknown error";
	}
}
