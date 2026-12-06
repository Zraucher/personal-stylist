export type SetupStep = { id: "city" | "basics" | "palette" | "fit" | "alerts"; label: string; href: string; done: boolean };

/** First-run checklist: what a new person still needs to do before the picks get good. */
export function setupSteps(
  p: { location: string | null; closetSize: number; hasPalette: boolean; hasFit?: boolean; alertsDecided?: boolean },
  thin = 8
): SetupStep[] {
  return [
    { id: "basics", label: "Tick the basics you own", href: "/closet/basics", done: p.closetSize >= thin },
    { id: "city", label: "Add your city for real weather", href: "/profile", done: !!p.location?.trim() },
    { id: "palette", label: "Find your colors", href: "/profile#color", done: p.hasPalette },
    { id: "fit", label: "Add your sizes or favorite brands", href: "/profile#fit", done: !!p.hasFit },
    // Done once they turn notifications on or say "Not now": either way they've been asked.
    { id: "alerts", label: "Get your outfit each morning", href: "/profile#notifications", done: !!p.alertsDecided },
  ];
}
