import { ButtonLink, Container } from "../components/parts";

export function NotFound() {
	return (
		<Container className="flex flex-col items-start gap-4 py-24" width="max-w-[720px]">
			<h1 className="text-[42px] leading-[1.12] font-extrabold tracking-[-0.026em] text-text-heading">
				Page not found
			</h1>
			<p className="text-lg text-text-muted">There is no page at this address.</p>
			<div className="flex flex-wrap gap-3">
				<ButtonLink to="/">Go to the home page</ButtonLink>
				<ButtonLink to="/get-started" variant="secondary">
					Get started
				</ButtonLink>
			</div>
		</Container>
	);
}
