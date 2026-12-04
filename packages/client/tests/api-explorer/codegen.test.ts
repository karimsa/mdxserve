import { describe, expect, it } from "vitest";
import { shapeLines, type ShapeLinesInput } from "../../api-explorer/shape-lines";
import type { CodeLanguage } from "../../api-explorer/settings";
import { photoSpec } from "./photo-api";

const createUpload = photoSpec.operations.find((operation) => operation.key === "POST /uploads")!;

/** One side's text, as the Current view shows it. */
function shapeText(input: ShapeLinesInput): string {
	return shapeLines(input)
		.map((line) => line.text)
		.join("\n");
}

function code(language: CodeLanguage): string {
	return shapeText({
		before: null,
		after: { shape: createUpload.request!.shape, shapes: photoSpec.shapes },
		at: { operation: createUpload.key, part: "request" },
		differences: [],
		view: "code",
		language,
		side: "current",
	});
}

describe("code generation", () => {
	it("writes TypeScript interfaces, optional with `?:` and nullable with `| null`", () => {
		expect(code("typescript")).toMatchInlineSnapshot(`
			"interface CreateUploadRequest {
			  filename: string;
			  contentType: "image/jpeg" | "image/heic" | "image/png";
			  sizeBytes: number;
			  sha256: string;
			  albumId?: string;
			  resize?: ResizeOptions;
			}

			interface ResizeOptions {
			  maxEdge: number;
			  quality?: number;
			}"
		`);
	});

	it("writes Python TypedDicts, what a class uses first", () => {
		expect(code("python")).toMatchInlineSnapshot(`
			"class ResizeOptions(TypedDict):
			    maxEdge: int
			    quality: NotRequired[float]

			class CreateUploadRequest(TypedDict):
			    filename: str
			    contentType: Literal["image/jpeg", "image/heic", "image/png"]
			    sizeBytes: int
			    sha256: str
			    albumId: NotRequired[str]
			    resize: NotRequired[ResizeOptions]"
		`);
	});

	it("writes Go structs with json tags and pointers", () => {
		expect(code("go")).toMatchInlineSnapshot(`
			"type CreateUploadRequest struct {
				Filename string \`json:"filename"\`
				ContentType string \`json:"contentType"\`
				SizeBytes int64 \`json:"sizeBytes"\`
				Sha256 string \`json:"sha256"\`
				AlbumId *string \`json:"albumId,omitempty"\`
				Resize *ResizeOptions \`json:"resize,omitempty"\`
			}

			type ResizeOptions struct {
				MaxEdge int64 \`json:"maxEdge"\`
				Quality *float64 \`json:"quality,omitempty"\`
			}"
		`);
	});

	it("writes Rust serde structs with snake_case names", () => {
		expect(code("rust")).toMatchInlineSnapshot(`
			"#[derive(Serialize, Deserialize)]
			pub struct CreateUploadRequest {
			    pub filename: String,
			    #[serde(rename = "contentType")]
			    pub content_type: String,
			    #[serde(rename = "sizeBytes")]
			    pub size_bytes: i64,
			    pub sha256: String,
			    #[serde(rename = "albumId")]
			    pub album_id: Option<String>,
			    pub resize: Option<ResizeOptions>,
			}

			#[derive(Serialize, Deserialize)]
			pub struct ResizeOptions {
			    #[serde(rename = "maxEdge")]
			    pub max_edge: i64,
			    pub quality: Option<f64>,
			}"
		`);
	});

	it("writes Java records with camelCase components", () => {
		expect(code("java")).toMatchInlineSnapshot(`
			"public record CreateUploadRequest(
			    String filename,
			    String contentType,
			    long sizeBytes,
			    String sha256,
			    @Nullable String albumId,
			    @Nullable ResizeOptions resize
			) {}

			public record ResizeOptions(
			    long maxEdge,
			    @Nullable Double quality
			) {}"
		`);
	});

	it("writes an alias for a shape that is not an object", () => {
		const albums = photoSpec.operations.find((operation) => operation.key === "GET /albums")!;
		const lines = shapeLines({
			before: null,
			after: { shape: albums.responses[0]!.body!.shape, shapes: photoSpec.shapes },
			at: { operation: albums.key, part: "response:200" },
			differences: [],
			view: "code",
			language: "typescript",
			side: "current",
		});
		expect(lines[0]!.text).toBe("type ListAlbumsResponse = Album[];");
		expect(lines.map((line) => line.text)).toContain("interface Album {");
	});

	it("carries no comments in any language (S48)", () => {
		for (const language of ["typescript", "python", "go", "rust", "java"] as const)
			expect(code(language)).not.toMatch(/\/\/|\/\*|^\s*# /m);
	});
});

describe("example values", () => {
	it("use the spec's examples and defaults, and make the rest from the types", () => {
		const text = shapeText({
			before: null,
			after: { shape: createUpload.request!.shape, shapes: photoSpec.shapes },
			at: { operation: createUpload.key, part: "request" },
			differences: [],
			view: "example",
			language: "typescript",
			side: "current",
		});
		expect(JSON.parse(text)).toEqual({
			filename: "IMG_4821.heic",
			contentType: "image/heic",
			sizeBytes: 6815744,
			sha256: "string",
			albumId: "00000000-0000-4000-8000-000000000000",
			resize: { maxEdge: 2048, quality: 0.82 },
		});
	});
});
