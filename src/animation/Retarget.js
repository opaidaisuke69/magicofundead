import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bone } from './ClipLibrary';

/**
 * Clip reuse across rigs.
 *
 * Rigs that share bone names (all KayKit characters in this game) need nothing: the
 * ClipLibrary clips bind by name, so `sharesRig()` returns true and clips play directly.
 *
 * For a foreign rig (e.g. a Mixamo character dropped in later), `retargetClip()` bakes a
 * KayKit clip onto it via SkeletonUtils.retargetClip, using a bone-name map
 * { targetBoneName: sourceBoneName }.
 */
export const MIXAMO_TO_KAYKIT = {
  mixamorigHips: 'hips', mixamorigSpine: 'spine', mixamorigSpine2: 'chest', mixamorigHead: 'head',
  mixamorigLeftArm: 'upperarm.l', mixamorigLeftForeArm: 'lowerarm.l', mixamorigLeftHand: 'hand.l',
  mixamorigRightArm: 'upperarm.r', mixamorigRightForeArm: 'lowerarm.r', mixamorigRightHand: 'hand.r',
  mixamorigLeftUpLeg: 'upperleg.l', mixamorigLeftLeg: 'lowerleg.l', mixamorigLeftFoot: 'foot.l', mixamorigLeftToeBase: 'toes.l',
  mixamorigRightUpLeg: 'upperleg.r', mixamorigRightLeg: 'lowerleg.r', mixamorigRightFoot: 'foot.r', mixamorigRightToeBase: 'toes.r',
};

const skinnedIn = (root) => {
  let s = null;
  root.traverse((o) => { if (!s && o.isSkinnedMesh) s = o; });
  return s;
};

/** True when every bone the clip library animates exists by name in `root`. */
export function sharesRig(root, requiredBones = ['hips', 'spine', 'head', 'upperarm.l', 'upperleg.r']) {
  return requiredBones.every((b) => root.getObjectByName(bone(b)));
}

/**
 * @param targetRoot  the foreign character (contains a SkinnedMesh)
 * @param sourceRoot  a character on the source rig (e.g. Assets.character('skeleton_minion').scene)
 * @param clip        clip authored for the source rig
 * @param nameMap     { targetBone: sourceBone } in original (unsanitized) names
 */
export function retargetClip(targetRoot, sourceRoot, clip, nameMap = MIXAMO_TO_KAYKIT) {
  const target = skinnedIn(targetRoot);
  const source = skinnedIn(sourceRoot);
  if (!target || !source) throw new Error('retargetClip: both roots need a SkinnedMesh');
  const names = {};
  for (const [t, s] of Object.entries(nameMap)) names[bone(t)] = bone(s);
  return SkeletonUtils.retargetClip(target, source, clip, { names, hip: bone('hips'), useFirstFramePosition: true });
}
