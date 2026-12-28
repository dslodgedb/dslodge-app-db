import { useEffect } from "react";

/** Chama `load` agora, a cada 2 minutos e quando a janela volta a ter foco. `load` precisa ser estável. */
export function useRefresh(load: () => void): void {
  useEffect(() => {
    load();
    const id = window.setInterval(load, 120_000);
    window.addEventListener("focus", load);
    return () => { window.clearInterval(id); window.removeEventListener("focus", load); };
  }, [load]);
}
