import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { ReasonDialog } from "@/components/ReasonDialog";
import { useToast } from "@/components/Toast";
import type { TaskSlot } from "./types";

/** Tira tarefas dos seus turnos com um motivo só; se uma já foi assinada, nenhuma sai. */
export function RemoveTasksDialog({ lodgeId, items, title, onClose, onDone }: { lodgeId: string; items: TaskSlot[]; title?: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const label = t(title ? "tasks.removeOne" : "tasks.removeMany");
  return (
    <ReasonDialog
      title={label}
      action={label}
      danger
      body={title ? <><p><strong>{title}</strong></p><p>{t("tasks.removeOneBody")}</p></> : <p>{t("tasks.removeManyBody", { n: items.length })}</p>}
      onClose={onClose}
      onConfirm={async (reason) => {
        const { error } = await supabase.rpc("dismiss_tasks", { p_lodge: lodgeId, p_items: items, p_reason: reason });
        if (error) return t(errorKey(error));
        toast.success(t("tasks.removed", { n: items.length }));
        onDone();
        return null;
      }}
    />
  );
}
