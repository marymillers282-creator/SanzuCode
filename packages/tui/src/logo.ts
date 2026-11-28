// Marker alphabet understood by the logo renderer:
//   ^ filled cell on the shadow, _ notch, ~ shadow-only cell, , shadow corner.
// Left block renders muted; the right block is the bright accent.
export const logo = {
  left: [
    "          ",
    "█▀▀▀ █▀▀█ █▀▀▄",
    "█▀▀▀ █▀▀█ █__█",
    "▀▀▀█ █▀▀▀ ▀~~▀",
    "▀▀▀▀ ▀▀▀▀ ▀▀▀▀",
  ],
  right: [
    "         ",
    "█▀▀█ █  █",
    "▄█▀▀ █  █",
    "█▄▄▄ █▄▄█",
    "▀▀▀▀ ▀▀▀▀",
  ],
}

export const go = {
  left: ["    ", "█▀▀█", "█__█", "▀▀▀▀"],
  right: ["    ", "█▀▀█", "█__█", "▀▀▀▀"],
}
