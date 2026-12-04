import { useEffect, useId, useRef, useState, type ComponentRef } from "react";
import { Text, View } from "react-native";
import { Icon } from "../../primitives/Icon";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { nextIndex, type Focusable } from "./controls";
import { useDismiss } from "./dismiss";
import type { MenuProps } from "./Menu";
import { Popover } from "./Popover";
import { focusedElement } from "./reveal";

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
