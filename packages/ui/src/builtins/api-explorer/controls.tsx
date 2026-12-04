import { useEffect, useId, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Text, View } from "react-native";
import { Icon } from "../../primitives/Icon";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useDismiss } from "./dismiss";
import { Popover } from "./Popover";
import { focusedElement } from "./reveal";

/** Something that can take focus: a pressable's host element. */
interface Focusable {
	focus(): void;
}

/** The arrow, Home and End keys move along a list, wrapping at either end. */
function nextIndex(key: string, index: number, count: number): number | null {
	if (key === "ArrowDown" || key === "ArrowRight") return (index + 1) % count;
	if (key === "ArrowUp" || key === "ArrowLeft") return (index - 1 + count) % count;
	if (key === "Home") return 0;
	if (key === "End") return count - 1;
	return null;
}

interface MenuProps<Value extends string> {
	/** What the menu is for, read by assistive technology: "Show as", "Language". */
	label: string;
	/** The trigger's own accessible name, when it says more than `label`: "Language: Go". */
	triggerLabel?: string;
	items: ReadonlyArray<{ value: Value; label: string }>;
	value: Value;
	onSelect(value: Value): void;
	/** The trigger's content. */
	children: ReactNode;
	triggerClassName: string;
	/** Which edge of the trigger the menu lines up with. */
	align?: "left" | "right";
	/** Opens above the trigger (a footer's menu, near the bottom of a frame). */
	above?: boolean;
}

/**
 * A button that opens a menu of choices, one of them checked. The arrow keys move between the
 * choices, Enter or Space picks one, and Escape or a press outside closes it.
 */
export function Menu<Value extends string>({
	label,
	triggerLabel = label,
	items,
	value,
	onSelect,
	children,
	triggerClassName,
	align = "right",
	above = false,
}: MenuProps<Value>) {
	const [open, setOpen] = useState(false);
	const container = useRef<ComponentRef<typeof View>>(null);
	const layer = useRef<unknown>(null);
	const trigger = useRef<Focusable>(null);
	const itemRefs = useRef<Array<Focusable | null>>([]);
	const menuId = useId();

	const close = (returnFocus: boolean) => {
		setOpen(false);
		if (returnFocus) trigger.current?.focus();
	};
	useDismiss(open, [container, layer], close);

	useEffect(() => {
		if (!open) return;
		const checked = Math.max(
			0,
			items.findIndex((item) => item.value === value),
		);
		itemRefs.current[checked]?.focus();
	}, [open, items, value]);

	function onKeyDown(event: { key: string; preventDefault(): void }) {
		const active = focusedElement();
		const focused = itemRefs.current.findIndex((item) => item !== null && item === active);
		const next = nextIndex(event.key, focused, items.length);
		if (next !== null) {
			event.preventDefault();
			itemRefs.current[next]?.focus();
		} else if (event.key === "Tab") setOpen(false);
	}

	return (
		<View ref={container} className="relative">
			<Pressable
				ref={trigger as never}
				aria-label={triggerLabel}
				aria-expanded={open}
				onPress={() => setOpen((isOpen) => !isOpen)}
				className={triggerClassName}
				{...webProps({ "aria-haspopup": "menu", "aria-controls": open ? menuId : undefined })}
			>
				{children}
			</Pressable>
			{open ? (
				<Popover
					anchor={container}
					layer={layer}
					placement={above ? "above-end" : align === "right" ? "below-end" : "below-start"}
				>
					<View
						nativeID={menuId}
						role="menu"
						aria-label={label}
						className="min-w-[140px] rounded-[9px] border border-border-default bg-surface-card p-1 shadow-lg"
						{...webProps({ onKeyDown })}
					>
						{items.map((item, index) => {
							const checked = item.value === value;
							return (
								<Pressable
									key={item.value}
									ref={
										((element: Focusable | null) => {
											itemRefs.current[index] = element;
										}) as never
									}
									role="menuitemradio"
									aria-checked={checked}
									tabIndex={-1}
									onPress={() => {
										onSelect(item.value);
										close(true);
									}}
									className="flex-row items-center gap-2 rounded-md py-1.5 pr-3 pl-2 web:hover:bg-surface-hover web:focus-visible:bg-surface-hover"
									{...webProps({
										onKeyDown: (event: { key: string; preventDefault(): void }) => {
											if (event.key !== " ") return;
											event.preventDefault();
											onSelect(item.value);
											close(true);
										},
									})}
								>
									<View className="w-3.5">
										{checked ? <Icon name="check" size="sm" className="text-text-accent" /> : null}
									</View>
									<Text
										className={`font-sans leading-[1.3] text-[length:var(--size-sm)] ${
											checked ? "font-semibold text-text-heading" : "font-medium text-text-body"
										}`}
									>
										{item.label}
									</Text>
								</Pressable>
							);
						})}
					</View>
				</Popover>
			) : null}
		</View>
	);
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
				className={`font-sans font-medium leading-none text-[length:var(--size-xs)] ${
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
							className={`font-sans font-semibold leading-none text-[length:11px] ${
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
