// Справочники раздела «Work», которые нужны доске, дереву и панели карточки (загружаются один раз).
import {
  listAssignments,
  listCardTypes,
  listCells,
  listLanes,
  listPersons,
  listPipelineStages,
  listPipelines,
  listProjects,
  listStatuses,
} from '../api';
import { t } from '../i18n';

export async function loadWorkData() {
  const [projects, lanes, statuses, cardTypes, pipelines, pipelineStages, cells, persons, assignments] =
    await Promise.all([
      listProjects(),
      listLanes(),
      listStatuses(),
      listCardTypes(),
      listPipelines(),
      listPipelineStages(),
      listCells(),
      listPersons(),
      listAssignments(),
    ]);
  return { projects, lanes, statuses, cardTypes, pipelines, pipelineStages, cells, persons, assignments };
}

export type WorkData = Awaited<ReturnType<typeof loadWorkData>>;

export function personName(data: WorkData, id: string | null): string {
  if (!id) return t('work.notAssigned');
  return data.persons.find((person) => person.id === id)?.display_name ?? t('common.dash');
}

export function cellName(data: WorkData, id: string | null): string {
  if (!id) return t('work.noCell');
  return data.cells.find((cell) => cell.id === id)?.name ?? t('common.dash');
}

export function statusName(data: WorkData, id: string | null): string {
  if (!id) return t('common.dash');
  return data.statuses.find((status) => status.id === id)?.name ?? t('common.dash');
}

export function typeName(data: WorkData, id: string | null): string {
  if (!id) return t('common.dash');
  return data.cardTypes.find((type) => type.id === id)?.name ?? t('common.dash');
}
