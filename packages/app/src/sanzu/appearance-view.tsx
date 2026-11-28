import { For, onCleanup, onMount, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { appearance, closeAppearancePanel, setBackgroundColor } from "@/sanzu/appearance"

/** A balanced set: near-blacks, cool and warm darks, one mid grey, one light. */
const PRESETS = [
  "#0a0a0c",
  "#121216",
  "#161a24",
  "#101a2b",
  "#171021",
  "#0e1a16",
  "#1c1210",
  "#1e1e24",
  "#2a2f3a",
  "#3a2b33",
  "#e9e6df",
  "#f6f6f8",
] as const

/**
 * Appearance panel: one colour, applied to the whole background ramp. Presets cover the usual picks; the native colour
 * input takes anything else. "Theme default" clears the inline tokens so the active theme owns the background again.
 */
export function AppearancePanel() {
  const language = useLanguage()

  let surface: HTMLDivElement | undefined

  onMount(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || surface?.contains(event.target)) return
      if (event.target instanceof Element && event.target.closest("[data-sanzu-dock-root]")) return
      closeAppearancePanel()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAppearancePanel()
    }

    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown)

    onCleanup(() => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown)
    })
  })

  const current = () => appearance().color

  return (
    <div
      ref={surface}
      data-slot="sanzu-appearance-panel"
      role="dialog"
      aria-label={language.t("sidebar.sanzu.appearance")}
      class="pointer-events-auto w-[272px] rounded-xl border border-v2-border-border-base bg-v2-background-bg-base/95 p-3 text-v2-text-text-base shadow-[var(--v2-elevation-floating)] backdrop-blur-md"
    >
      <div class="mb-2.5 flex items-center gap-2">
        <Icon name="appearance" class="shrink-0 text-v2-icon-icon-accent" />
        <span class="flex-1 text-[12px] leading-[var(--line-height-compact)] font-[600]">
          {language.t("sidebar.sanzu.appearance")}
        </span>
        <button
          type="button"
          data-slot="sanzu-appearance-close"
          aria-label={language.t("common.close")}
          onClick={closeAppearancePanel}
          class="flex size-6 items-center justify-center rounded-md text-v2-text-text-faint transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
        >
          <Icon name="close" size="small" />
        </button>
      </div>

      <p class="mb-2.5 text-[11px] leading-[var(--line-height-compact)] text-v2-text-text-faint">
        {language.t("sidebar.sanzu.appearance.description")}
      </p>

      <div
        role="group"
        aria-label={language.t("sidebar.sanzu.appearance.background")}
        class="grid grid-cols-6 gap-1.5"
      >
        <For each={PRESETS}>
          {(color) => (
            <button
              type="button"
              data-slot="sanzu-appearance-swatch"
              data-color={color}
              aria-label={language.t("sidebar.sanzu.appearance.preset", { color })}
              aria-pressed={current() === color}
              onClick={() => setBackgroundColor(color)}
              class="relative flex size-8 items-center justify-center rounded-md border transition-transform focus-visible:outline-none hover:scale-105 active:scale-95"
              classList={{
                "border-v2-icon-icon-accent ring-1 ring-v2-icon-icon-accent": current() === color,
                "border-v2-border-border-base": current() !== color,
              }}
              style={{ "background-color": color }}
            >
              <Show when={current() === color}>
                <Icon
                  name="check"
                  size="small"
                  class={color === "#e9e6df" || color === "#f6f6f8" ? "text-black/70" : "text-white/80"}
                />
              </Show>
            </button>
          )}
        </For>
      </div>

      <label class="mt-3 flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-v2-border-border-base px-2 text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base">
        <span
          aria-hidden="true"
          class="size-4 shrink-0 rounded-[3px] border border-v2-border-border-base"
          style={{ "background-color": current() ?? "var(--v2-background-bg-deep)" }}
        />
        <span class="flex-1">{language.t("sidebar.sanzu.appearance.custom")}</span>
        <input
          type="color"
          data-slot="sanzu-appearance-input"
          aria-label={language.t("sidebar.sanzu.appearance.custom")}
          value={current() ?? "#121216"}
          onInput={(event) => setBackgroundColor(event.currentTarget.value)}
          class="size-5 cursor-pointer appearance-none rounded-[3px] border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0"
        />
      </label>

      <button
        type="button"
        data-slot="sanzu-appearance-reset"
        disabled={current() === undefined}
        onClick={() => setBackgroundColor(undefined)}
        class="mt-2 flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none disabled:opacity-50"
      >
        <Icon name="token-reset" size="small" />
        <span>{language.t("sidebar.sanzu.appearance.reset")}</span>
      </button>
    </div>
  )
}
