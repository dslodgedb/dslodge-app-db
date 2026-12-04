import { lazy, type ComponentType } from "react";

// Telas sob demanda: cada uma vira um arquivo que só baixa quando aberta.
export function page<T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}
