// Pose prompts shown to both people before each shot. Upper-body poses on purpose:
// the cut-out works best on heads and shoulders.
export const POSE_PROMPTS = [
  'Make half a heart each 🫶',
  'Lean in like you are sharing a secret',
  'Fake-sleep on each other’s shoulder',
  'Best surprised face!',
  'Blow a kiss across the screen',
  'Peace signs, maximum cuteness ✌️',
  'Pretend to boop each other’s nose',
  'Look at each other, not the camera',
  'Your “I miss you” face',
  'Squish your cheeks',
  'Both point at each other',
  'Biggest laugh you can fake',
  'Rest your chin on your hands, dreamy',
  'Pout like a duck 🦆',
  'Act like you just saw each other at the airport',
  'Hide half your face shyly',
  'Wink at the same time 😉',
  'Pretend to hold hands across the middle',
  'Serious model face 📸',
  'Cat paws 🐾',
  'Tilt your heads toward each other',
  'Thumbs up, very proud of us',
  'Pretend you are on a rollercoaster',
  'Hug yourself like it’s from them',
  'Whisper “I love you” into the camera',
  'Celebrity red carpet pose',
  'Grumpy face, then hold it',
  'Look up dreamily at the sky ☁️',
  'Frame your face with your hands',
  'Bunny ears on yourself 🐰',
  'Pretend to feed each other a snack',
  'Shocked by how cute you are',
  'Lean on the “wall” between you',
  'Both stick out your tongues',
  'Pretend it’s raining and you love it',
  'Hands on cheeks, so in love',
  'Sleepy morning face',
  'Pretend to clink glasses 🥂',
  'Strike a superhero pose',
  'Your favourite inside joke face',
];

/** Deterministic-enough pick of `n` distinct prompts. */
export function pickPrompts(n: number, rand: () => number = Math.random): string[] {
  const pool = [...POSE_PROMPTS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}
