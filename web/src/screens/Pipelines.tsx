import { useState, type FormEvent } from 'react';
import {
  addPipelineStage,
  createPipeline,
  listCardTypes,
  listPipelineStages,
  listPipelines,
  removePipelineStage,
  updatePipeline,
  updatePipelineStage,
} from '../api';
import { useAction, useLoad } from '../hooks';
import { moveUpdates, nextPosition } from '../order';
import type { Pipeline, PipelineStage } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, MoveButtons, ShowArchived } from '../ui';

async function loadPipelines() {
  const [pipelines, stages, cardTypes] = await Promise.all([listPipelines(), listPipelineStages(), listCardTypes()]);
  return { pipelines, stages, cardTypes };
}

type PipelinesData = Awaited<ReturnType<typeof loadPipelines>>;

export function PipelinesSection({ canEdit }: { canEdit: boolean }) {
  const pipelines = useLoad(loadPipelines);
  return (
    <LoadState data={pipelines.data} error={pipelines.error}>
      {(data) => <PipelinesList canEdit={canEdit} data={data} reload={pipelines.reload} />}
    </LoadState>
  );
}

function PipelinesList({ canEdit, data, reload }: { canEdit: boolean; data: PipelinesData; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const [name, setName] = useState('');
  const [objectTypeId, setObjectTypeId] = useState('');
  const objectTypes = data.cardTypes.filter((type) => type.kind === 'object' && !type.is_archived);
  const pipelines = data.pipelines.filter((pipeline) => showArchived || !pipeline.is_archived);

  async function add(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() => createPipeline({ name: name.trim(), object_card_type_id: objectTypeId }));
    if (ok) {
      setName('');
      setObjectTypeId('');
      reload();
    }
  }

  return (
    <>
      <div className="section-head">
        <h3>Пайплайны</h3>
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">
        Пайплайн — шаблон: тип объекта-оболочки и стадии по порядку. Стадии «по умолчанию» отмечены при создании
        объекта, «по необходимости» предлагаются без отметки.
      </p>
      {canEdit && (
        <form className="inline-form add-row" onSubmit={add}>
          <input
            required
            maxLength={100}
            placeholder="Название пайплайна"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <select
            required
            value={objectTypeId}
            aria-label="Тип-оболочка"
            onChange={(event) => setObjectTypeId(event.target.value)}
          >
            <option value="">Тип объекта-оболочки</option>
            {objectTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={action.busy}>
            Добавить пайплайн
          </button>
        </form>
      )}
      <ErrorText error={action.error} />
      {pipelines.length === 0 && <p className="muted">Пайплайнов нет.</p>}
      {pipelines.map((pipeline) => (
        <PipelineCard
          key={pipeline.id}
          canEdit={canEdit}
          data={data}
          pipeline={pipeline}
          reload={reload}
        />
      ))}
    </>
  );
}

function PipelineCard({
  canEdit,
  data,
  pipeline,
  reload,
}: {
  canEdit: boolean;
  data: PipelinesData;
  pipeline: Pipeline;
  reload: () => void;
}) {
  const action = useAction();
  const [stageTypeId, setStageTypeId] = useState('');
  const [stageDefault, setStageDefault] = useState(true);
  const stages = data.stages.filter((stage) => stage.pipeline_id === pipeline.id);
  const used = new Set(stages.map((stage) => stage.card_type_id));
  const available = data.cardTypes.filter((type) => type.kind === 'stage' && !type.is_archived && !used.has(type.id));

  function typeName(id: string): string {
    return data.cardTypes.find((type) => type.id === id)?.name ?? '';
  }

  async function savePipeline(patch: { name?: string; is_archived?: boolean }): Promise<boolean> {
    const ok = await action.run(() => updatePipeline(pipeline.id, patch));
    if (ok) reload();
    return ok;
  }

  async function addStage(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      addPipelineStage({
        pipeline_id: pipeline.id,
        card_type_id: stageTypeId,
        position: nextPosition(stages),
        is_default: stageDefault,
      }),
    );
    if (ok) {
      setStageTypeId('');
      setStageDefault(true);
      reload();
    }
  }

  async function setDefault(stage: PipelineStage, isDefault: boolean) {
    if (await action.run(() => updatePipelineStage(stage.pipeline_id, stage.card_type_id, { is_default: isDefault }))) {
      reload();
    }
  }

  async function move(index: number, delta: -1 | 1) {
    const updates = moveUpdates(stages, index, delta);
    await action.run(async () => {
      for (const update of updates) {
        await updatePipelineStage(update.item.pipeline_id, update.item.card_type_id, { position: update.position });
      }
    });
    reload();
  }

  async function remove(stage: PipelineStage) {
    if (!window.confirm(`Убрать стадию «${typeName(stage.card_type_id)}» из пайплайна «${pipeline.name}»?`)) return;
    if (await action.run(() => removePipelineStage(stage.pipeline_id, stage.card_type_id))) reload();
  }

  return (
    <div className={pipeline.is_archived ? 'card dimmed' : 'card'}>
      <div className="section-head">
        <h4>
          <EditableName
            value={pipeline.name}
            canEdit={canEdit}
            busy={action.busy}
            maxLength={100}
            onSave={(next) => savePipeline({ name: next })}
          />
        </h4>
        <span className="muted">оболочка: {typeName(pipeline.object_card_type_id)}</span>
        {pipeline.is_archived && <span className="badge muted-badge">в архиве</span>}
        {canEdit && (
          <ArchiveButton
            archived={pipeline.is_archived}
            busy={action.busy}
            onToggle={(archived) => void savePipeline({ is_archived: archived })}
          />
        )}
      </div>
      <ErrorText error={action.error} />
      {stages.length === 0 ? (
        <p className="muted">Стадий нет.</p>
      ) : (
        <ul className="rows">
          {stages.map((stage, index) => (
            <li key={stage.card_type_id}>
              <span className="index">{index + 1}.</span>
              <span>{typeName(stage.card_type_id)}</span>
              {canEdit ? (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={stage.is_default}
                    disabled={action.busy}
                    onChange={(event) => void setDefault(stage, event.target.checked)}
                  />
                  по умолчанию
                </label>
              ) : (
                <span className="muted">{stage.is_default ? 'по умолчанию' : 'по необходимости'}</span>
              )}
              {canEdit && (
                <span className="row-actions">
                  <MoveButtons
                    index={index}
                    count={stages.length}
                    busy={action.busy}
                    onMove={(delta) => void move(index, delta)}
                  />
                  <button
                    type="button"
                    className="danger small"
                    disabled={action.busy}
                    onClick={() => void remove(stage)}
                  >
                    Убрать
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form className="inline-form" onSubmit={addStage}>
          <select
            required
            value={stageTypeId}
            aria-label="Стадия"
            onChange={(event) => setStageTypeId(event.target.value)}
          >
            <option value="">Добавить стадию…</option>
            {available.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={stageDefault}
              onChange={(event) => setStageDefault(event.target.checked)}
            />
            по умолчанию
          </label>
          <button type="submit" disabled={action.busy || available.length === 0}>
            Добавить
          </button>
        </form>
      )}
    </div>
  );
}
