import type { BedStay, Episode, ProfileEntry, ProfileWarning } from "@/lib/stayHistory";

export type Resident = {
  id: string; first_name: string; last_name: string; date_of_birth: string | null; pass_id: string | null; notes: string | null; version: number; is_demo: boolean;
};
export type Stay = BedStay & {
  lodge_code: string; room_code: string; room_kind: "room" | "apartment"; bed_number: number; out_decided_at: string | null; out_decided_by_name: string | null; version: number;
};
export type StayEpisode = Episode<Stay>;
/** `list` undefined enquanto carrega. Um erro nunca vira lista vazia. */
export type HandoverState = { list: ProfileEntry[] | undefined; hasMore: boolean; busy: boolean; failed: boolean; load: () => void };
/** undefined enquanto carrega; null se falhou. */
export type Loaded<T> = T[] | null | undefined;
export type { ProfileEntry, ProfileWarning };
