import { useEffect, useState } from "react";
import { trpcClient } from "../api";
import { watchSessionEnd } from "./session";

/** "This browser is paired until …" and "Unpair this browser", in Settings in auth mode jwt. */
export function SessionRow() {
	const [endsAt, setEndsAt] = useState<number | undefined>(undefined);
	const [unpairing, setUnpairing] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => watchSessionEnd(setEndsAt), []);

	async function unpair() {
		setUnpairing(true);
		setFailed(false);
		try {
			await trpcClient.endSession.mutate();
			location.assign("/");
		} catch {
			setFailed(true);
			setUnpairing(false);
		}
	}

	return (
		<div className="diagram-setting-row">
			<span>
				<strong>Pairing</strong>
				<small>
					{failed
						? "Could not unpair; try again."
						: endsAt === undefined
							? "This browser is paired."
							: `This browser is paired until ${new Date(endsAt).toLocaleString()}.`}
				</small>
			</span>
			<button
				type="button"
				className="settings-session-button"
				disabled={unpairing}
				onClick={() => void unpair()}
			>
				Unpair this browser
			</button>
		</div>
	);
}
