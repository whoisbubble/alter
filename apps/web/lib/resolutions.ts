// Oscarsson et al., PLOS ONE (2020), Fig. 1. Published rounded shares of
// the FIRST resolution, among 1,062 participants. Not individual scores.
export const resolutions = {
  work: { label: "Работа и учёба", percent: 4 },
  family: { label: "Друзья и семья", percent: 2 },
  hobby: { label: "Хобби", percent: 1 },
} as const;
export type Resolution = keyof typeof resolutions;
export const resolutionDOI = "10.1371/journal.pone.0234097";
export function topicFor(priority?: string): Resolution | undefined {
  switch (priority) {
    case "Карьера":
    case "Обучение":
      return "work";
    case "Близкие":
      return "family";
    default:
      return;
  }
}
export function isResolution(value: unknown): value is Resolution {
  return typeof value === "string" && Object.hasOwn(resolutions, value);
}
