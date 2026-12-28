// The single app-owned table deciding which part types MPF export supports.
export const MPF_EXPORT_SUPPORT = {
  flipper: { enabled: true },
  bumper: { enabled: true },
  plunger: { enabled: true },
  trough: { enabled: true },
  button: { enabled: true },
  slingshot: { enabled: true },
  target: { enabled: true },
  rollover: { enabled: true },
  lamp: { enabled: false, reason: 'MPF export for type "lamp" is not enabled in this build' },
  ramp: { enabled: false, reason: 'MPF export for type "ramp" is not enabled in this build' },
  magnet: { enabled: false, reason: 'MPF export for type "magnet" is not enabled in this build' },
};

export function mpfSupportFor(type) {
  if (Object.prototype.hasOwnProperty.call(MPF_EXPORT_SUPPORT, type)) return MPF_EXPORT_SUPPORT[type];
  return { enabled: false, reason: `MPF export for type "${String(type)}" is not enabled in this build` };
}
