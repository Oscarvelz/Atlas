import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Las ventanas y lo que flota van fuera de los paneles, sobre toda la app. */
export const Over = ({ children }: { children: ReactNode }) => createPortal(children, document.querySelector(".app-root") ?? document.body);
