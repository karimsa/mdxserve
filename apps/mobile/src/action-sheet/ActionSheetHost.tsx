import type { ReactNode } from "react";

/**
 * Where a list of choices is drawn. iOS draws its own action sheet (`ActionSheetIOS`), so here
 * the host adds nothing; Android's is ActionSheetHost.android.tsx.
 */
export function ActionSheetHost({ children }: { children: ReactNode }) {
	return children;
}
