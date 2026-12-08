// Pose prompts shown to both people before each shot. Each is one clear, upper-body pose (the
// cut-out works best on heads and shoulders) that reads in a single still photo: no motion,
// sound or in-jokes.
export const POSE_PROMPTS = [
  'Make half a heart each 🫶',
  'Lean in like you are sharing a secret',
  'Fake-sleep on each other’s shoulder',
  'Best surprised face!',
  'Blow a kiss across the screen',
  'Peace signs, maximum cuteness ✌️',
  'Pretend to boop each other’s nose',
  'Look at each other, not the camera',
  'Sad puppy eyes',
  'Squish your cheeks',
  'Both point at each other',
  'Biggest laugh you can fake',
  'Rest your chin on your hands, dreamy',
  'Pout like a duck 🦆',
  'Poke your cheek and smile ☺️',
  'Hide half your face shyly',
  'Wink at the same time 😉',
  'Reach your hand toward the middle',
  'Serious model face 📸',
  'Cat paws 🐾',
  'Tilt your heads toward each other',
  'Thumbs up, very proud of us',
  'Give yourself a big hug',
  'Finger heart under your chin 🫰',
  'Grumpy face, then hold it',
  'Look up at the ceiling and smile',
  'Frame your face with your hands',
  'Bunny ears on yourself 🐰',
  'Pretend to feed each other a snack',
  'Cover your mouth like you just heard gossip',
  'Put your back to their back!',
  'Both stick out your tongues',
  'Make a big heart with your arms',
  'Hands on cheeks, so in love',
  'Sleepy morning face',
  'Pretend to clink glasses 🥂',
  'Flex your muscles 💪',
  'Do a silly face',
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
