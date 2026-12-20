/** One-line explanations behind tap-to-reveal "?" buttons. Plain language, no statistics. */
export const HELP: Record<string, { label: string; text: string }> = {
  answer: {
    label: 'What does this mean?',
    text: 'The chance is how likely you are to shoot at least your target on a day like this: a rough guide, not a promise. The likely bag covers about 8 days in 10; a day outside it is unusual but happens.',
  },
  holdback: {
    label: 'What is this?',
    text: "Rests your best drives on easy days. Pick how sure you want to be of your target, and the app uses the lightest set of drives that still gets you there. If no set can, it says so and shows the best chance instead.",
  },
};

export function helpHTML(key: keyof typeof HELP & string, open: ReadonlySet<string>, mode: 'link' | 'icon' = 'link'): string {
  const h = HELP[key]!;
  const isOpen = open.has(key);
  const btn = mode === 'icon'
    ? `<button type="button" class="helpicon" data-help="${key}" aria-expanded="${isOpen}" aria-label="${h.label}" data-testid="help-btn-${key}">?</button>`
    : `<button type="button" class="linkbtn" data-help="${key}" aria-expanded="${isOpen}" data-testid="help-btn-${key}">${h.label}</button>`;
  return `${btn}${isOpen ? `<p class="helptext" role="note" data-testid="help-${key}">${h.text}</p>` : ''}`;
}
