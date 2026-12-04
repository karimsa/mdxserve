import { createContext } from "react";

/**
 * Opens the settings dialog of the block builtin around the reader (apps/web/src/MdSection.tsx
 * provides it for an `ApiExplorer`). Undefined where there is none: a reader who may not edit,
 * or a builtin rendered outside a document's editable blocks.
 */
export const BlockSettingsContext = createContext<(() => void) | undefined>(undefined);
