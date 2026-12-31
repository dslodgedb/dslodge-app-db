import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { HomeQuickBar } from "@/components/HomeQuickBar";
import { NoticeBoard } from "@/components/NoticeBoard";
import { Tabs } from "@/components/Tabs";
import { useI18n } from "@/i18n";
import { useActiveLodge } from "@/lib/activeLodge";
import { dublinParts } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useServerNow } from "@/lib/useRulerTicks";
import { HouseHome } from "./home/HouseHome";
import { ManagementHome } from "./home/ManagementHome";

/** Home: o Admin vê as duas casas; as contas de casa e o Office, a própria casa; Float e quem está sem posto, as duas, uma por vez. */
export function Today() {
  const { t } = useI18n();
  const { lodges, post, staff, isManagement, isStation } = useAuth();
  const { activeId } = useActiveLodge();
  const now = useServerNow();
  const [chosen, setChosen] = useState<string | null>(null);
  const office = post?.function === "office" ? post.lodge_id : null;
  const roaming = !isManagement && !isStation && !office && lodges.length > 1;
  const own = office ?? ((roaming && chosen) || activeId || lodges[0]?.id);
  return (
    <section className="page today">
      {!isManagement && <HomeQuickBar name={staffName(staff)} hour={dublinParts(now).hour} />}
      {!isManagement && own && <NoticeBoard lodgeId={roaming ? undefined : own} />}
      {roaming && <Tabs label={t("home.view")} value={own} onChange={setChosen} items={lodges.map((l) => ({ value: l.id, label: l.short_name }))} />}
      {isManagement ? <ManagementHome /> : own && <HouseHome key={own} lodgeId={own} alertIds={roaming ? lodges.map((l) => l.id) : undefined} />}
    </section>
  );
}
