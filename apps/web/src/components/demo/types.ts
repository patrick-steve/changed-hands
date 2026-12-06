// The demo's API types. Single source of truth: apps/web/src/lib/api/types.ts (owned by -a9).
export type {
  Hex,
  NameState,
  Pin,
  Verdict,
  PayResult,
  AgentResult,
  MainnetVerdict,
  MutePanel,
  SessionResult,
  TakeResult,
  RevokeResult,
  StatsResult,
} from "@/lib/api/types";

import type { PayResult } from "@/lib/api/types";

/** Bloxchain governed-account outcome on a PayResult (absent when there was no on-chain attempt). */
export type Governance = NonNullable<PayResult["governance"]>;
