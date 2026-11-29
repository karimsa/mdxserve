import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import {
	DocumentEnvironmentProvider,
	type DocumentEnvironment,
} from "@mdxserve/ui/document/environment";
import { DocumentImage } from "../src/document/DocumentImage";
import { appDocumentEnvironment } from "../src/document-environment";

/** The props the last expo-image `Image` was drawn with. */
const mockImage: { props: { source?: unknown; onError?: () => void } } = { props: {} };
jest.mock("expo-image", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		Image: (props: { source?: unknown; onError?: () => void; alt?: string }) => {
			mockImage.props = props;
			return createElement(View, { accessibilityLabel: props.alt });
		},
	};
});

const SRC = "https://box.tail1.ts.net/__mdxserve/getAsset?path=%2Fdocs%2Fchart.png";

function environment(token: string | undefined): DocumentEnvironment {
	return {
		...appDocumentEnvironment,
		assetHeaders: () => (token === undefined ? undefined : { Authorization: `Bearer ${token}` }),
	};
}

function view(token: string | undefined) {
	return (
		<DocumentEnvironmentProvider value={environment(token)}>
			<DocumentImage src={SRC} alt="chart" title={null} />
		</DocumentEnvironmentProvider>
	);
}

describe("an image on a server that needs pairing", () => {
	it("sends the session's header, and tries again when a new token arrives after a failure", async () => {
		const { rerender } = await render(view(undefined));
		expect(screen.getByLabelText("chart")).toBeOnTheScreen();
		expect(mockImage.props.source).toEqual({ uri: SRC, headers: undefined });
		await act(async () => mockImage.props.onError?.());
		expect(screen.getByText("Image could not be loaded: chart")).toBeOnTheScreen();
		await rerender(view("fresh"));
		expect(screen.getByLabelText("chart")).toBeOnTheScreen();
		expect(mockImage.props.source).toEqual({
			uri: SRC,
			headers: { Authorization: "Bearer fresh" },
		});
	});
});
