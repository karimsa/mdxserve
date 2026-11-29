import { useAtom } from "jotai";
import ChevronDown from "lucide-react/dist/esm/icons/chevron-down.mjs";
import { DECIMAL_PLACES, roundNumber } from "@mdxserve/ui/data-table/number-display";
import { tableNumbersAtom } from "./state";

/** The number the Decimal places hint rounds, to show what the choice does. */
const EXAMPLE = 3.14159;

/**
 * Settings > Tables: how numbers in tables are shown. Its own chunk (Settings.tsx loads it when
 * the section opens). Each change is saved in this browser and reaches every table at once.
 */
export default function TableSettings() {
	const [numbers, setNumbers] = useAtom(tableNumbersAtom);
	return (
		<section>
			<h3>Tables</h3>
			<p>
				Choose how numbers in tables are shown. Sorting and filtering always use the full values.
			</p>
			<label className="diagram-setting-row" htmlFor="table-round">
				<span>
					<strong>Round numbers</strong>
					<small>
						Show numbers in tables rounded to a few decimal places. Off shows every digit the
						document has.
					</small>
				</span>
				<span className="diagram-agent-select">
					<select
						id="table-round"
						value={numbers.round ? "on" : "off"}
						onChange={(event) => {
							const round = event.target.value === "on";
							setNumbers((previous) => ({ ...previous, round }));
						}}
					>
						<option value="on">On</option>
						<option value="off">Off</option>
					</select>
					<ChevronDown size={14} aria-hidden="true" />
				</span>
			</label>
			<label className="diagram-setting-row" htmlFor="table-places">
				<span>
					<strong>Decimal places</strong>
					<small>
						{numbers.round
							? `Rounded to ${numbers.places} ${numbers.places === 1 ? "place" : "places"}: ${EXAMPLE} shows as ${roundNumber(EXAMPLE, numbers.places)}.`
							: "Turn on Round numbers to choose."}
					</small>
				</span>
				<span className="diagram-agent-select">
					<select
						id="table-places"
						value={numbers.places}
						disabled={!numbers.round}
						onChange={(event) => {
							const places = Number(event.target.value);
							setNumbers((previous) => ({ ...previous, places }));
						}}
					>
						{DECIMAL_PLACES.map((places) => (
							<option key={places} value={places}>
								{places}
							</option>
						))}
					</select>
					<ChevronDown size={14} aria-hidden="true" />
				</span>
			</label>
		</section>
	);
}
