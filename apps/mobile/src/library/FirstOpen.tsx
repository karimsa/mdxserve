import { Fragment } from "react";
import { Text as NativeText, StyleSheet, View } from "react-native";
import { Heading, Text } from "@mdxserve/ui/primitives/Text";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { PillButton } from "../controls";
import { Card } from "../discovery/FoundCard";

interface Step {
	title: string;
	/** A command to run, shown in a monospace chip the reader can select and copy. */
	command?: string;
	note?: string;
}

/** The first-open copy, in one place. */
const COPY = {
	heading: "Set up in three steps",
	lead: "Your documents stay on your computer. This app reads them from a server you run there.",
	steps: [
		{
			title: "In your documents folder, start a server",
			command: "npx @karimsa/mdxserve serve -w .",
		},
		{ title: "Show its pairing code", command: "npx @karimsa/mdxserve pair" },
		{ title: "Scan the code with this phone", note: "A pairing code works once, for ten minutes." },
	] satisfies Step[],
	scan: "Scan the pairing code",
	other: "Add another way",
	sampleLead: "Don't have a server yet?",
	sample: "Try the sample server",
};

export interface FirstOpenProps {
	onScan: () => void;
	onAddAnotherWay: () => void;
	/** Opens Add a server, where the sample server is added. */
	onTrySample: () => void;
}

/**
 * The home screen before any server is added: how to start one and pair with it. The content
 * stays a readable column on a wide (unfolded) screen instead of stretching the card.
 */
export function FirstOpen({ onScan, onAddAnotherWay, onTrySample }: FirstOpenProps) {
	const total = COPY.steps.length;
	return (
		<View style={styles.column} testID="first-open">
			<View style={styles.intro}>
				<Heading level={2}>{COPY.heading}</Heading>
				<Text tone="muted" paragraph={true}>
					{COPY.lead}
				</Text>
			</View>
			<Card>
				{COPY.steps.map((step, index) => (
					<Fragment key={step.title}>
						{index === 0 ? null : <View className="ml-[52px] h-px bg-border-subtle" />}
						<StepRow step={step} number={index + 1} total={total} />
					</Fragment>
				))}
			</Card>
			<PillButton
				label={COPY.scan}
				onPress={onScan}
				accessibilityHint="Opens the camera to scan the code mdxserve pair prints"
			/>
			<Pressable
				role="link"
				onPress={onAddAnotherWay}
				accessibilityLabel={COPY.other}
				accessibilityHint="Opens Add a server, with the servers found nearby and Add manually"
				className="min-h-[44px] items-center justify-center self-center px-4"
			>
				<Text weight="semibold" tone="accent">
					{COPY.other}
				</Text>
			</Pressable>
			{/* A1: the sample server, one quiet line under the ways to add a real one. The whole line
			    is the link, so its target is 44 points tall like the others. */}
			<Pressable
				role="link"
				onPress={onTrySample}
				accessibilityLabel={COPY.sample}
				accessibilityHint="Opens Add a server, where you can add the sample server"
				style={styles.sample}
				className="min-h-[44px] justify-center px-4"
			>
				<Text size="sm" tone="muted" paragraph={true} className="text-center">
					{`${COPY.sampleLead} `}
					<Text size="sm" weight="semibold" tone="accent">
						{COPY.sample}
					</Text>
					.
				</Text>
			</Pressable>
		</View>
	);
}

/** One numbered step. VoiceOver reads it as one item: "Step 1 of 3, …". */
function StepRow({ step, number, total }: { step: Step; number: number; total: number }) {
	const label = [`Step ${number} of ${total}`, step.title, step.command, step.note]
		.filter((part) => part !== undefined)
		.join(", ");
	// The first step is the one to do now: its number is filled, the others outlined.
	const badge = number === 1 ? "bg-surface-accent" : "border border-border-accent bg-transparent";
	return (
		<View className="flex-row gap-3 p-3.5" accessible={true} accessibilityLabel={label}>
			<View className={`h-[26px] w-[26px] items-center justify-center rounded-full ${badge}`}>
				{number === 1 ? (
					<Text size="sm" weight="bold" className="text-white">
						{String(number)}
					</Text>
				) : (
					<Text size="sm" weight="bold" tone="accent">
						{String(number)}
					</Text>
				)}
			</View>
			<View style={styles.stepText}>
				<Text weight="semibold" tone="heading">
					{step.title}
				</Text>
				{step.command === undefined ? null : (
					<View className="rounded-lg border border-border-subtle bg-surface-sunken px-2.5 py-2">
						<NativeText
							selectable={true}
							className="font-mono text-[length:var(--size-sm)] text-text-muted"
						>
							{step.command}
						</NativeText>
					</View>
				)}
				{step.note === undefined ? null : (
					<Text size="sm" tone="muted">
						{step.note}
					</Text>
				)}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	column: { gap: 14, width: "100%", maxWidth: 480, alignSelf: "center", paddingTop: 8 },
	intro: { gap: 6 },
	stepText: { flex: 1, minWidth: 0, gap: 8 },
	// Close under "Add another way", whose 44 pt tap target already leaves room.
	sample: { marginTop: -14 },
});
