// A ready-made story, so the player and the Save button can be tried for free.
const person = (id, name, x, z, look) => ({ id, name, kind: 'person', skin: '#e2a87c', hair: '#3a2a1a', hairStyle: 'short', beard: 'none', outfit: 'shirt', color1: '#e0503f', color2: '#34406b', scale: 1, x, z, hidden: false, parts: [], ...look });

const pip = person('pip', 'Pip', -1.3, 2.5, { color1: '#e8517f', color2: '#4b3a78', hair: '#241a14', hairStyle: 'buns', outfit: 'dress', scale: 0.8 });
const ben = person('ben', 'Baker Ben', 1.5, 1.5, { color1: '#f2f0e8', color2: '#2f63b8', hair: '#f4c542', hairStyle: 'cap', outfit: 'overalls', beard: 'short' });
const giant = person('giant', 'Old Bramble', 0, -17, { skin: '#d79b76', hair: '#55555f', hairStyle: 'long', beard: 'long', outfit: 'bare', color2: '#6b4a35', scale: 5.5, hidden: true });
const act = (who, move, x, z, gesture, mood, face = 'camera') => ({ who, move, x, z, gesture, mood, face });

export const SAMPLE = {
  title: 'The giant wakes up',
  setting: 'village',
  time: 'day',
  cast: [pip, ben, giant],
  endCard: 'Part 2 tomorrow',
  beats: [
    { seconds: 3.2, shot: 'wide', focus: 'all', narration: 'Our village had one rule.', speaker: '', line: '', effect: 'none', actions: [act('pip', 'walk', -1.6, 0.5, 'none', 'happy'), act('ben', 'walk', 1.6, 0, 'none', 'happy')] },
    { seconds: 3, shot: 'medium', focus: 'ben', narration: '', speaker: 'ben', line: 'Never bake on a Friday.', effect: 'none', actions: [act('ben', 'stay', 0, 0, 'point', 'calm')] },
    { seconds: 2.6, shot: 'close', focus: 'pip', narration: '', speaker: 'pip', line: 'It is Friday.', effect: 'none', actions: [act('pip', 'stay', 0, 0, 'think', 'calm')] },
    { seconds: 3.6, shot: 'wide', focus: 'all', narration: 'The ground started to shake.', speaker: '', line: '', effect: 'shake', actions: [act('giant', 'appear', 0, -17, 'none', 'calm'), act('ben', 'jump', 2.4, 0.5, 'none', 'wow', 'back'), act('pip', 'jump', -2.4, 1, 'none', 'wow', 'back')] },
    { seconds: 3.4, shot: 'low', focus: 'giant', narration: '', speaker: 'giant', line: 'Do I smell cinnamon buns?', effect: 'none', actions: [act('giant', 'stay', 0, 0, 'think', 'angry')] },
    { seconds: 3, shot: 'medium', focus: 'ben', narration: '', speaker: 'ben', line: 'RUN!', effect: 'smoke', actions: [act('ben', 'run', 8, 3, 'none', 'wow'), act('pip', 'stay', 0, 0, 'wave', 'happy', 'back')] },
    { seconds: 3.4, shot: 'wide', focus: 'all', narration: 'Pip saved him a bun.', speaker: '', line: '', effect: 'hearts', actions: [act('giant', 'stay', 0, 0, 'cheer', 'happy'), act('pip', 'stay', 0, 0, 'cheer', 'happy', 'back')] }
  ]
};
