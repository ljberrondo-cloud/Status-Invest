"use client";

import { useSyncExternalStore } from "react";

/**
 * App agregada a la pantalla de inicio (iPhone/Android). En el iPhone, window.print() no hace nada
 * en ese modo, así que ahí se explica cómo obtener el PDF en lugar de mostrar un botón que no responde.
 */
export function useStandalone() {
  return useSyncExternalStore(
    () => () => {},
    () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => false,
  );
}
