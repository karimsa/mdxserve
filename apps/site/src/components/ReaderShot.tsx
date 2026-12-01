import { useTheme } from "../theme";
import guideDark from "../shots/guide-thread-dark.png";
import guideLight from "../shots/guide-thread-light.png";
import heroDark from "../shots/hero-thread-dark.png";
import heroLight from "../shots/hero-thread-light.png";

/** Screenshots of the whole reader, which `yarn site capture` writes in each theme. */
const SHOTS = {
	"hero-thread": { light: heroLight, dark: heroDark, width: 1920, height: 1216 },
	"guide-thread": { light: guideLight, dark: guideDark, width: 1400, height: 1192 },
};

/** The shot that matches the page's theme. */
export function ReaderShot({ shot, alt }: { shot: keyof typeof SHOTS; alt: string }) {
	const theme = useTheme();
	const { width, height, ...sources } = SHOTS[shot];
	return (
		<img
			src={sources[theme]}
			alt={alt}
			width={width}
			height={height}
			className="block h-auto w-full"
		/>
	);
}
