import { TextInput } from "react-native";
import { useResolveClassNames } from "uniwind";

export interface SearchFieldProps {
	value: string;
	onChange(value: string): void;
	placeholder: string;
	label: string;
}

/**
 * The toolbar's filter field: a search field with the system's clear button, which corrects
 * and capitalizes nothing, since it is matched against paths and methods. The web's is a plain
 * `<input type="search">` (SearchField.web.tsx).
 */
export function SearchField({ value, onChange, placeholder, label }: SearchFieldProps) {
	const { color: placeholderColor } = useResolveClassNames("text-text-subtle");
	return (
		<TextInput
			value={value}
			onChangeText={onChange}
			placeholder={placeholder}
			placeholderTextColor={typeof placeholderColor === "string" ? placeholderColor : undefined}
			aria-label={label}
			clearButtonMode="while-editing"
			returnKeyType="search"
			autoCapitalize="none"
			autoCorrect={false}
			spellCheck={false}
			className="min-w-0 flex-1 py-[7px] font-sans text-[length:13px] text-text-heading"
		/>
	);
}
