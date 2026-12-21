import { PropertyBinding } from 'three';

/** Bone names as three.js stores them (GLTFLoader strips '.' etc.: 'upperarm.l' -> 'upperarml'). */
export const bone = (name) => PropertyBinding.sanitizeNodeName(name);

const side = (names) => names.flatMap((n) => [bone(`${n}.l`), bone(`${n}.r`)]);
export const UPPER_BONES = new Set(['spine', 'chest', 'head', ...side(['upperarm', 'lowerarm', 'wrist', 'hand', 'handslot'])].map(bone));
export const LOWER_BONES = new Set(['root', 'hips', ...side(['upperleg', 'lowerleg', 'foot', 'toes'])].map(bone));

// Clips whose root translation would fight game-driven movement.
const STRIP_ROOT_MOTION = /^(Dodge_|Skeletons_Awaken_Standing)/;

const trackBone = (track) => track.name.slice(0, track.name.lastIndexOf('.'));

/**
 * Holds a set of AnimationClips that share one rig (bound by bone name), plus cached
 * masked variants used for layering: 'upper' (spine & arms) and 'lower' (hips & legs).
 * Any character whose bones use the same names can play these clips directly.
 */
export class ClipLibrary {
  constructor(clips = []) {
    this.full = new Map();
    this.masked = new Map();
    for (const c of clips) this.add(c);
  }

  add(clip) {
    if (STRIP_ROOT_MOTION.test(clip.name)) {
      clip.tracks = clip.tracks.filter((t) => t.name !== `${bone('root')}.position`);
    }
    this.full.set(clip.name, clip);
    return clip;
  }

  has(name) { return this.full.has(name); }

  get(name, mask = 'full') {
    const clip = this.full.get(name);
    if (!clip) throw new Error(`Missing animation clip "${name}"`);
    if (mask === 'full') return clip;
    const key = `${name}|${mask}`;
    let m = this.masked.get(key);
    if (!m) {
      const set = mask === 'upper' ? UPPER_BONES : LOWER_BONES;
      m = clip.clone();
      m.name = key;
      m.tracks = m.tracks.filter((t) => set.has(trackBone(t)));
      this.masked.set(key, m);
    }
    return m;
  }

  duration(name) { return this.full.get(name)?.duration ?? 0; }
}
