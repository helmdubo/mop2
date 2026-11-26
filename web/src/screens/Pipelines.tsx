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
import { t } from '../i18n';
import { moveUpdates, nextPosition } from '../order';
import type { CardType, Pipeline, PipelineStage } from '../types';
import {
  ArchiveButton,
  Block,
  DrawerForm,
  EditableName,
  ErrorText,
  LoadState,
  MoveButtons,
  Page,
  ShowArchived,
  Tag,
} from '../ui';

async function loadPipelines() {
  const [pipelines, stages, cardTypes] = await Promise.all([listPipelines(), listPipelineStages(), listCardTypes()]);
  return { pipelines, stages, cardTypes };
}

type PipelinesData = Awaited<ReturnType<typeof loadPipelines>>;

export function PipelinesScreen({ canEdit }: { canEdit: boolean }) {
  const pipelines = useLoad(loadPipelines);
  const [adding, setAdding] = useState(false);
  return (
    <Page
      crumbs={[{ label: t('nav.group.dictionaries') }, { label: t('nav.pipelines') }]}
      title={t('nav.pipelines')}
      action={
        canEdit && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('pipelines.add')}
          </button>
        )
      }
    >
      {!canEdit && <p className="notice">{t('common.readOnly')}</p>}
      <LoadState data={pipelines.data} error={pipelines.error}>
        {(data) => (
          <>
            <PipelinesList canEdit={canEdit} data={data} reload={pipelines.reload} />
            {adding && (
              <AddPipelineDrawer
                data={data}
                onCancel={() => setAdding(false)}
                onDone={() => {
                  setAdding(false);
                  pipelines.reload();
                }}
              />
            )}
          </>
        )}
      </LoadState>
    </Page>
  );
}

function AddPipelineDrawer({
  data,
  onCancel,
  onDone,
}: {
  data: PipelinesData;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [name, setName] = useState('');
  const [objectTypeId, setObjectTypeId] = useState('');
  const objectTypes = data.cardTypes.filter((type) => type.kind === 'object' && !type.is_archived);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() => createPipeline({ name: name.trim(), object_card_type_id: objectTypeId }));
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('pipelines.newTitle')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('pipelines.name')}</span>
        <input required autoFocus maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        <span>{t('pipelines.objectType')}</span>
        <select required value={objectTypeId} onChange={(event) => setObjectTypeId(event.target.value)}>
          <option value="">{t('pipelines.chooseObjectType')}</option>
          {objectTypes.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{t('pipelines.hint')}</p>
    </DrawerForm>
  );
}

function PipelinesList({ canEdit, data, reload }: { canEdit: boolean; data: PipelinesData; reload: () => void }) {
  const [showArchived, setShowArchived] = useState(false);
  const pipelines = data.pipelines.filter((pipeline) => showArchived || !pipeline.is_archived);

  return (
    <>
      <div className="toolbar">
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      <p className="hint">{t('pipelines.hint')}</p>
      {pipelines.length === 0 && <p className="muted">{t('pipelines.empty')}</p>}
      {pipelines.map((pipeline) => (
        <PipelineBlock key={pipeline.id} canEdit={canEdit} data={data} pipeline={pipeline} reload={reload} />
      ))}
    </>
  );
}

function PipelineBlock({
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
  const [addingStage, setAddingStage] = useState(false);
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
    const question = t('pipelines.removeConfirm', { stage: typeName(stage.card_type_id), pipeline: pipeline.name });
    if (!window.confirm(question)) return;
    if (await action.run(() => removePipelineStage(stage.pipeline_id, stage.card_type_id))) reload();
  }

  return (
    <Block
      className={pipeline.is_archived ? 'is-archived' : undefined}
      title={
        <>
          <EditableName
            value={pipeline.name}
            canEdit={canEdit}
            busy={action.busy}
            maxLength={100}
            onSave={(next) => savePipeline({ name: next })}
          />
          {pipeline.is_archived && <Tag>{t('common.archived')}</Tag>}
        </>
      }
      actions={
        canEdit && (
          <>
            <button type="button" className="small" disabled={action.busy} onClick={() => setAddingStage(true)}>
              {t('pipelines.addStage')}
            </button>
            <ArchiveButton
              archived={pipeline.is_archived}
              busy={action.busy}
              onToggle={(archived) => void savePipeline({ is_archived: archived })}
            />
          </>
        )
      }
    >
      <p className="cap">{t('pipelines.objectTypeShown', { type: typeName(pipeline.object_card_type_id) })}</p>
      <ErrorText error={action.error} />
      {stages.length === 0 ? (
        <p className="muted">{t('pipelines.stagesEmpty')}</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th className="narrow">#</th>
              <th>{t('pipelines.col.stage')}</th>
              <th>{t('pipelines.col.default')}</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {stages.map((stage, index) => (
              <tr key={stage.card_type_id}>
                <td className="narrow muted">{index + 1}</td>
                <td>{typeName(stage.card_type_id)}</td>
                <td>
                  {canEdit ? (
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={stage.is_default}
                        disabled={action.busy}
                        onChange={(event) => void setDefault(stage, event.target.checked)}
                      />
                      {stage.is_default ? t('pipelines.default') : t('pipelines.optional')}
                    </label>
                  ) : (
                    <span className="muted">{stage.is_default ? t('pipelines.default') : t('pipelines.optional')}</span>
                  )}
                </td>
                {canEdit && (
                  <td className="actions">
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
                      {t('pipelines.remove')}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {addingStage && (
        <AddStageDrawer
          pipeline={pipeline}
          stages={stages}
          available={available}
          onCancel={() => setAddingStage(false)}
          onDone={() => {
            setAddingStage(false);
            reload();
          }}
        />
      )}
    </Block>
  );
}

function AddStageDrawer({
  pipeline,
  stages,
  available,
  onCancel,
  onDone,
}: {
  pipeline: Pipeline;
  stages: PipelineStage[];
  available: CardType[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [stageTypeId, setStageTypeId] = useState('');
  const [stageDefault, setStageDefault] = useState(true);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      addPipelineStage({
        pipeline_id: pipeline.id,
        card_type_id: stageTypeId,
        position: nextPosition(stages),
        is_default: stageDefault,
      }),
    );
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('pipelines.addStageTitle', { pipeline: pipeline.name })}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      submitDisabled={available.length === 0}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('pipelines.stage')}</span>
        <select required autoFocus value={stageTypeId} onChange={(event) => setStageTypeId(event.target.value)}>
          <option value="">{t('pipelines.chooseStage')}</option>
          {available.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </label>
      {available.length === 0 && <p className="hint">{t('pipelines.noStagesLeft')}</p>}
      <label className="checkbox">
        <input type="checkbox" checked={stageDefault} onChange={(event) => setStageDefault(event.target.checked)} />
        {t('pipelines.isDefault')}
      </label>
    </DrawerForm>
  );
}
