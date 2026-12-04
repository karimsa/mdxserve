import type { SearchFieldProps } from "./SearchField";

/**
 * The toolbar's filter field: a plain `<input type="search">`, so the browser's own clear
 * button and Escape work, and react-native-web's `TextInput` stays out of the bundle.
 */
export function SearchField({ value, onChange, placeholder, label }: SearchFieldProps) {
	return (
		<input
			type="search"
			value={value}
			onChange={(event) => onChange(event.target.value)}
			placeholder={placeholder}
			aria-label={label}
			className="min-w-0 flex-1 border-0 bg-transparent py-[7px] font-sans text-[length:13px] text-text-heading outline-none placeholder:text-text-subtle"
		/>
	);
}
