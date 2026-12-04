import { useRef, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";

/** Something that can take focus: a pressable's host element. */
export interface Focusable {
	focus(): void;
}

/** The arrow, Home and End keys move along a list, wrapping at either end. */
export function nextIndex(key: string, index: number, count: number): number | null {
	if (key === "ArrowDown" || key === "ArrowRight") return (index + 1) % count;
	if (key === "ArrowUp" || key === "ArrowLeft") return (index - 1 + count) % count;
	if (key === "Home") return 0;
	if (key === "End") return count - 1;
	return null;
}

/** A labelled on/off switch (`role="switch"`): Enter or Space flips it. */
export function Switch({
	label,
	checked,
	onChange,
}: {
	label: string;
	checked: boolean;
	onChange(checked: boolean): void;
}) {
	return (
		<Pressable
			role="switch"
			aria-checked={checked}
			onPress={() => onChange(!checked)}
			className="group flex-row items-center gap-2 rounded-md py-1 pr-1"
			{...webProps({
				onKeyDown: (event: { key: string; preventDefault(): void }) => {
					if (event.key !== " ") return;
					event.preventDefault();
					onChange(!checked);
				},
			})}
		>
			<View
				className={`h-[15px] w-[26px] justify-center rounded-full p-0.5 web:transition-colors motion-reduce:transition-none ${
					checked ? "bg-surface-accent" : "bg-border-strong"
				}`}
			>
				<View
					className={`h-[11px] w-[11px] rounded-full bg-surface-card web:transition-transform motion-reduce:transition-none ${
						checked ? "translate-x-[11px]" : ""
					}`}
				/>
			</View>
			<Text
				className={`font-sans font-medium web:leading-none text-[length:var(--size-xs)] ${
					checked ? "text-text-heading" : "text-text-muted"
				}`}
			>
				{label}
			</Text>
		</Pressable>
	);
}

/** A pill that is pressed or not: a tag chip, "Changed only". */
export function ToggleChip({
	pressed,
	onPress,
	children,
}: {
	pressed: boolean;
	onPress(): void;
	children: ReactNode;
}) {
	return (
		<Pressable
			aria-pressed={pressed}
			// VoiceOver has no "pressed": a chip that is on reads as selected.
			accessibilityState={Platform.OS === "web" ? undefined : { selected: pressed }}
			onPress={onPress}
			className={`h-[30px] flex-row items-center gap-1.5 rounded-full border px-2.5 web:transition-colors ${
				pressed
					? "border-border-accent bg-surface-accent-soft"
					: "border-border-default bg-surface-card web:hover:border-border-strong"
			}`}
		>
			{children}
		</Pressable>
	);
}

/** A small segmented control whose options act as tabs over one panel. */
export function Segmented<Value extends string>({
	label,
	options,
	value,
	onSelect,
	controls,
}: {
	label: string;
	options: ReadonlyArray<{ value: Value; label: string }>;
	value: Value;
	onSelect(value: Value): void;
	/** The DOM id of the panel the tabs show. */
	controls: string;
}) {
	const refs = useRef(new Map<Value, Focusable>()).current;
	const index = options.findIndex((option) => option.value === value);
	return (
		<View
			role="tablist"
			aria-label={label}
			className="flex-row rounded-md bg-surface-hover p-0.5"
			{...webProps({
				onKeyDown: (event: { key: string; preventDefault(): void }) => {
					const next = nextIndex(event.key, index, options.length);
					if (next === null) return;
					event.preventDefault();
					const option = options[next]!;
					onSelect(option.value);
					refs.get(option.value)?.focus();
				},
			})}
		>
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<Pressable
						key={option.value}
						ref={
							((element: Focusable | null) => {
								if (element) refs.set(option.value, element);
								else refs.delete(option.value);
							}) as never
						}
						role="tab"
						aria-selected={selected}
						tabIndex={selected ? 0 : -1}
						onPress={() => onSelect(option.value)}
						className={`group rounded px-2 py-1 ${selected ? "bg-surface-card shadow-xs" : ""}`}
						{...webProps({ "aria-controls": controls })}
					>
						<Text
							className={`font-sans font-semibold web:leading-none text-[length:11px] ${
								selected ? "text-text-heading" : "text-text-muted web:group-hover:text-text-body"
							}`}
						>
							{option.label}
						</Text>
					</Pressable>
				);
			})}
		</View>
	);
}
