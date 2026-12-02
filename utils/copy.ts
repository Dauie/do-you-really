// Every user-facing string lives here. Translate this file to add a language.

export const copy = {
  brand: 'Do You Really?',
  money: (amount: number): string => '$' + amount.toFixed(2),
  initial: {
    title: 'Do you really need this?',
    amountLabel: 'How much is this cart?',
    decline: "I don't need it",
    stillWant: 'Still want it',
    essential: "It's essential",
    invalidAmount: 'Enter the cart amount first.',
  },
  reflection: {
    title: 'Small stuff. Breathe.',
    sub: 'Bandit is counting with you.',
    unlock: 'Unlock checkout',
  },
  waiting: {
    title: 'This cart is on ice.',
    sub: 'Come back when the wait ends. Or let it go.',
    decline: "I don't need it",
  },
  reask: {
    title: 'The wait is over.',
    sub: 'Still want it?',
    cart: 'Cart amount',
    yes: 'Yes — unlock checkout',
    no: "No — I don't need it",
  },
  pass: {
    title: 'Use an essentials pass?',
    use: 'Use a pass',
    back: 'Back',
  },
  noPass: {
    title: 'No passes left this week.',
    sub: 'Wait it out, or let it go.',
    wait: 'Start the wait',
    decline: "I don't need it",
  },
  decisionLabels: {
    declined: 'Let go',
    resisted: 'Resisted',
    essential: 'Essential pass',
    unlocked: 'Unlocked',
    reflected: 'Reflected',
  },
};
