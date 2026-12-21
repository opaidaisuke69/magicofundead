import { bone } from './ClipLibrary';

/** Finds a bone or named node ('handslot.r', 'head', '2H_Staff', …) inside a character. */
export function socket(root, name) {
  return root.getObjectByName(bone(name)) || root.getObjectByName(name) || null;
}

/**
 * Parents `object` to a bone so it follows the animation (weapons, hand VFX, crowns…).
 * Returns the object, or null if the socket does not exist.
 */
export function attach(root, socketName, object, { position, rotation, scale } = {}) {
  const s = socket(root, socketName);
  if (!s) return null;
  if (position) object.position.set(...position);
  if (rotation) object.rotation.set(...rotation);
  if (scale != null) object.scale.setScalar(scale);
  s.add(object);
  return object;
}

/** Hide named accessory nodes that ship with a model (e.g. an unused wand). */
export function hideNodes(root, names) {
  for (const n of names) {
    const o = socket(root, n);
    if (o) o.visible = false;
  }
}
