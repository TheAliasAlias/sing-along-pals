// Shared audio math. Kept separate so engines never import each other.

export function midiToFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function centsRatio(cents) {
  return 2 ** (cents / 1200);
}
