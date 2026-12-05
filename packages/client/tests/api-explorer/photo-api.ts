import type {
	ApiExplorerResult,
	ApiModel,
	DescriptionNodes,
	Difference,
	Field,
	Operation,
	OperationVerdict,
	ShapeNode,
} from "../../api-explorer/model";

/**
 * The mock's photo API (docs/brainstorms/api-explorer-mock.html) as `getApiExplorer` answers
 * it: version 2.0.0-draft compared with 1.4.0. Written by hand to match the server's model, so
 * the client's tests and the web client's block tests do not need the server.
 */

type Limits = Extract<ShapeNode, { kind: "scalar" }>["limits"];

const NO_LIMITS: Limits = {
	minimum: null,
	maximum: null,
	exclusiveMinimum: false,
	exclusiveMaximum: false,
	minLength: null,
	maxLength: null,
	pattern: null,
};

function text(value: string): DescriptionNodes {
	return [{ type: "paragraph", children: [{ type: "text", value }] }];
}

export function scalar(
	type: "string" | "integer" | "number" | "boolean",
	options: { format?: string; values?: (string | number)[]; limits?: Partial<Limits> } = {},
): ShapeNode {
	return {
		kind: "scalar",
		type,
		format: options.format ?? null,
		values: options.values ?? null,
		limits: { ...NO_LIMITS, ...options.limits },
	};
}

export const named = (name: string): ShapeNode => ({ kind: "named", name });
export const array = (items: ShapeNode): ShapeNode => ({ kind: "array", items });
export const object = (fields: Field[]): ShapeNode => ({ kind: "object", fields });

export function field(
	name: string,
	node: ShapeNode,
	options: Partial<Omit<Field, "name" | "node" | "description">> & { description?: string } = {},
): Field {
	const { description, ...rest } = options;
	return {
		name,
		required: false,
		nullable: false,
		deprecated: false,
		place: null,
		description: description ? text(description) : null,
		...rest,
		node,
	};
}

const uuid = scalar("string", { format: "uuid" });

const errorResponse = (status: string, description: string) => ({
	status,
	label: null,
	description: text(description),
	body: { mediaType: "application/json", shape: { name: "Error", root: named("Error") } },
});

const json = (name: string, root: ShapeNode) => ({
	mediaType: "application/json",
	shape: { name, root },
});

type Response = Operation["responses"][number];

function operation(
	method: string,
	path: string,
	rest: Partial<Omit<Operation, "key" | "method" | "path" | "description" | "responses">> & {
		description?: string;
		/** As an HTTP API's: no `label`. */
		responses?: Omit<Response, "label">[];
	},
): Operation {
	const { description, responses = [], ...others } = rest;
	return {
		key: `${method} ${path}`,
		method,
		path,
		name: null,
		service: null,
		isStatic: false,
		summary: null,
		description: description ? text(description) : null,
		tags: [],
		deprecated: false,
		parameters: null,
		request: null,
		...others,
		responses: responses.map((response) => ({ ...response, label: null })),
	};
}

const uploadIdParam = field("uploadId", uuid, {
	required: true,
	place: "path",
	description: "The session's id, from createUpload.",
	example: "0b9f6c1e-7a44-4d0e-9c0f-2f6f6a1d4e11",
});
const photoIdParam = field("photoId", uuid, {
	required: true,
	place: "path",
	description: "The photo's id.",
	example: "5d3c2a90-1b7e-4f43-8a65-90c1d2e3f456",
});
const params = (name: string, fields: Field[]) => ({ name, root: object(fields) });

const SHARED_SHAPES: Record<string, ShapeNode> = {
	Album: object([
		field("id", uuid, { required: true, example: "a1b2c3d4-0000-4000-8000-000000000001" }),
		field("title", scalar("string"), { required: true, example: "Lisbon, May" }),
		field("photoCount", scalar("integer"), { required: true, example: 212 }),
		field("coverPhotoId", uuid, { nullable: true }),
		field("createdAt", scalar("string", { format: "date-time" }), { required: true }),
	]),
	Error: object([
		field(
			"code",
			scalar("string", {
				values: [
					"not_found",
					"duplicate_photo",
					"too_large",
					"parts_missing",
					"hash_mismatch",
					"bad_part",
				],
			}),
			{ required: true },
		),
		field("message", scalar("string"), {
			required: true,
			description: "For a developer, not for display.",
			example: "Parts 2 and 5 have not been received.",
		}),
		field("requestId", scalar("string"), { required: true, example: "req_01JE8Q2M7K" }),
	]),
};

const photoFields = (version: 1 | 2): Field[] => [
	field("id", uuid, { required: true, example: "5d3c2a90-1b7e-4f43-8a65-90c1d2e3f456" }),
	field("filename", scalar("string"), { required: true, example: "IMG_4821.heic" }),
	field("contentType", scalar("string"), { required: true, example: "image/heic" }),
	field("sizeBytes", scalar("integer", { format: "int64" }), { required: true, example: 922747 }),
	field("width", scalar("integer"), { required: true, example: 2048 }),
	field("height", scalar("integer"), { required: true, example: 1536 }),
	version === 1
		? field("takenAt", scalar("string", { format: "date-time" }), {
				required: true,
				description: "From the photo's metadata.",
				example: "2026-05-14T09:12:44Z",
			})
		: field("takenAt", scalar("string", { format: "date-time" }), {
				nullable: true,
				description: "From the photo's metadata. Null when it has none.",
				example: "2026-05-14T09:12:44Z",
			}),
	field("albumIds", array(uuid), { required: true }),
	version === 1
		? field("url", scalar("string", { format: "uri" }), {
				required: true,
				description: "The original file. Not signed.",
				example: "https://cdn.photos.example.com/5d3c2a90/original.heic",
			})
		: field("variants", array(named("Variant")), {
				required: true,
				description: "Each stored size of the photo.",
			}),
];

const photoOperations = (version: 1 | 2): Operation[] => [
	operation("GET", "/photos", {
		summary: "List photos",
		tags: ["Photos"],
		description:
			version === 1
				? "Newest first. Pass page to continue."
				: "Newest first. Pass the previous page's nextCursor to continue.",
		parameters: params("ListPhotosParams", [
			field("albumId", uuid, { place: "query", description: "Only photos in this album." }),
			field(
				"limit",
				scalar("integer", { limits: { minimum: 1, maximum: version === 1 ? 100 : 200 } }),
				{
					place: "query",
					description: "Photos per page.",
					defaultValue: 50,
				},
			),
			version === 1
				? field("page", scalar("integer", { limits: { minimum: 1 } }), {
						place: "query",
						description: "Page number, from 1.",
						defaultValue: 1,
					})
				: field("cursor", scalar("string"), {
						place: "query",
						description: "The nextCursor of the page before.",
					}),
		]),
		responses: [
			{
				status: "200",
				description: text("One page of photos."),
				body: json("PhotoPage", named("PhotoPage")),
			},
		],
	}),
	operation("POST", "/photos", {
		summary: "Upload a photo in one request",
		tags: ["Photos"],
		deprecated: version === 2,
		description:
			version === 1
				? "Sends the whole photo in one request."
				: "Version 1's upload. It stays for one release; use an upload session instead.",
		request: {
			mediaType: "multipart/form-data",
			shape: {
				name: "UploadPhotoRequest",
				root: object([
					field("file", scalar("string", { format: "binary" }), {
						required: true,
						description: "The photo.",
					}),
					field("albumId", uuid, { description: "Album to add it to." }),
				]),
			},
		},
		responses: [
			{
				status: "201",
				description: text("The photo is stored."),
				body: json("Photo", named("Photo")),
			},
			errorResponse("413", "The photo is larger than the 25 MB limit of this endpoint."),
		],
	}),
	operation("GET", "/photos/{photoId}", {
		summary: "Read a photo",
		tags: ["Photos"],
		parameters: params("GetPhotoParams", [photoIdParam]),
		responses: [
			{ status: "200", description: text("The photo."), body: json("Photo", named("Photo")) },
			errorResponse("404", "No photo has this id."),
		],
	}),
	operation("PATCH", "/photos/{photoId}", {
		summary: "Change a photo's albums or date",
		tags: ["Photos"],
		description: "Only the fields sent are changed.",
		parameters: params("UpdatePhotoParams", [photoIdParam]),
		request: json(
			"UpdatePhotoRequest",
			object([
				field("albumIds", array(uuid), { description: "Replaces the photo's albums." }),
				field("takenAt", scalar("string", { format: "date-time" }), {
					description: "Corrects the capture time.",
				}),
			]),
		),
		responses: [
			{
				status: "200",
				description: text("The changed photo."),
				body: json("Photo", named("Photo")),
			},
			errorResponse("404", "No photo has this id."),
		],
	}),
	operation("DELETE", "/photos/{photoId}", {
		summary: "Delete a photo",
		tags: ["Photos"],
		description: "Removes the photo and every variant. It cannot be undone.",
		parameters: params("DeletePhotoParams", [photoIdParam]),
		responses: [
			{ status: "204", description: text("The photo is gone."), body: null },
			errorResponse("404", "No photo has this id."),
		],
	}),
];

const albumOperations: Operation[] = [
	operation("GET", "/albums", {
		summary: "List albums",
		tags: ["Albums"],
		responses: [
			{
				status: "200",
				description: text("Every album, by title."),
				body: json("ListAlbumsResponse", array(named("Album"))),
			},
		],
	}),
	operation("POST", "/albums", {
		summary: "Create an album",
		tags: ["Albums"],
		request: json(
			"CreateAlbumRequest",
			object([
				field("title", scalar("string", { limits: { maxLength: 120 } }), {
					required: true,
					example: "Lisbon, May",
				}),
			]),
		),
		responses: [
			{ status: "201", description: text("The album."), body: json("Album", named("Album")) },
		],
	}),
];

const uploadSession = json("UploadSession", named("UploadSession"));
const sessionGone = errorResponse("404", "No session has this id, or it expired.");

const uploadOperations: Operation[] = [
	operation("POST", "/uploads", {
		summary: "Start an upload session",
		tags: ["Uploads"],
		description:
			"Reserves a session for one photo and tells the client how to split it. The session expires 24 hours after its last part.",
		request: json("CreateUploadRequest", named("CreateUploadRequest")),
		responses: [
			{
				status: "201",
				description: text("The session was created. Send its parts next."),
				body: uploadSession,
			},
			errorResponse("409", "A photo with this SHA-256 is already stored. The error names it."),
			errorResponse("413", "The photo is larger than the 200 MB limit."),
		],
	}),
	operation("GET", "/uploads/{uploadId}", {
		summary: "Read a session's progress",
		tags: ["Uploads"],
		description:
			"Lists the parts the server has, so a client that lost its connection knows which to send again.",
		parameters: params("GetUploadParams", [uploadIdParam]),
		responses: [
			{ status: "200", description: text("The session."), body: uploadSession },
			sessionGone,
		],
	}),
	operation("DELETE", "/uploads/{uploadId}", {
		summary: "Cancel a session",
		tags: ["Uploads"],
		description:
			"Discards every part received so far. Cancelling a completed session does nothing to its photo.",
		parameters: params("CancelUploadParams", [uploadIdParam]),
		responses: [
			{ status: "204", description: text("The session and its parts are gone."), body: null },
			sessionGone,
		],
	}),
	operation("PUT", "/uploads/{uploadId}/parts/{partNumber}", {
		summary: "Send one part",
		tags: ["Uploads"],
		description:
			"Parts may arrive in any order and may be sent again. A part sent twice replaces the first.",
		parameters: params("UploadPartParams", [
			uploadIdParam,
			field("partNumber", scalar("integer", { limits: { minimum: 1, maximum: 50 } }), {
				required: true,
				place: "path",
				description: "Position of the part in the photo, from 1.",
				example: 2,
			}),
			field("Content-MD5", scalar("string"), {
				place: "header",
				description: "Base64 MD5 of this part. When present the server checks it.",
				example: "XrY7u+Ae7tCTyyK7j1rNww==",
			}),
		]),
		request: {
			mediaType: "application/octet-stream",
			shape: { name: "UploadPartRequest", root: scalar("string", { format: "binary" }) },
		},
		responses: [
			{ status: "200", description: text("The part was stored."), body: uploadSession },
			errorResponse("400", "The part is the wrong size, or its MD5 does not match."),
			sessionGone,
		],
	}),
	operation("POST", "/uploads/{uploadId}/complete", {
		summary: "Finish a session",
		tags: ["Uploads"],
		description:
			"Joins the parts, checks the SHA-256 given at the start, resizes if asked, and stores the photo.",
		parameters: params("CompleteUploadParams", [uploadIdParam]),
		responses: [
			{
				status: "200",
				description: text("The photo is stored."),
				body: json("Photo", named("Photo")),
			},
			errorResponse("409", "Parts are missing. Read the session to see which."),
			errorResponse("422", "The joined file's SHA-256 does not match the one given at the start."),
		],
	}),
];

export const photoSpec: ApiModel = {
	format: "openapi",
	interfaceType: "http",
	title: "Photo Library API",
	version: "2.0.0-draft",
	description: text("Resumable uploads, the photos they produce and the albums that hold them."),
	tags: [
		{ name: "Uploads", description: text("Sessions that receive a photo in parts"), kind: null },
		{ name: "Photos", description: text("Stored photos and their resized variants"), kind: null },
		{ name: "Albums", description: text("Named groups of photos"), kind: null },
	],
	operations: [...uploadOperations, ...photoOperations(2), ...albumOperations],
	shapes: {
		...SHARED_SHAPES,
		CreateUploadRequest: object([
			field("filename", scalar("string"), {
				required: true,
				description: "Name shown in the library.",
				example: "IMG_4821.heic",
			}),
			field(
				"contentType",
				scalar("string", { values: ["image/jpeg", "image/heic", "image/png"] }),
				{
					required: true,
					example: "image/heic",
				},
			),
			field("sizeBytes", scalar("integer", { format: "int64", limits: { maximum: 209715200 } }), {
				required: true,
				description: "Size of the whole photo.",
				example: 6815744,
			}),
			field("sha256", scalar("string", { limits: { pattern: "^[a-f0-9]{64}$" } }), {
				required: true,
				description: "Hex SHA-256 of the whole photo, checked when the session completes.",
			}),
			field("albumId", uuid, { description: "Album to add the photo to." }),
			field("resize", named("ResizeOptions")),
		]),
		ResizeOptions: object([
			field("maxEdge", scalar("integer", { limits: { minimum: 256, maximum: 8192 } }), {
				required: true,
				description: "Longest edge in pixels after resizing.",
				example: 2048,
			}),
			field("quality", scalar("number", { limits: { minimum: 0.1, maximum: 1 } }), {
				description: "JPEG quality of the resized copy.",
				defaultValue: 0.82,
			}),
		]),
		UploadSession: object([
			field("id", uuid, { required: true, example: "0b9f6c1e-7a44-4d0e-9c0f-2f6f6a1d4e11" }),
			field(
				"status",
				scalar("string", { values: ["pending", "uploading", "complete", "expired"] }),
				{
					required: true,
					example: "uploading",
				},
			),
			field("partSize", scalar("integer"), {
				required: true,
				description: "Bytes in every part but the last.",
				example: 4194304,
			}),
			field("partCount", scalar("integer"), { required: true, example: 2 }),
			field("receivedParts", array(scalar("integer")), {
				required: true,
				description: "Part numbers the server has.",
				example: [1],
			}),
			field("expiresAt", scalar("string", { format: "date-time" }), {
				required: true,
				example: "2026-12-04T15:20:00Z",
			}),
		]),
		Photo: object(photoFields(2)),
		Variant: object([
			field("kind", scalar("string", { values: ["original", "display", "thumbnail"] }), {
				required: true,
				example: "display",
			}),
			field("url", scalar("string", { format: "uri" }), {
				required: true,
				description: "Signed, valid for one hour.",
			}),
			field("width", scalar("integer"), { required: true, example: 2048 }),
			field("height", scalar("integer"), { required: true, example: 1536 }),
		]),
		PhotoPage: object([
			field("items", array(named("Photo")), { required: true }),
			field("nextCursor", scalar("string"), {
				nullable: true,
				description: "Null on the last page.",
				example: "eyJ0IjoxNzE1Njc4MzY0fQ",
			}),
		]),
	},
	types: [
		{ name: "Photo", description: text("A stored photo, with a signed URL per variant.") },
		{ name: "Variant", description: text("One stored size of a photo.") },
		{ name: "PhotoPage", description: null },
		{ name: "Album", description: null },
		{ name: "UploadSession", description: null },
		{ name: "CreateUploadRequest", description: null },
		{ name: "ResizeOptions", description: null },
		{ name: "Error", description: text("What every failed request answers.") },
	],
};

export const photoBefore: ApiModel = {
	format: "openapi",
	interfaceType: "http",
	title: "Photo Library API",
	version: "1.4.0",
	description: photoSpec.description,
	tags: photoSpec.tags.filter((tag) => tag.name !== "Uploads"),
	operations: [
		...photoOperations(1).slice(0, 3),
		operation("GET", "/photos/{photoId}/download", {
			summary: "Download the original file",
			tags: ["Photos"],
			description: "Answers the photo's bytes. Version 2 gives a signed URL per variant instead.",
			parameters: params("DownloadPhotoParams", [photoIdParam]),
			responses: [
				{
					status: "200",
					description: text("The file."),
					body: {
						mediaType: "application/octet-stream",
						shape: { name: "DownloadPhotoResponse", root: scalar("string", { format: "binary" }) },
					},
				},
				errorResponse("404", "No photo has this id."),
			],
		}),
		...photoOperations(1).slice(3),
		...albumOperations,
	],
	shapes: {
		...SHARED_SHAPES,
		Photo: object(photoFields(1)),
		PhotoPage: object([
			field("items", array(named("Photo")), { required: true }),
			field("total", scalar("integer"), {
				required: true,
				description: "Photos matching the query.",
				example: 1284,
			}),
		]),
		Thumbnail: object([field("url", scalar("string", { format: "uri" }), { required: true })]),
	},
	types: [
		{ name: "Photo", description: text("A stored photo.") },
		{ name: "PhotoPage", description: null },
		{ name: "Album", description: null },
		{ name: "Error", description: text("What every failed request answers.") },
		{ name: "Thumbnail", description: text("A photo's small copy, no longer kept.") },
	],
};

const PHOTO_USERS = [
	"GET /photos",
	"POST /photos",
	"GET /photos/{photoId}",
	"PATCH /photos/{photoId}",
];

function difference(
	at: Difference["at"],
	trail: string[],
	kind: Difference["kind"],
	rest: Partial<Pick<Difference, "details" | "breaksExistingClients" | "needsNewServer">> & {
		reaches: string[];
	},
): Difference {
	const details = rest.details ?? [];
	return {
		id: `${JSON.stringify(at)}${trail.join(".")}`,
		at,
		trail,
		kind,
		breaksExistingClients: false,
		needsNewServer: false,
		...rest,
		details,
		// As the server words it beside a line of a diff: the two types are left out.
		inlineDetails: details.map((detail) =>
			detail === "string → string | null" ? "data type changed" : detail,
		),
	};
}

const operationAdded = (key: string) =>
	difference({ operation: key, part: "operation" }, [], "added", {
		needsNewServer: true,
		reaches: [key],
	});

export const photoDifferences: Difference[] = [
	...uploadOperations.map((added) => operationAdded(added.key)),
	difference({ operation: "GET /photos/{photoId}/download", part: "operation" }, [], "removed", {
		breaksExistingClients: true,
		reaches: ["GET /photos/{photoId}/download"],
	}),
	difference({ operation: "GET /photos", part: "operation" }, [], "changed", {
		details: ["description changed"],
		reaches: ["GET /photos"],
	}),
	difference({ operation: "GET /photos", part: "parameters" }, ["limit"], "changed", {
		details: ["≤ 100 → ≤ 200"],
		needsNewServer: true,
		reaches: ["GET /photos"],
	}),
	difference({ operation: "GET /photos", part: "parameters" }, ["page"], "removed", {
		breaksExistingClients: true,
		reaches: ["GET /photos"],
	}),
	difference({ operation: "GET /photos", part: "parameters" }, ["cursor"], "added", {
		needsNewServer: true,
		reaches: ["GET /photos"],
	}),
	difference({ operation: "POST /photos", part: "operation" }, [], "changed", {
		details: ["now deprecated", "description changed"],
		reaches: ["POST /photos"],
	}),
	difference({ shape: "Photo" }, ["takenAt"], "changed", {
		details: ["string → string | null", "no longer required", "description changed"],
		breaksExistingClients: true,
		needsNewServer: true,
		reaches: PHOTO_USERS,
	}),
	difference({ shape: "Photo" }, ["url"], "removed", {
		breaksExistingClients: true,
		reaches: PHOTO_USERS,
	}),
	difference({ shape: "Photo" }, ["variants"], "added", {
		needsNewServer: true,
		reaches: PHOTO_USERS,
	}),
	difference({ shape: "PhotoPage" }, ["total"], "removed", {
		breaksExistingClients: true,
		reaches: ["GET /photos"],
	}),
	difference({ shape: "PhotoPage" }, ["nextCursor"], "added", {
		needsNewServer: true,
		reaches: ["GET /photos"],
	}),
];

const verdict = (
	key: string,
	status: OperationVerdict["status"],
	breaksExistingClients: boolean,
	needsNewServer: boolean,
): OperationVerdict => ({ operation: key, status, breaksExistingClients, needsNewServer });

export const photoVerdicts: OperationVerdict[] = [
	...uploadOperations.map((added) => verdict(added.key, "added", false, true)),
	verdict("GET /photos", "changed", true, true),
	verdict("POST /photos", "changed", true, true),
	verdict("GET /photos/{photoId}", "changed", true, true),
	verdict("PATCH /photos/{photoId}", "changed", true, true),
	verdict("DELETE /photos/{photoId}", "same", false, false),
	verdict("GET /photos/{photoId}/download", "removed", true, false),
	verdict("GET /albums", "same", false, false),
	verdict("POST /albums", "same", false, false),
];

/** `getApiExplorer`'s answer with the before spec. */
export const photoResult: ApiExplorerResult = {
	kind: "ok",
	spec: photoSpec,
	before: photoBefore,
	beforeLabel: "openapi-v1.yaml",
	differences: photoDifferences,
	operations: photoVerdicts,
};

/** `getApiExplorer`'s answer with no before spec. */
export const photoResultAlone: ApiExplorerResult = {
	kind: "ok",
	spec: photoSpec,
	before: null,
	beforeLabel: null,
	differences: null,
	operations: null,
};

const READ_PHOTO = "GET /photos/{photoId}";

/** Replaces the responses of "GET /photos/{photoId}" in a model. */
const withReadPhotoResponses = (model: ApiModel, responses: Operation["responses"]): ApiModel => ({
	...model,
	operations: model.operations.map((candidate) =>
		candidate.key === READ_PHOTO ? { ...candidate, responses } : candidate,
	),
});

/**
 * `photoResult` with "GET /photos/{photoId}" answering, in the spec's order, a 404, the 200 and
 * a 410 with no body that the spec added; the before spec answers the 200, the 404 and a 500 the
 * spec removed.
 */
export const photoResultResponses: ApiExplorerResult = {
	kind: "ok",
	beforeLabel: "openapi-v1.yaml",
	differences: photoDifferences,
	operations: photoVerdicts,
	spec: withReadPhotoResponses(photoSpec, [
		errorResponse("404", "No photo has this id."),
		{
			status: "200",
			label: null,
			description: text("The photo."),
			body: json("Photo", named("Photo")),
		},
		{ status: "410", label: null, description: text("The photo was deleted."), body: null },
	]),
	before: withReadPhotoResponses(photoBefore, [
		{
			status: "200",
			label: null,
			description: text("The photo."),
			body: json("Photo", named("Photo")),
		},
		errorResponse("404", "No photo has this id."),
		errorResponse("500", "The store is down."),
	]),
};
