import { TextInput } from "react-native";

export interface SearchFieldProps {
	value: string;
	onChange(value: string): void;
	placeholder: string;
	label: string;
}

/** The toolbar's filter field. The web's is a plain `<input type="search">` (SearchField.web.tsx). */
export function SearchField({ value, onChange, placeholder, label }: SearchFieldProps) {
	return (
		<TextInput
			value={value}
			onChangeText={onChange}
			placeholder={placeholder}
			aria-label={label}
			className="min-w-0 flex-1 py-[7px] font-sans text-[length:13px] text-text-heading"
		/>
	);
}
