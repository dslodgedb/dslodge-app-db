import { useAuth } from "@/auth/AuthProvider";
import { HomeQuickBar } from "@/components/HomeQuickBar";
import { useActiveLodge } from "@/lib/activeLodge";
import { dublinParts } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useServerNow } from "@/lib/useRulerTicks";
import { HouseHome } from "./home/HouseHome";
import { ManagementHome } from "./home/ManagementHome";

/** Home: o Admin vê as duas casas; todos os outros veem o plantão da própria casa. */
export function Today() {
  const { lodges, post, staff, isManagement } = useAuth();
  const { activeId } = useActiveLodge();
  const now = useServerNow();
  // O Float segue a casa do posto; a conta da casa usa sempre a sua.
  const own = post?.function === "office" && post.lodge_id ? post.lodge_id : activeId || lodges[0]?.id;
  return (
    <section className="page today">
      <HomeQuickBar name={staffName(staff)} hour={dublinParts(now).hour} />
      {isManagement ? <ManagementHome /> : own && <HouseHome key={own} lodgeId={own} />}
    </section>
  );
}
