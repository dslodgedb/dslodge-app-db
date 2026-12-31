import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { Tabs } from "@/components/Tabs";
import { useI18n } from "@/i18n";
import { useActiveLodge } from "@/lib/activeLodge";
import { HouseHome } from "./home/HouseHome";
import { ManagementHome } from "./home/ManagementHome";

/** Home: o Admin vê as duas casas; as contas de casa e o Office, a própria casa; Float e quem está sem posto, as duas, uma por vez. */
export function Today() {
  const { t } = useI18n();
  const { lodges, post, isManagement, isStation } = useAuth();
  const { activeId } = useActiveLodge();
  const [chosen, setChosen] = useState<string | null>(null);
  const office = post?.function === "office" ? post.lodge_id : null;
  const roaming = !isManagement && !isStation && !office && lodges.length > 1;
  const own = office ?? ((roaming && chosen) || activeId || lodges[0]?.id);
  return (
    <section className="page today">
      {roaming && <Tabs label={t("home.view")} value={own} onChange={setChosen} items={lodges.map((l) => ({ value: l.id, label: l.short_name }))} />}
      {isManagement ? <ManagementHome /> : own && <HouseHome key={own} lodgeId={own} alertIds={roaming ? lodges.map((l) => l.id) : undefined} />}
    </section>
  );
}
