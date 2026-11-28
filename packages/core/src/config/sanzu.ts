// Built-in defaults for SanzuCode.
//
// No providers are registered here. The provider list is whatever the operator connects or writes into their own
// config; a clean install opens with an empty provider list and no dangling default model. This document loads below
// the global config directory, so every user and project document still wins.

import { Document, Info } from "@opencode/schema/config"
import type { Entry } from "@opencode/schema/config"

export const document = new Document({
  type: "document",
  info: new Info({
    // A background summarizer runs a second inference competing with the reply the operator is waiting for, so the
    // summary is written when compaction actually happens instead.
    compaction: { background: false },
    // Keep-alive requests exist to hold a provider-side prompt cache warm. There is no global provider to keep warm.
    warming: false,
  }),
})

/** Loaded above system config so every user/project document still wins. */
export const entries = (): Entry[] => [document]
