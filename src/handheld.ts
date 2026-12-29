/**
 * Whether people hold this device in their hands and use it with their fingers, like a phone or a
 * tablet. A laptop with a touchscreen doesn't count, because it has a mouse or a touchpad too.
 */
export const isHandheld = () => window.matchMedia("(pointer: coarse)").matches;
