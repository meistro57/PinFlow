// Version-aware project helpers. Domain only: no UI or MPF imports.

import { validate as validateV1, switchList as switchListV1 } from './machine.js';
import { validateV2 } from './v2/validate.js';
import { switchListV2 } from './v2/model.js';

export function isV2(project) {
  return project !== null && typeof project === 'object' && !Array.isArray(project) && project.version === 2;
}

export function validateProject(project) {
  return isV2(project) ? validateV2(project) : validateV1(project);
}

export function switchListProject(project) {
  return isV2(project) ? switchListV2(project) : switchListV1(project);
}
