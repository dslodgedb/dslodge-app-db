import { useEffect, useState } from "react";

/** Estado da conexão, com quem o conhece melhor (uma consulta que falhou) podendo corrigi-lo. */
export function useOnlineState() {
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return [online, setOnline] as const;
}
export function useOnline(): boolean {
  return useOnlineState()[0];
}
