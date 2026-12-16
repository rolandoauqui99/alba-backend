import { e030Edition, type E030Edition } from '@app-alba/peru-rne';
import type { ProjectSettings } from './ProjectDocument.js';

/** The edition of E.030 the project is designed with, chosen when it was created. */
export const projectE030 = (settings: Pick<ProjectSettings, 'building'>): E030Edition => e030Edition(settings.building.seismicParameters.edition);
