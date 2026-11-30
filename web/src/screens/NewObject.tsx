// «New object»: название, тема, пайплайн (его стадии — галочками, по умолчанию отмеченные),
// ячейка. Без пайплайна — карточка выбранного типа: объект без стадий, стадия без оболочки или
// задача. Одно действие базы (card_create) заводит объект вместе со стадиями.
import { useState, type FormEvent } from 'react';
import { creatableCells } from '../cards';
import { createCard } from '../cardsApi';
import { useAction } from '../hooks';
import { t } from '../i18n';
import { cardKindLabel } from '../labels';
import type { Lane, StaffMe } from '../types';
import { DrawerForm } from '../ui';
import type { WorkData } from './workData';

export function NewObjectDrawer({
  me,
  data,
  lanes,
  defaultLaneId,
  onCancel,
  onDone,
}: {
  me: StaffMe;
  data: WorkData;
  lanes: Lane[];
  defaultLaneId: string | null;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const openLanes = [...lanes].filter((lane) => !lane.is_archived).sort((a, b) => a.position - b.position);
  const pipelines = data.pipelines.filter((pipeline) => !pipeline.is_archived);
  const types = data.cardTypes
    .filter((type) => !type.is_archived)
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const cellChoice = creatableCells(me, data.cells);

  const [name, setName] = useState('');
  const [laneId, setLaneId] = useState(defaultLaneId ?? openLanes[0]?.id ?? '');
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id ?? '');
  const [typeId, setTypeId] = useState('');
  const [cellId, setCellId] = useState(cellChoice.allowNone ? '' : (cellChoice.cells[0]?.id ?? ''));
  const [checked, setChecked] = useState<Set<string>>(() => defaultStages(data, pipelines[0]?.id ?? ''));

  const stages = data.pipelineStages
    .filter((stage) => stage.pipeline_id === pipelineId)
    .sort((a, b) => a.position - b.position);

  function choosePipeline(id: string) {
    setPipelineId(id);
    setChecked(defaultStages(data, id));
  }

  function toggle(id: string, on: boolean) {
    setChecked((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      createCard({
        laneId,
        name: name.trim(),
        cardTypeId: pipelineId ? null : typeId,
        pipelineId: pipelineId || null,
        cellId: cellId || null,
        // В порядке пайплайна; без пайплайна — без стадий.
        stageTypeIds: pipelineId ? stages.map((stage) => stage.card_type_id).filter((id) => checked.has(id)) : [],
      }),
    );
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('work.newObject')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
      submitDisabled={openLanes.length === 0}
    >
      <label>
        <span>{t('card.name')}</span>
        <input required autoFocus maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        <span>{t('work.lane')}</span>
        <select required value={laneId} onChange={(event) => setLaneId(event.target.value)}>
          {openLanes.map((lane) => (
            <option key={lane.id} value={lane.id}>
              {lane.name}
            </option>
          ))}
        </select>
      </label>
      {openLanes.length === 0 && <p className="hint">{t('work.noLanesToCreate')}</p>}
      <label>
        <span>{t('card.pipeline')}</span>
        <select value={pipelineId} onChange={(event) => choosePipeline(event.target.value)}>
          {pipelines.map((pipeline) => (
            <option key={pipeline.id} value={pipeline.id}>
              {pipeline.name}
            </option>
          ))}
          <option value="">{t('work.noPipeline')}</option>
        </select>
      </label>
      {pipelineId ? (
        <fieldset className="stage-choice">
          <legend className="field-label">{t('work.stages')}</legend>
          {stages.length === 0 && <span className="muted">{t('pipelines.stagesEmpty')}</span>}
          {stages.map((stage) => (
            <label key={stage.card_type_id} className="checkbox">
              <input
                type="checkbox"
                checked={checked.has(stage.card_type_id)}
                onChange={(event) => toggle(stage.card_type_id, event.target.checked)}
              />
              {data.cardTypes.find((type) => type.id === stage.card_type_id)?.name ?? ''}
              {!stage.is_default && <span className="muted"> · {t('pipelines.optional')}</span>}
            </label>
          ))}
        </fieldset>
      ) : (
        <label>
          <span>{t('card.type')}</span>
          <select required value={typeId} onChange={(event) => setTypeId(event.target.value)}>
            <option value="">{t('work.chooseType')}</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name} · {cardKindLabel(type.kind)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>{t('card.cell')}</span>
        <select value={cellId} required={!cellChoice.allowNone} onChange={(event) => setCellId(event.target.value)}>
          {cellChoice.allowNone && <option value="">{t('work.noCell')}</option>}
          {cellChoice.cells.map((cell) => (
            <option key={cell.id} value={cell.id}>
              {cell.name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{t('work.newObjectHint')}</p>
    </DrawerForm>
  );
}

function defaultStages(data: WorkData, pipelineId: string): Set<string> {
  return new Set(
    data.pipelineStages
      .filter((stage) => stage.pipeline_id === pipelineId && stage.is_default)
      .map((stage) => stage.card_type_id),
  );
}
