/** First-run walkthrough on the practice day. Pure data and helpers; the UI lives in main.ts. */
export interface TourStep { target: string | null; title: string; text: string }

export const TOUR_KEY = 'dp.tour.v1';

export const TOUR_STEPS: TourStep[] = [
  { target: '[data-testid="plan-hero"]', title: 'A practice day',
    text: 'Everything here is sample data, as the banner says. Nothing is a real shoot. Take half a minute to see how the screen works.' },
  { target: '[data-testid="plan-hero"]', title: 'The answer',
    text: 'The big figure is how likely you are to shoot at least your target. The bar shows the likely bag, and the dashed line is your target.' },
  { target: '[data-testid="plan-order"]', title: 'The drives',
    text: 'The five drives most likely to reach your target. The big number is birds expected to flush, and the bar is the likely range.' },
  { target: '[data-testid="conditions"]', title: 'Tell it about the morning',
    text: 'Set the wind, rain, temperature and beaters. The plan updates as you tap.' },
  { target: '[data-testid="drives-today"]', title: 'Drives you can use',
    text: "Switch a drive off if you can't use it. Use − and + if its rest days are wrong. A drive rested under 7 days is left out." },
  { target: '[data-testid="map-card"]', title: 'Where you will be',
    text: 'The numbers match the running order. The map works with no signal.' },
  { target: '.tabs [data-tab="drives"]', title: 'Your own ground',
    text: 'Locations is optional. It protects drive names and positions with a passphrase, loads your own map, and lets you place drives by tapping. If you forget the passphrase there is no recovery.' },
  { target: '.tabs [data-tab="model"]', title: 'How far to trust it',
    text: 'Accuracy shows whether the weather model beat a simple average on a season it had not seen. If it did not, the app says so and uses the average.' },
  { target: null, title: "That's it",
    text: 'This is a planning aid, not a safety tool. Tap ? at the top any time to see this again.' },
];

export const isLast = (i: number) => i >= TOUR_STEPS.length - 1;
export const clampStep = (i: number) => Math.min(Math.max(0, i), TOUR_STEPS.length - 1);

export function tourHTML(i: number): string {
  const s = TOUR_STEPS[clampStep(i)]!;
  return `<div class="tour" role="dialog" aria-modal="false" aria-labelledby="tour-h" data-testid="tour">
    <div class="tourtop"><h2 id="tour-h">${s.title}</h2><span class="muted small" data-testid="tour-count">${i + 1} of ${TOUR_STEPS.length}</span></div>
    <p>${s.text}</p>
    <progress class="tprog" value="${i + 1}" max="${TOUR_STEPS.length}" aria-label="Step ${i + 1} of ${TOUR_STEPS.length}"></progress>
    <div class="tourbar"><span class="grow"></span>
      <button type="button" class="ghost-btn" data-tour-act="skip">${isLast(i) ? 'Close' : 'Skip'}</button>
      ${i > 0 ? '<button type="button" class="ghost-btn" data-tour-act="back">Back</button>' : ''}
      <button type="button" class="primary-btn small" data-tour-act="next">${isLast(i) ? 'Done' : 'Next'}</button></div>
  </div>`;
}
