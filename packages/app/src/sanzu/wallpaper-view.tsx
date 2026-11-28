import { createEffect, For, onCleanup, onMount, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import {
  applyWallpaper,
  clearWallpaper,
  closeWallpaperPanel,
  setWallpaperBlur,
  setWallpaperDim,
  setWallpaperFit,
  startWallpaper,
  syncWallpaperAttribute,
  wallpaper,
  type WallpaperFit,
} from "@/sanzu/wallpaper"
import "./wallpaper.css"

const FITS: ReadonlyArray<{ value: WallpaperFit; key: string }> = [
  { value: "cover", key: "sidebar.sanzu.wallpaper.fit.cover" },
  { value: "contain", key: "sidebar.sanzu.wallpaper.fit.contain" },
]

/** The image layer. Mounted once in the shell, above the window background and below every panel. */
export function WallpaperBackground() {
  onMount(() => {
    void startWallpaper()
  })

  // The document attribute is what turns structural surfaces to glass; without a painted image it stays off, so a
  // removed wallpaper restores the opaque default everywhere at once.
  createEffect(syncWallpaperAttribute)

  onCleanup(() => {
    if (typeof document === "undefined") return
    delete document.documentElement.dataset.sanzuWallpaper
  })

  return (
    <Show when={wallpaper().url}>
      {(url) => {
        // One filter string: the user's blur first, then the fixed grade that keeps a photo wallpaper from reading
        // flat or washed out once glass panels sit over it.
        const sharpen = "saturate(1.12) contrast(1.04) brightness(1.02)"
        const blur = wallpaper().blur

        return (
          <div data-slot="sanzu-wallpaper" aria-hidden="true" class="pointer-events-none fixed inset-0 overflow-hidden">
            {/* An <img> instead of a CSS background: the decoded pixels are composited once at window resolution, with no
                background-repeat/size pass and no second decode on a re-render. `object-fit` keeps the same cover/contain
                semantics the fit control offers. */}
            <img
              data-slot="sanzu-wallpaper-image"
              src={url()}
              alt=""
              draggable={false}
              decoding="async"
              class="absolute inset-0 size-full select-none"
              style={{
                "object-fit": wallpaper().fit,
                "object-position": "center",
                filter: blur > 0 ? `blur(${blur}px) ${sharpen}` : sharpen,
                // The blur softens the edge of the image; the scale keeps the border of the window filled.
                transform: blur > 0 ? "scale(1.05)" : undefined,
              }}
            />
          </div>
        )
      }}
    </Show>
  )
}

/**
 * Wallpaper panel: pick an image, choose how it fills the window, and dim or blur it until the interface reads clean.
 * The panel closes on outside pointerdown or Escape; the dock's own button toggles it.
 */
export function WallpaperPanel() {
  const language = useLanguage()

  let surface: HTMLDivElement | undefined
  let fileInput: HTMLInputElement | undefined

  onMount(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || surface?.contains(event.target)) return
      // The dock's own controls handle their own clicks, including the toggle that closes this panel.
      if (event.target instanceof Element && event.target.closest("[data-sanzu-dock-root]")) return
      closeWallpaperPanel()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeWallpaperPanel()
    }

    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown)

    onCleanup(() => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown)
    })
  })

  const pick = () => fileInput?.click()

  const picked = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]

    // Clearing the value lets the same file be picked again after Remove.
    input.value = ""

    if (file) void applyWallpaper(file)
  }

  return (
    <div
      ref={surface}
      data-slot="sanzu-wallpaper-panel"
      role="dialog"
      aria-label={language.t("sidebar.sanzu.wallpaper")}
      class="pointer-events-auto w-[272px] rounded-xl border border-v2-border-border-base bg-v2-background-bg-base/95 p-3 text-v2-text-text-base shadow-[var(--v2-elevation-floating)] backdrop-blur-md"
    >
      <div class="mb-2.5 flex items-center gap-2">
        <Icon name="wallpaper" class="shrink-0 text-v2-icon-icon-accent" />
        <span class="flex-1 text-[12px] leading-[var(--line-height-compact)] font-[600]">
          {language.t("sidebar.sanzu.wallpaper")}
        </span>
        <button
          type="button"
          data-slot="sanzu-wallpaper-close"
          aria-label={language.t("common.close")}
          onClick={closeWallpaperPanel}
          class="flex size-6 items-center justify-center rounded-md text-v2-text-text-faint transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
        >
          <Icon name="close" size="small" />
        </button>
      </div>

      <Show
        when={wallpaper().url}
        fallback={
          <p class="mb-2.5 text-[11px] leading-[var(--line-height-compact)] text-v2-text-text-faint">
            {language.t("sidebar.sanzu.wallpaper.empty")}
          </p>
        }
      >
        <div class="mb-2.5 flex items-center gap-2 rounded-lg border border-v2-border-border-base/70 bg-v2-background-bg-deep/60 p-1.5">
          <span
            aria-hidden="true"
            class="size-8 shrink-0 rounded-[5px] border border-v2-border-border-base bg-cover bg-center"
            style={{ "background-image": `url(${wallpaper().url})` }}
          />
          <span class="min-w-0 flex-1 truncate text-[11px] leading-[var(--line-height-compact)] text-v2-text-text-base">
            {wallpaper().name || language.t("sidebar.sanzu.wallpaper.applied")}
          </span>
          <Show when={wallpaper().width > 0}>
            <span class="shrink-0 text-[10px] leading-[var(--line-height-compact)] tabular-nums text-v2-text-text-faint">
              {wallpaper().width}×{wallpaper().height}
            </span>
          </Show>
          <Icon name="check" size="small" class="shrink-0 text-v2-icon-icon-accent" />
        </div>
      </Show>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        class="hidden"
        tabindex={-1}
        aria-hidden="true"
        onChange={picked}
      />

      <button
        type="button"
        data-slot="sanzu-wallpaper-choose"
        disabled={wallpaper().busy}
        onClick={pick}
        class="flex h-8 w-full items-center justify-center gap-2 rounded-lg bg-v2-icon-icon-accent/16 text-[12px] leading-[var(--line-height-compact)] font-[560] text-v2-icon-icon-accent transition-colors hover:bg-v2-icon-icon-accent/24 focus-visible:bg-v2-icon-icon-accent/24 focus-visible:outline-none disabled:opacity-60"
      >
        <Icon name="photo" size="small" />
        <span>
          {language.t(
            wallpaper().busy
              ? "sidebar.sanzu.wallpaper.working"
              : wallpaper().url
                ? "sidebar.sanzu.wallpaper.replace"
                : "sidebar.sanzu.wallpaper.choose",
          )}
        </span>
      </button>

      <Show when={wallpaper().url}>
        <div class="mt-3 flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <span class="text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint">
              {language.t("sidebar.sanzu.wallpaper.fit")}
            </span>
            <div
              role="group"
              aria-label={language.t("sidebar.sanzu.wallpaper.fit")}
              class="grid grid-cols-2 gap-1 rounded-lg border border-v2-border-border-base p-0.5"
            >
              <For each={FITS}>
                {(entry) => (
                  <button
                    type="button"
                    data-slot="sanzu-wallpaper-fit"
                    data-fit={entry.value}
                    aria-pressed={wallpaper().fit === entry.value}
                    onClick={() => setWallpaperFit(entry.value)}
                    class="h-6 rounded-md text-[11px] leading-[var(--line-height-compact)] font-[560] transition-colors focus-visible:outline-none"
                    classList={{
                      "bg-v2-icon-icon-accent/16 text-v2-icon-icon-accent": wallpaper().fit === entry.value,
                      "text-v2-text-text-faint hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base":
                        wallpaper().fit !== entry.value,
                    }}
                  >
                    {language.t(entry.key)}
                  </button>
                )}
              </For>
            </div>
          </div>

          <label class="flex flex-col gap-1.5">
            <span class="flex items-baseline justify-between text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint">
              {language.t("sidebar.sanzu.wallpaper.dim")}
              <span class="tabular-nums text-v2-text-text-base">{wallpaper().dim}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="95"
              step="5"
              value={wallpaper().dim}
              aria-label={language.t("sidebar.sanzu.wallpaper.dim")}
              onInput={(event) => setWallpaperDim(Number(event.currentTarget.value))}
              class="w-full accent-[var(--v2-icon-icon-accent)]"
            />
          </label>

          <label class="flex flex-col gap-1.5">
            <span class="flex items-baseline justify-between text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint">
              {language.t("sidebar.sanzu.wallpaper.blur")}
              <span class="tabular-nums text-v2-text-text-base">{wallpaper().blur}px</span>
            </span>
            <input
              type="range"
              min="0"
              max="32"
              step="2"
              value={wallpaper().blur}
              aria-label={language.t("sidebar.sanzu.wallpaper.blur")}
              onInput={(event) => setWallpaperBlur(Number(event.currentTarget.value))}
              class="w-full accent-[var(--v2-icon-icon-accent)]"
            />
          </label>

          <button
            type="button"
            data-slot="sanzu-wallpaper-remove"
            onClick={clearWallpaper}
            class="flex h-7 items-center justify-center gap-1.5 rounded-lg text-[11px] leading-[var(--line-height-compact)] font-[560] text-v2-text-text-faint transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:outline-none"
          >
            <Icon name="trash" size="small" />
            <span>{language.t("sidebar.sanzu.wallpaper.remove")}</span>
          </button>
        </div>
      </Show>

      <Show when={wallpaper().error}>
        {(error) => (
          <p role="alert" class="mt-2 text-[11px] leading-[var(--line-height-compact)] text-v2-state-fg-danger">
            {language.t(
              error() === "type"
                ? "sidebar.sanzu.wallpaper.error.type"
                : error() === "decode"
                  ? "sidebar.sanzu.wallpaper.error.decode"
                  : "sidebar.sanzu.wallpaper.error.store",
            )}
          </p>
        )}
      </Show>
    </div>
  )
}
