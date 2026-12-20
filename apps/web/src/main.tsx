import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/geist";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import "./workshop.css";
import "./integrations.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
