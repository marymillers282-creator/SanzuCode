import { onCleanup, onMount, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@opencode/ui/icon"
import { Tooltip } from "@opencode/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { jailbreakEnabled, onJailbreakChange, toggleJailbreak, writeAgentsMd } from "@/sanzu/jailbreak"
import { appearance, closeAppearancePanel, startAppearance, toggleAppearancePanel } from "@/sanzu/appearance"
import { AppearancePanel } from "@/sanzu/appearance-view"
import { closeWallpaperPanel, toggleWallpaperPanel, wallpaper, wallpaperApplied } from "@/sanzu/wallpaper"
import { WallpaperPanel } from "@/sanzu/wallpaper-view"
import "./sanzu-dock.css"

type Status = { kind: "idle" } | { kind: "writing" } | { kind: "written" } | { kind: "failed" } | { kind: "reset" }

/** Clearance from the window's bottom and side edges. */
const EDGE_INSET = 12

/**
 * The Sanzu dock: two labelled bars pinned to the window's bottom corners. They sit in the corner on every route,
 * including sessions with a composer, and float above both the sidebar and the timeline.
 *
 * The left bar owns `Inject JB` and `Reset Token`. `Inject JB` flips the operator directive and writes `AGENTS.md`
 * into the active project. `Reset Token` runs the reset the titlebar owns — re-arm the budget, rebase the counter,
 * zero the stored accounting, relaunch — so the conversation and the context survive while the budget starts over.
 * The right bar owns `Wallpaper` and `Appearance`; each closes the other so only one panel is ever on screen.
 *
 * Every glyph is 20-unit artwork drawn square-capped and rendered at `size="large"`, so each bar reads as one set.
 * With a wallpaper behind them the bars switch to their liquid treatment: a soft blob that follows the pointer, a
 * sheen that sweeps on hover, and a press that dimples instead of snapping.
 */
export function SanzuDock(props: {
  directory: string | undefined
  endpoint: { url: string; password?: string } | undefined
  sessionID: string | undefined
  onReset: () => void
}) {
  const language = useLanguage()

  const [dock, setDock] = createStore({
    enabled: jailbreakEnabled(),
    status: { kind: "idle" } as Status,
  })

  let timer: ReturnType<typeof setTimeout> | undefined

  const flash = (next: Status, hold = 2400) => {
    setDock("status", next)
    clearTimeout(timer)
    if (next.kind === "idle") return
    timer = setTimeout(() => setDock("status", { kind: "idle" }), hold)
  }

  onMount(startAppearance)

  onCleanup(onJailbreakChange((value) => setDock("enabled", value)))

  onCleanup(() => clearTimeout(timer))

  const inject = () => {
    toggleJailbreak()

    if (!dock.enabled) return flash({ kind: "idle" })

    const directory = props.directory
    const endpoint = props.endpoint

    if (!directory || !endpoint) return flash({ kind: "failed" })

    flash({ kind: "writing" })

    void writeAgentsMd({ url: endpoint.url, password: endpoint.password, directory }).then(
      () => flash({ kind: "written" }),
      () => flash({ kind: "failed" }),
    )
  }

  const reset = () => {
    if (!props.sessionID) return flash({ kind: "failed" })

    props.onReset()

    flash({ kind: "reset" }, 1400)
  }

  const openWallpaper = () => {
    closeAppearancePanel()
    toggleWallpaperPanel()
  }

  const openAppearance = () => {
    closeWallpaperPanel()
    toggleAppearancePanel()
  }

  const statusIcon = () =>
    dock.status.kind === "failed" ? "warning" : dock.status.kind === "writing" ? "refresh" : "check"

  const statusText = () =>
    language.t(
      dock.status.kind === "failed"
        ? "sidebar.sanzu.writeFailed"
        : dock.status.kind === "writing"
          ? "sidebar.sanzu.writing"
          : dock.status.kind === "reset"
            ? "sidebar.sanzu.tokensReset"
            : "sidebar.sanzu.written",
    )

  const barClass =
    "pointer-events-auto flex items-stretch gap-1 rounded-xl border border-v2-border-border-base bg-v2-background-bg-base/95 p-1 shadow-xl backdrop-blur-md"

  return (
    <div
      data-slot="sanzu-dock"
      data-sanzu-dock-root
      data-placement="corner"
      class="pointer-events-none fixed inset-0 z-50 select-none"
    >
      <div
        data-sanzu-dock-side="left"
        class="pointer-events-none absolute flex flex-col items-start gap-2"
        style={{ bottom: `${EDGE_INSET}px`, left: `${EDGE_INSET}px` }}
      >
        <Show when={dock.status.kind !== "idle"}>
          <div
            data-slot="sanzu-dock-status"
            data-state={dock.status.kind}
            class="pointer-events-auto flex items-center gap-1.5 rounded-full border border-v2-border-border-base bg-v2-background-bg-base/95 px-2.5 py-1 text-[11px] leading-[var(--line-height-compact)] shadow-lg backdrop-blur-md"
            classList={{
              "text-v2-text-text-base": dock.status.kind === "written" || dock.status.kind === "reset",
              "text-v2-text-text-faint": dock.status.kind === "writing",
              "text-v2-state-fg-danger": dock.status.kind === "failed",
            }}
            aria-live="polite"
          >
            <Icon name={statusIcon()} size="small" />
            <span>{statusText()}</span>
          </div>
        </Show>

        <div data-slot="sanzu-dock-bar" data-side="left" class={barClass}>
          <Tooltip
            placement="top"
            value={
              <>
                {language.t("sidebar.sanzu.jailbreak")}
                <span class="text-v2-text-text-faint">
                  {" · "}
                  {language.t(dock.enabled ? "sidebar.sanzu.state.on" : "sidebar.sanzu.state.off")}
                </span>
              </>
            }
          >
            <button
              type="button"
              data-slot="sanzu-jailbreak"
              data-state={dock.enabled ? "on" : "off"}
              aria-label={language.t("sidebar.sanzu.jailbreak")}
              aria-pressed={dock.enabled}
              onClick={inject}
              class="sanzu-dock-button flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12px] leading-[var(--line-height-compact)] font-[560] transition-colors focus-visible:outline-none"
              classList={{
                "bg-v2-icon-icon-accent/16 text-v2-icon-icon-accent ring-1 ring-v2-icon-icon-accent/40 ring-inset hover:bg-v2-icon-icon-accent/24":
                  dock.enabled,
                "text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover active:bg-v2-overlay-simple-overlay-pressed":
                  !dock.enabled,
              }}
            >
              <Icon name="syringe" size="large" class="shrink-0" />
              <span class="whitespace-nowrap">{language.t("sidebar.sanzu.jailbreak")}</span>
            </button>
          </Tooltip>

          <span class="my-1.5 w-px shrink-0 bg-v2-border-border-base" aria-hidden="true" />

          <Tooltip placement="top" value={language.t("sidebar.sanzu.resetToken.description")}>
            <button
              type="button"
              data-slot="sanzu-reset-token"
              aria-label={language.t("sidebar.sanzu.resetToken")}
              onClick={reset}
              class="sanzu-dock-button flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-base transition-colors hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none active:bg-v2-overlay-simple-overlay-pressed"
            >
              <Icon name="token-reset" size="large" class="shrink-0" />
              <span class="whitespace-nowrap">{language.t("sidebar.sanzu.resetToken")}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      <div
        data-sanzu-dock-side="right"
        class="pointer-events-none absolute flex flex-col items-end gap-2"
        style={{ bottom: `${EDGE_INSET}px`, right: `${EDGE_INSET}px` }}
      >
        <Show when={wallpaper().panelOpen}>
          <WallpaperPanel />
        </Show>

        <Show when={appearance().panelOpen}>
          <AppearancePanel />
        </Show>

        <div data-slot="sanzu-dock-bar" data-side="right" class={barClass}>
          <Tooltip placement="top" value={language.t("sidebar.sanzu.wallpaper.description")}>
            <button
              type="button"
              data-slot="sanzu-wallpaper-toggle"
              data-state={wallpaperApplied() ? "on" : "off"}
              aria-label={language.t("sidebar.sanzu.wallpaper")}
              aria-expanded={wallpaper().panelOpen}
              aria-haspopup="dialog"
              onClick={openWallpaper}
              class="sanzu-dock-button flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-base transition-colors hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none active:bg-v2-overlay-simple-overlay-pressed"
              classList={{
                "bg-v2-overlay-simple-overlay-hover": wallpaper().panelOpen,
                "text-v2-icon-icon-accent": wallpaperApplied() && !wallpaper().panelOpen,
              }}
            >
              <Icon name="wallpaper" size="large" class="shrink-0" />
              <span class="whitespace-nowrap">{language.t("sidebar.sanzu.wallpaper")}</span>
            </button>
          </Tooltip>

          <span class="my-1.5 w-px shrink-0 bg-v2-border-border-base" aria-hidden="true" />

          <Tooltip placement="top" value={language.t("sidebar.sanzu.appearance.description")}>
            <button
              type="button"
              data-slot="sanzu-appearance-toggle"
              data-state={appearance().color ? "on" : "off"}
              aria-label={language.t("sidebar.sanzu.appearance")}
              aria-expanded={appearance().panelOpen}
              aria-haspopup="dialog"
              onClick={openAppearance}
              class="sanzu-dock-button flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-base transition-colors hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none active:bg-v2-overlay-simple-overlay-pressed"
              classList={{
                "bg-v2-overlay-simple-overlay-hover": appearance().panelOpen,
                "text-v2-icon-icon-accent": appearance().color !== undefined && !appearance().panelOpen,
              }}
            >
              <Icon name="appearance" size="large" class="shrink-0" />
              <span class="whitespace-nowrap">{language.t("sidebar.sanzu.appearance")}</span>
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
