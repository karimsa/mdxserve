import "./styles/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { RouterProvider } from "./router";
import { startTheme } from "./theme";

const container = document.getElementById("root");
if (!container) throw new Error("index.html is missing #root");

startTheme();

createRoot(container).render(
	<StrictMode>
		<RouterProvider>
			<App />
		</RouterProvider>
	</StrictMode>,
);
